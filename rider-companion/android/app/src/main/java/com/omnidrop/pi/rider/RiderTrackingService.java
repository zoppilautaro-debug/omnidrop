package com.omnidrop.pi.rider;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.location.LocationRequest;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Bloque 7D: native heartbeat + GPS, independent of the WebView.
 *
 * A one-shot authenticated check gates startup. Only a live shift or an
 * unfinished delivery keeps the five-second poll and location service running.
 * Off shift, no service is scheduled.
 *
 * APK v1.2 (Bloques 3 y 4):
 * - A: while the shift is active a partial wake lock (10 min, renewed every
 *   poll) keeps the processor awake, so the poll keeps its pace with the
 *   screen off; it is released on pause, end of shift and when the service
 *   stops. All network calls run on one dedicated thread, so a slow network
 *   never blocks the GPS or the poll timer; a GPS reading brings forward a
 *   poll that fell behind.
 * - B: orders on offer ring through OrderAlertController until the rider answers.
 * - C: Android's fused provider (API 31+; GPS before), no Play Services.
 *   Readings older than 15 s, impossible jumps (> 120 km/h) and imprecise
 *   readings while a precise one is recent are dropped; each reading is sent
 *   once, with its age (fixAgeMs). High frequency (4 s, no distance filter)
 *   with an order or moving; rest (25 s) only after 5 min still without one.
 *
 * The credential is the one the web layer saves with @capacitor/preferences
 * (SharedPreferences "CapacitorStorage"). A revoked or invalid credential is
 * removed here and the service stops; the reason is left in STATUS_PREFS.
 *
 * v1.5.1: if Android closes the app in the middle of a shift, the service comes back by itself
 * (START_STICKY, and the alarm of BootReceiver) and asks the server before anything else.
 *
 * v1.5.3: without the credential, or with the location only "while in use", this service does not
 * run: then AlertListenService asks for the orders with the session of the page, also locked.
 */
public class RiderTrackingService extends Service {

    // Pi Testnet pilot (branch testnet), never the Mainnet deploy. Same address in www/app.js.
    static final String API_BASE = "https://omnidrop-git-testnet-taro-36e3.vercel.app";
    static final String TOKEN_PREFS = "CapacitorStorage";
    static final String TOKEN_KEY = "omnidrop_device_token";
    static final String STATUS_PREFS = "omnidrop_rider_status";
    private static final String TOKEN_HEADER = "x-omnidrop-device-token";
    private static final String TRACKING_CHANNEL = "omnidrop_tracking";
    private static final int NOTIFICATION_ID = 7001;
    private static final String POLL_PATH = "/api/rider-device/poll?versionCode=" + BuildConfig.VERSION_CODE
            + "&versionName=" + android.net.Uri.encode(BuildConfig.VERSION_NAME);
    private static final java.util.concurrent.atomic.AtomicInteger probes = new java.util.concurrent.atomic.AtomicInteger();
    /** On shift and asking the server: what waits rings from here. */
    static volatile boolean watching;

    private static boolean needsTracking(JSONObject data) throws Exception {
        return data.getJSONObject("shift").getBoolean("active") || data.getJSONArray("assigned").length() > 0;
    }

