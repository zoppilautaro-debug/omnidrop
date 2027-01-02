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
import android.os.SystemClock;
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
 * v1.5.1: OmniStore and OmniDrop keep listening with the phone locked.
 *
 * v1.5.3: OmniRider too, from the start of the shift. Before, only its GPS service listened (RiderTrackingService), so
 * without the GPS linked, or with the location only "while in use", a locked phone heard nothing. While that
 * service asks the server, which it does more often, this one steps aside.
 *
 * The page turns it on (omnidrop-alerts://set), and the server decides: it runs only while the rider is on shift,
 * the store is online or the customer has an order on its way, and ends by itself. A closed store, or the end of a
 * pause, is asked about again later, without staying awake. Every question is GET /api/device-alerts with the
 * session the page already has; it goes only to the pilot and is never written anywhere.
 */
public class AlertListenService extends Service {
    private static final boolean CUSTOMER = "customer".equals(BuildConfig.ROLE);
    private static final String LISTEN = "listen";
    private static final String STORE = "store";
    /** When the server answered last (elapsedRealtime), and the longest time without an answer since it listens. */
    private static final String ANSWERED = "answeredAt";
    private static final String SILENCE = "silence";
    private static final String CHANNEL = "omnidrop_listening";
    private static final int NOTIFICATION_ID = 7005;
    private static final long POLL_MS = 10_000;
    /** Renewed on every answer; it ends by itself if the service dies without releasing it. */
    private static final long WAKE_LOCK_MS = 10 * 60_000;
    /** One question at a time, so a switch turned on and off ends as the person left it. */
    private static final ExecutorService checks = Executors.newSingleThreadExecutor();
    /** The service, once it is in the foreground. */
    private static volatile AlertListenService current;
    /** The server said that there is nothing to listen for now: a pause, a closed store, no order. */
    private static volatile boolean resting;
    /** The open page shows whether the phone listens by itself (OmniDropWebActivity). */
    static volatile Runnable onChange;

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

    /** Asking the server right now, this service or the GPS one of OmniRider. */
    static boolean running() {
        return current != null || RiderTrackingService.watching;
    }

    /** The phone hears the alerts by itself, also locked. Null: there is nothing to listen for. */
    static Boolean listening(Context context) {
        if (running()) return true;
        return resting || !prefs(context).getBoolean(LISTEN, false) ? null : false;
    }

    static void changed() {
        Runnable page = onChange;
        if (page != null) page.run();
    }

    /** On every answer of the server, also to the GPS service. */
    static void answered(Context context) {
        SharedPreferences prefs = prefs(context);
        long now = SystemClock.elapsedRealtime();
        prefs.edit().putLong(SILENCE, longest(prefs.getLong(SILENCE, 0), prefs.getLong(ANSWERED, 0), now))
                .putLong(ANSWERED, now).apply();
    }

    /** It starts again with each shift, or each time the store opens; the time the phone was off does not count. */
    static long longest(long silence, long answeredAt, long now) {
        return answeredAt == 0 ? 0 : Math.max(silence, now - answeredAt);
    }

    /** In seconds, for the report of a problem: whether Android let it listen. */
    static long silence(Context context) {
        return prefs(context).getLong(SILENCE, 0) / 1_000;
    }

    /** A customer who did not allow notifications would not see what rings nor how to stop it. */
    private static boolean canShow(Context context) {
        return !CUSTOMER || NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    /**
     * Opening or leaving the app, a reboot, the alarm of BootReceiver or a GPS service that starts or ends: one question, and
     * this service starts, waits or ends.
     */
    static void check(Context source, Runnable done) {
        Context context = source.getApplicationContext();
        checks.execute(() -> {
            try {
                AlertListenService service = current;
                if (RiderTrackingService.watching) stop(context);
                else if (!prefs(context).getBoolean(LISTEN, false)) end(context, -1);
                else if (!canShow(context)) return;
                // Already listening: it asks right now.
                else if (service != null) service.askNow();
                else {
                    Answer answer = ask(context, 5_000);
                    if (answer.signedOut) end(context, -1);
                    else if (!answer.known) BootReceiver.checkIn(context, BootReceiver.RETRY_MS);
                    else if (!answer.active) end(context, answer.nextCheckMs);
                    // The GPS service may have started meanwhile.
                    else if (!RiderTrackingService.watching) start(context);
                }
            } finally {
                changed();
                if (done != null) done.run();
            }
        });
    }

    private static void start(Context context) {
        try {
            ContextCompat.startForegroundService(context, new Intent(context, AlertListenService.class));
        } catch (RuntimeException notNow) {
            // Android 12+ may refuse it from the background; from an exact alarm it does not.
            BootReceiver.checkIn(context, BootReceiver.RETRY_MS);
        }
    }

    private static void end(Context context, long nextCheckMs) {
        OrderAlertController.get(context).update(Collections.emptyList());
        prefs(context).edit().remove(ANSWERED).apply();
        // A rider who works in Pi Browser has only the GPS service here: the end of its pause stays set.
        if (nextCheckMs >= 0 || !RiderTrackingService.waits(context)) BootReceiver.checkIn(context, nextCheckMs);
        stop(context);
    }

    private static void stop(Context context) {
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
            resting = !answer.active;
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
                .setContentText(getString(CUSTOMER ? R.string.listening_order
                        : "rider".equals(BuildConfig.ROLE) ? R.string.listening_shift : R.string.listening_store))
                .setOngoing(true)
                .setContentIntent(open)
                .build();
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } catch (RuntimeException notNow) {
            BootReceiver.checkIn(this, BootReceiver.RETRY_MS);
            stopSelf();
            return START_NOT_STICKY;
        }
        current = this;
        changed();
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
        changed();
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
        if (RiderTrackingService.watching) {
            stop(this);
            return;
        }
        if (!prefs(this).getBoolean(LISTEN, false)) {
            end(this, -1);
            return;
        }
        wakeLock.acquire(WAKE_LOCK_MS);
        Answer answer = ask(this, 10_000);
        if (destroyed) return;
        if (answer.signedOut) {
            // A store or a rider that stops listening has to know it.
            if (!CUSTOMER) OrderAlertController.get(this).notice(R.string.listening_ended);
            end(this, -1);
            return;
        }
        if (answer.known) {
            if (!answer.active) {
                end(this, answer.nextCheckMs);
                return;
            }
            answered(this);
            OrderAlertController.get(this).update(answer.alerts);
        }
        BootReceiver.keepAlive(this);
        handler.postDelayed(poll, answer.known ? Math.max(5_000, answer.nextCheckMs) : POLL_MS);
    }
}
