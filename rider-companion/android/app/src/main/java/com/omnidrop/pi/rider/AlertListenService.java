package com.omnidrop.pi.rider;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.webkit.CookieManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * v1.5.1: OmniStore and OmniDrop keep listening with the phone locked. OmniRider has its own
 * service, tied to the shift and the GPS (RiderTrackingService).
 *
 * The page turns it on (omnidrop-alerts://set), and the server decides: it runs only while the store
 * is online or the customer has an order on its way, and ends by itself. A closed store is asked
 * about again later, without staying awake. Every question is GET /api/device-alerts with the
 * session the page already has; it goes only to the pilot and is never written anywhere.
 */
public class AlertListenService extends Service {
    private static final boolean STORE_APP = "merchant".equals(BuildConfig.ROLE);
    private static final String LISTEN = "listen";
    private static final String STORE = "store";
    private static final String CHANNEL = "omnidrop_listening";
    private static final int NOTIFICATION_ID = 7005;
    private static final long POLL_MS = 10_000;
    /** Renewed on every answer; it ends by itself if the service dies without releasing it. */
    private static final long WAKE_LOCK_MS = 10 * 60_000;
    /** One question at a time, so a switch turned on and off ends as the person left it. */
    private static final ExecutorService checks = Executors.newSingleThreadExecutor();
    /** The service, once it is in the foreground. */
    private static volatile AlertListenService current;
    private static volatile boolean refused;

    /** What the server answered. */
    private static final class Answer {
        boolean signedOut;
        boolean known; // false: no connection, or the server could not say
        boolean active;
        long nextCheckMs = POLL_MS; // below zero: not until the app is opened
        final List<OrderAlertController.Alert> alerts = new ArrayList<>();
    }

    /**
     * From the page, and only the page changes it: whether there is something to listen for. The server may not know
     * yet (an order just made), so leaving the app asks again. The team's phone also says which store it opened.
     */
    static void set(Context context, boolean listen, String store) {
        prefs(context).edit().putBoolean(LISTEN, listen).putString(STORE, store).apply();
        check(context, null);
    }

    /** Asking the server right now. */
    static boolean running() {
        return current != null;
    }

    /** The phone takes care of ringing. */
    static boolean listening(Context context) {
        return prefs(context).getBoolean(LISTEN, false) && !refused && canShow(context);
    }

    /** A customer who did not allow notifications would not see what rings nor how to stop it. */
    private static boolean canShow(Context context) {
        return STORE_APP || NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    /** Opening or leaving the app, a reboot or the alarm of BootReceiver: one question, and the service starts, waits or ends. */
    static void check(Context source, Runnable done) {
        Context context = source.getApplicationContext();
        checks.execute(() -> {
            try {
                AlertListenService service = current;
                if (!prefs(context).getBoolean(LISTEN, false)) end(context, -1);
                else if (!canShow(context)) return;
                // Already listening: it asks right now.
                else if (service != null) service.askNow();
                else {
                    Answer answer = ask(context, 5_000);
                    if (answer.signedOut) end(context, -1);
                    else if (!answer.known) BootReceiver.checkIn(context, BootReceiver.RETRY_MS);
                    else if (answer.active) start(context);
                    else end(context, answer.nextCheckMs);
                }
            } finally {
                if (done != null) done.run();
            }
        });
    }

    private static void start(Context context) {
        try {
            ContextCompat.startForegroundService(context, new Intent(context, AlertListenService.class));
            refused = false;
        } catch (RuntimeException notNow) {
            // Android 12+ may refuse it from the background; from an exact alarm it does not.
            refused = true;
            BootReceiver.checkIn(context, BootReceiver.RETRY_MS);
        }
    }

    private static void end(Context context, long nextCheckMs) {
        OrderAlertController.get(context).update(Collections.emptyList());
        BootReceiver.checkIn(context, nextCheckMs);
        // One that is only starting ends by itself on its first question: Android punishes stopping it before.
        if (current != null) context.stopService(new Intent(context, AlertListenService.class));
    }

    /** Off the main thread. */
    private static Answer ask(Context context, int timeout) {
        Answer answer = new Answer();
        try {
            String cookies = CookieManager.getInstance().getCookie(PilotOrigin.HOME);
            if (cookies == null || !cookies.contains("omnidrop_session=")) {
                answer.signedOut = true;
                return answer;
            }
            RiderTrackingService.HttpResult result = RiderTrackingService.http("GET",
                    "/api/device-alerts?app=" + BuildConfig.ROLE + "&store=" + Uri.encode(prefs(context).getString(STORE, "")),
                    "Cookie", cookies, null, timeout);
            answer.signedOut = result.status == 401 || result.status == 403;
            if (result.status != 200) return answer;
            JSONObject data = new JSONObject(result.body);
            answer.active = data.getBoolean("active");
            answer.nextCheckMs = data.isNull("nextCheckMs") ? -1 : data.getLong("nextCheckMs");
            JSONArray alerts = data.getJSONArray("alerts");
            for (int i = 0; i < alerts.length(); i++) {
                JSONObject alert = alerts.getJSONObject(i);
                answer.alerts.add(new OrderAlertController.Alert(
                        alert.getString("id"), alert.getString("kind"), alert.getBoolean("loud")));
            }
            answer.known = true;
        } catch (Exception error) {
            // A bad answer, or the phone is updating its WebView: the same as no connection.
        }
        return answer;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(OrderAlertController.PREFS, MODE_PRIVATE);
    }

    // ------------------------------------------------------------- service

    private HandlerThread thread;
    private Handler handler;
    private PowerManager.WakeLock wakeLock;
    private volatile boolean destroyed;
    private final Runnable poll = this::poll;

    @Override
    public void onCreate() {
        super.onCreate();
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(
                CHANNEL, getString(R.string.listening_channel), NotificationManager.IMPORTANCE_LOW));
        thread = new HandlerThread("omnidrop-alerts");
        thread.start();
        handler = new Handler(thread.getLooper());
        wakeLock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "omnidrop:alerts");
        wakeLock.setReferenceCounted(false);
    }

    /** Also when Android closed the app and starts it again by itself: then there is no intent. */
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, OmniDropWebActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_tracking)
                .setContentTitle(getString(R.string.app_name))
                .setContentText(getString(STORE_APP ? R.string.listening_store : R.string.listening_order))
                .setOngoing(true)
                .setContentIntent(open)
                .build();
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } catch (RuntimeException notNow) {
            refused = true;
            BootReceiver.checkIn(this, BootReceiver.RETRY_MS);
            stopSelf();
            return START_NOT_STICKY;
        }
        refused = false;
        current = this;
        askNow();
        return START_STICKY;
    }

    private void askNow() {
        handler.removeCallbacks(poll);
        handler.post(poll);
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        current = null;
        handler.removeCallbacksAndMessages(null);
        thread.quitSafely();
        if (wakeLock.isHeld()) wakeLock.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /** Service thread: the processor stays awake between one question and the next. */
    private void poll() {
        handler.removeCallbacks(poll);
        if (!prefs(this).getBoolean(LISTEN, false)) {
            end(this, -1);
            return;
        }
        wakeLock.acquire(WAKE_LOCK_MS);
        Answer answer = ask(this, 10_000);
        if (destroyed) return;
        if (answer.signedOut) {
            // A store that stops listening has to know it.
            if (STORE_APP) OrderAlertController.get(this).notice(R.string.listening_ended);
            end(this, -1);
            return;
        }
        if (answer.known) {
            if (!answer.active) {
                end(this, answer.nextCheckMs);
                return;
            }
            OrderAlertController.get(this).update(answer.alerts);
        }
        BootReceiver.keepAlive(this);
        handler.postDelayed(poll, answer.known ? Math.max(5_000, answer.nextCheckMs) : POLL_MS);
    }
}