    // Deep links carry no authority. Both start and stop reconcile against
    // the current device's signed poll, including F6.2 outstanding deliveries.
    static void reconcile(Context source, Runnable done) {
        Context context = source.getApplicationContext();
        int generation = probes.incrementAndGet();
        new Thread(() -> {
            try {
                String token = context.getSharedPreferences(TOKEN_PREFS, MODE_PRIVATE).getString(TOKEN_KEY, "");
                if (token == null || token.isEmpty()) return;
                HttpResult response = http("GET", POLL_PATH, TOKEN_HEADER, token, null, 4_000);
                if (generation != probes.get() || !token.equals(context.getSharedPreferences(TOKEN_PREFS, MODE_PRIVATE)
                        .getString(TOKEN_KEY, ""))) return;
                Intent service = new Intent(context, RiderTrackingService.class);
                android.content.SharedPreferences prefs = context.getSharedPreferences(STATUS_PREFS, MODE_PRIVATE);
                if (response.status == 401 || response.status == 403) {
                    context.stopService(service);
                    prefs.edit().putString("error", reason(response.body, "invalid_device_token")).apply();
                    return;
                }
                if (response.status != 200) {
                    retry(context, "offline");
                    return;
                }
                JSONObject data = new JSONObject(response.body);
                boolean active = needsTracking(data);
                String shift = active ? "active" : data.getJSONObject("shift").isNull("pausedUntil") ? "off" : "paused";
                prefs.edit().putString("shift", shift).putString("error", "").apply();
                if (!active) {
                    context.stopService(service);
                    afterPause(context, data.getJSONObject("shift"));
                } else if (canStart(context)) {
                    service.putExtra("initialPoll", response.body);
                    ContextCompat.startForegroundService(context, service);
                }
            } catch (Exception error) {
                retry(context, "service_start_failed");
            } finally {
                if (done != null) done.run();
            }
        }, "rider-shift-check").start();
    }

    /** After a reboot there may be no network yet, or Android may refuse the start: on shift, it asks again in a minute. */
    private static void retry(Context context, String error) {
        android.content.SharedPreferences prefs = context.getSharedPreferences(STATUS_PREFS, MODE_PRIVATE);
        prefs.edit().putString("error", error).apply();
        if (onShift(context)) BootReceiver.checkIn(context, BootReceiver.RETRY_MS);
    }

    /** What the server said last: on shift, also in a pause. */
    static boolean onShift(Context context) {
        String shift = context.getSharedPreferences(STATUS_PREFS, MODE_PRIVATE).getString("shift", "");
        return "active".equals(shift) || "paused".equals(shift);
    }

    /** It can start by itself and has a shift to go back to: after a reboot, or at the end of a pause. */
    static boolean waits(Context context) {
        return canStart(context) && onShift(context);
    }

    /** A pause ends by itself, maybe with the phone locked: it asks again then, to ring. Without a pause, not any more. */
    private static void afterPause(Context context, JSONObject shift) {
        long until = shift.optLong("pausedUntil", -1);
        BootReceiver.checkIn(context, until < 0 ? -1 : Math.max(BootReceiver.RETRY_MS, until - System.currentTimeMillis()));
    }

    /** APK v1.2.1: poll interval while the shift is active. */
    private static final long ACTIVE_TICK_MS = 5_000;
    /** A: a poll this much later than its interval is brought forward by the next GPS reading. */
    private static final long POLL_LATE_EXTRA_MS = 5_000;
    /** A: renewed every poll; it ends by itself if the service dies without releasing it. */
    private static final long WAKE_LOCK_MS = 10 * 60_000;

    // C: GPS intervals (acquisition / publication) and filters.
    private static final long ACTIVE_INTERVAL_MS = 4_000;
    private static final long ACTIVE_MIN_INTERVAL_MS = 2_000;
    private static final long ACTIVE_SEND_MS = 5_000;
    private static final long REST_INTERVAL_MS = 25_000;
    private static final long REST_MIN_INTERVAL_MS = 15_000;
    private static final long REST_SEND_MS = 25_000;
    private static final long REST_AFTER_MS = 5 * 60_000;
    private static final float MOVE_METERS = 50f;
    private static final long MAX_FIX_AGE_MS = 15_000;
    private static final float GOOD_ACCURACY_M = 50f;
    private static final double MAX_SPEED_KMH = 120;
    private static final int MAX_JUMP_DROPS = 3;

    private HandlerThread thread;
    private Handler handler;
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private LocationManager locationManager;
    private PowerManager.WakeLock wakeLock;
    private OrderAlertController alerts;
    private boolean tracking = false;
    private boolean restMode = false;
    private boolean hasOrder = false;
    private volatile boolean polling = false;
    private volatile boolean sending = false;
    private volatile long lastPollAt = 0; // elapsedRealtime
    private long lastSendAt = 0; // elapsedRealtime
    private Location lastGood = null;
    private int jumpDrops = 0;
    private Location anchor = null;
    private long stillSince = 0; // elapsedRealtime
    private volatile String riderId = null;
    private String shownText = "";
    // R2: set in onDestroy; a tick still running never registers GPS afterwards.
    private volatile boolean destroyed = false;

    private final LocationListener listener = this::onLocation;
    private final Runnable tick = this::tick;

    static boolean hasFineLocation(Context context) {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
    }

    /** Location allowed all the time (needed for a start from the background). */
    static boolean alwaysLocated(Context context) {
        return hasFineLocation(context) && (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                        == PackageManager.PERMISSION_GRANTED);
    }

    /** The credential of the GPS is saved on this phone. */
    static boolean linked(Context context) {
        String token = context.getSharedPreferences(TOKEN_PREFS, MODE_PRIVATE).getString(TOKEN_KEY, "");
        return token != null && !token.isEmpty();
    }

    /** R2: credential saved and location allowed all the time. */
    static boolean canStart(Context context) {
        return linked(context) && alwaysLocated(context);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannels();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        thread = new HandlerThread("omnidrop-rider");
        thread.start();
        handler = new Handler(thread.getLooper());
        alerts = OrderAlertController.get(this);
        PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (power != null) {
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "omnidrop:shift");
            wakeLock.setReferenceCounted(false);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // R2: startForeground comes first, always: stopping before it makes Android close the app.
        boolean ready = !token().isEmpty() && hasFineLocation(this);
        try {
            Notification notification = buildNotification("Iniciando GPS");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception error) {
            status("state", "error");
            status("error", "service_start_failed");
            // Android 12+ may refuse it from the background; from the alarm of BootReceiver it does not.
            BootReceiver.checkIn(this, BootReceiver.RETRY_MS);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!ready) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String initial = intent == null ? null : intent.getStringExtra("initialPoll");
        handler.removeCallbacks(tick);
        // Started again by Android, without an answer of the server: it asks first.
        if (initial == null) {
            handler.post(tick);
            return START_STICKY;
        }
        handler.post(() -> {
            if (destroyed) return;
            try {
                lastPollAt = SystemClock.elapsedRealtime();
                applyPoll(new JSONObject(initial));
                if (!destroyed) handler.postDelayed(tick, ACTIVE_TICK_MS);
            } catch (Exception invalid) {
                stopSelf();
            }
        });
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        watching = false;
        handler.removeCallbacksAndMessages(null);
        stopLocation();
        alerts.update(Collections.emptyList());
        releaseWakeLock();
        stopForeground(STOP_FOREGROUND_REMOVE);
        network.shutdownNow();
        thread.quitSafely();
        status("state", "stopped");
        // The shift may go on without the GPS: the other service takes over.
        AlertListenService.check(this, null);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // ---------------------------------------------------------------- loop

    /** Service thread: schedules the next tick and sends the poll to the network thread. */
    private void tick() {
        handler.removeCallbacks(tick);
        if (destroyed) return;
        String current = token();
        if (current.isEmpty()) {
            stopSelf();
            return;
        }
        handler.postDelayed(tick, ACTIVE_TICK_MS);
        if (polling) return;
        polling = true;
        try {
            network.execute(() -> poll(current));
        } catch (Exception rejected) {
            polling = false; // shutting down
        }
    }

    /** Network thread. */
    private void poll(String current) {
        try {
            HttpResult result = http("GET", POLL_PATH, TOKEN_HEADER, current, null, 10_000);
            lastPollAt = SystemClock.elapsedRealtime();
            status("lastPollAt", String.valueOf(System.currentTimeMillis()));
            if (result.status == 401 || result.status == 403) {
                handler.post(() -> fail(reason(result.body, "invalid_device_token")));
                return;
            }
            if (result.status == 200) {
                JSONObject data = new JSONObject(result.body);
                handler.post(() -> applyPoll(data));
            } else {
                status("error", result.status == 0 ? "offline" : reason(result.body, "HTTP " + result.status));
                handler.post(this::refreshNotification);
            }
        } catch (Exception error) {
            status("error", "offline");
        } finally {
            polling = false;
        }
    }

    /** Service thread: shift, wake lock, alarm and GPS from the poll answer. */
    private void applyPoll(JSONObject data) {
        if (destroyed) return;
        riderId = data.optString("riderId", riderId);
        JSONObject shift = data.optJSONObject("shift");
        if (shift == null || !shift.has("active") || data.optJSONArray("assigned") == null) return;
        boolean active = shift.optBoolean("active") || data.optJSONArray("assigned").length() > 0;
        status("shift", active ? "active" : (shift != null && !shift.isNull("pausedUntil") ? "paused" : "off"));
        status("error", "");
        boolean started = active && !watching;
        watching = active;
        // From here on this service asks: the other one steps aside.
        if (started) AlertListenService.check(this, null);
        if (!active) {
            destroyed = true;
            handler.removeCallbacksAndMessages(null);
            stopLocation();
            alerts.update(Collections.emptyList());
            afterPause(this, shift);
            releaseWakeLock();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return;
        }
        hasOrder = data.optJSONArray("assigned").length() > 0;
        AlertListenService.answered(this);
        holdWakeLock();
        BootReceiver.keepAlive(this);
        List<OrderAlertController.Alert> offers = offers(data.optJSONArray("available"));
        alerts.update(shift.optBoolean("active") ? offers : Collections.emptyList());
        startLocation();
        updateMode();
        refreshNotification();
    }

    /** Revoked / invalid credential: remove it and stop; the app shows the reason. */
    private void fail(String reason) {
        getSharedPreferences(TOKEN_PREFS, MODE_PRIVATE).edit().remove(TOKEN_KEY).apply();
        status("state", "error");
        status("error", reason);
        stopLocation();
        alerts.update(Collections.emptyList());
        BootReceiver.checkIn(this, -1);
        releaseWakeLock();
        stopSelf();
    }

    private void holdWakeLock() {
        // Renewing the timeout of a non-counted lock: one hold, 10 more minutes.
        if (wakeLock != null) wakeLock.acquire(WAKE_LOCK_MS);
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
    }

    // ------------------------------------------------------------ location

    private void startLocation() {
        if (destroyed || tracking || locationManager == null || !hasFineLocation(this)) return;
        try {
            // Registered even while the location switch is off: fixes start when it is turned on.
            long interval = restMode ? REST_INTERVAL_MS : ACTIVE_INTERVAL_MS;
            long minInterval = restMode ? REST_MIN_INTERVAL_MS : ACTIVE_MIN_INTERVAL_MS;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                String provider = locationManager.hasProvider(LocationManager.FUSED_PROVIDER)
                        ? LocationManager.FUSED_PROVIDER
                        : LocationManager.GPS_PROVIDER;
                LocationRequest request = new LocationRequest.Builder(interval)
                        .setQuality(LocationRequest.QUALITY_HIGH_ACCURACY)
                        .setMinUpdateIntervalMillis(minInterval)
                        .setMinUpdateDistanceMeters(0f)
                        .setMaxUpdateDelayMillis(0)
                        .build();
                locationManager.requestLocationUpdates(provider, request, handler::post, listener);
                status("provider", provider);
            } else {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, interval, 0f, listener, thread.getLooper());
                status("provider", LocationManager.GPS_PROVIDER);
            }
            tracking = true;
            status("state", "tracking");
            status("gpsMode", restMode ? "rest" : "active");
        } catch (SecurityException error) {
            status("error", "location_permission");
        } catch (IllegalArgumentException error) {
            status("error", "no_location_provider");
        }
    }

    private void stopLocation() {
        if (locationManager != null) {
            try {
                locationManager.removeUpdates(listener);
            } catch (Exception ignored) {
                // nothing to remove
            }
        }
        if (tracking) status("state", "waiting");
        tracking = false;
        restMode = false;
        lastGood = null;
        anchor = null;
        jumpDrops = 0;
    }

    /** C: rest only after 5 min still and without an order; back to high frequency at once. */
    private void updateMode() {
        boolean rest = !hasOrder && anchor != null && stillSince > 0
                && SystemClock.elapsedRealtime() - stillSince >= REST_AFTER_MS;
        if (rest == restMode || !tracking) return;
        stopLocationUpdatesOnly();
        restMode = rest;
        startLocation();
    }

    private void stopLocationUpdatesOnly() {
        try {
            locationManager.removeUpdates(listener);
        } catch (Exception ignored) {
            // nothing to remove
        }
        tracking = false;
    }

    /** Service thread: filters the reading, then hands it to the network thread once. */
    private void onLocation(Location location) {
        if (!tracking || destroyed) return;
        long now = SystemClock.elapsedRealtime();
        // A: a poll that fell behind (processor asleep, slow network) goes now.
        if (now - lastPollAt > ACTIVE_TICK_MS + POLL_LATE_EXTRA_MS && !polling) handler.post(tick);
        if (riderId == null) return;

        // C: age on the monotonic clock; an old reading is never sent.
        long ageMs = (SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos()) / 1_000_000L;
        if (ageMs > MAX_FIX_AGE_MS) return;
        boolean precise = location.hasAccuracy() && location.getAccuracy() <= GOOD_ACCURACY_M;
        if (lastGood != null) {
            double seconds = (location.getElapsedRealtimeNanos() - lastGood.getElapsedRealtimeNanos()) / 1e9;
            if (seconds <= 0) return; // same or older reading
            // C: an imprecise reading while a precise one is recent: keep the precise one.
            boolean lastPrecise = lastGood.hasAccuracy() && lastGood.getAccuracy() <= GOOD_ACCURACY_M;
            if (!precise && lastPrecise && seconds < MAX_FIX_AGE_MS / 1000.0) return;
            // C: impossible jump; after 3 in a row the new place is accepted (the old one was wrong).
            double kmh = location.distanceTo(lastGood) / seconds * 3.6;
            if (kmh > MAX_SPEED_KMH && jumpDrops < MAX_JUMP_DROPS) {
                jumpDrops++;
                return;
            }
        }
        jumpDrops = 0;
        lastGood = location;

        // C: still or moving (hysteresis for the rest mode).
        if (anchor == null || location.distanceTo(anchor) > MOVE_METERS) {
            anchor = location;
            stillSince = now;
            if (restMode) updateMode();
        } else if (!restMode) {
            updateMode();
        }

        long sendEvery = restMode ? REST_SEND_MS : ACTIVE_SEND_MS;
        if (sending || now - lastSendAt < sendEvery) return;
        lastSendAt = now;
        sending = true;
        String rider = riderId;
        String current = token();
        try {
            network.execute(() -> send(location, rider, current));
        } catch (Exception rejected) {
            sending = false;
        }
    }

    /** Network thread: one POST per reading, with its age at the moment it leaves. */
    private void send(Location location, String rider, String current) {
        try {
            long ageMs = (SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos()) / 1_000_000L;
            if (ageMs > MAX_FIX_AGE_MS) return; // waited too long for the network: too old now
            JSONObject body = new JSONObject();
            body.put("riderId", rider);
            body.put("latitude", location.getLatitude());
            body.put("longitude", location.getLongitude());
            body.put("fixAgeMs", ageMs);
            if (location.hasAccuracy()) body.put("accuracyM", location.getAccuracy());
            if (location.hasBearing()) body.put("headingDeg", location.getBearing() % 360);
            if (location.hasSpeed()) body.put("speedKmh", location.getSpeed() * 3.6);
            HttpResult result = http("POST", "/api/rider-location", TOKEN_HEADER, current, body.toString(), 10_000);
            if (result.status == 401 || result.status == 403) {
                handler.post(() -> fail(reason(result.body, "invalid_device_token")));
                return;
            }
            status("lastSendAt", String.valueOf(System.currentTimeMillis()));
            status("lastSendResult", result.status == 200 ? "OK" : (result.status == 0 ? "Sin conexión" : "Error " + result.status));
            if (location.hasAccuracy()) status("lastAccuracy", String.valueOf(Math.round(location.getAccuracy())));
        } catch (Exception error) {
            status("lastSendResult", "Sin conexión");
        } finally {
            sending = false;
        }
    }

    // -------------------------------------------------------- notifications

    private void createChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
                new NotificationChannel(TRACKING_CHANNEL, "Servicio de turno", NotificationManager.IMPORTANCE_LOW));
    }

    private PendingIntent openApp() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification buildNotification(String text) {
        shownText = text;
        return new NotificationCompat.Builder(this, TRACKING_CHANNEL)
                .setSmallIcon(R.drawable.ic_tracking)
                .setContentTitle(getString(R.string.app_name))
                .setContentText(text)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openApp())
                .build();
    }

    private void refreshNotification() {
        if (destroyed) return;
        boolean gpsOn = locationManager != null && LocationManagerCompat.isLocationEnabled(locationManager);
        String text = !tracking ? "Iniciando GPS" : (gpsOn ? "En turno · enviando tu ubicación" : "⚠️ Activá la ubicación del celular");
        if (text.equals(shownText)) return;
        getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification(text));
    }

    /** The orders on offer in the poll (the count is shown in the app). */
    private List<OrderAlertController.Alert> offers(JSONArray available) {
        List<OrderAlertController.Alert> offers = new ArrayList<>();
        if (available != null) {
            for (int i = 0; i < available.length(); i++) {
                JSONObject order = available.optJSONObject(i);
                if (order == null || order.optString("id").isEmpty()) continue;
                offers.add(new OrderAlertController.Alert(order.optString("id"), "order", true));
            }
        }
        status("available", String.valueOf(offers.size()));
        return offers;
    }

    // ---------------------------------------------------------------- utils

    private String token() {
        String value = getSharedPreferences(TOKEN_PREFS, MODE_PRIVATE).getString(TOKEN_KEY, "");
        return value == null ? "" : value;
    }

    private void status(String key, String value) {
        getSharedPreferences(STATUS_PREFS, MODE_PRIVATE).edit().putString(key, value).apply();
    }

    private static String reason(String body, String fallback) {
        try {
            String value = new JSONObject(body).optString("reason", "");
            return value.isEmpty() ? fallback : value;
        } catch (Exception error) {
            return fallback;
        }
    }

    static final class HttpResult {
        final int status;
        final String body;

        HttpResult(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    /** Only to the pilot, with one credential: the GPS one (TOKEN_HEADER) or the session of the page (AlertListenService). */
    static HttpResult http(String method, String path, String header, String credential, String json, int timeout) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(API_BASE + path).openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(timeout);
            connection.setReadTimeout(timeout);
            connection.setInstanceFollowRedirects(false); // the credential never travels to another address
            connection.setRequestProperty(header, credential);
            if (json != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("content-type", "application/json");
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(json.getBytes(StandardCharsets.UTF_8));
                }
            }
            int code = connection.getResponseCode();
            InputStream in = code >= 400 ? connection.getErrorStream() : connection.getInputStream();
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            if (in != null) {
                byte[] chunk = new byte[4096];
                int read;
                while ((read = in.read(chunk)) != -1) buffer.write(chunk, 0, read);
                in.close();
            }
            return new HttpResult(code, buffer.toString("UTF-8"));
        } catch (Exception error) {
            return new HttpResult(0, "");
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
