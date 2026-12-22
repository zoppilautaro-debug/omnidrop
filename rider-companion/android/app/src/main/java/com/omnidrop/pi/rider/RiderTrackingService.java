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
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Bloque 7D: native heartbeat + GPS, independent of the WebView.
 *
 * Always on (START_STICKY) while the phone is linked. Every 15 s it calls
 * /api/rider-device/poll (heartbeat): the server answers whether the rider's
 * shift (reported by Pi Browser) is active. GPS runs only while it is.
 *
 * APK v1.2.1: the poll runs every 5 s while the shift is active (new orders
 * ring sooner, and the alarm stops sooner once the order is taken), 15 s
 * otherwise.
 *
 * APK v1.2 (Bloques 3 y 4):
 * - A: while the shift is active a partial wake lock (10 min, renewed every
 *   poll) keeps the processor awake, so the poll keeps its pace with the
 *   screen off; it is released on pause, end of shift and when the service
 *   stops. All network calls run on one dedicated thread, so a slow network
 *   never blocks the GPS or the poll timer; a GPS reading brings forward a
 *   poll that fell behind.
 * - B: new orders ring through OrderAlertController (strong alarm, R11 rule).
 * - C: Android's fused provider (API 31+; GPS before), no Play Services.
 *   Readings older than 15 s, impossible jumps (> 120 km/h) and imprecise
 *   readings while a precise one is recent are dropped; each reading is sent
 *   once, with its age (fixAgeMs). High frequency (4 s, no distance filter)
 *   with an order or moving; rest (25 s) only after 5 min still without one.
 *
 * The credential is the one the web layer saves with @capacitor/preferences
 * (SharedPreferences "CapacitorStorage"). A revoked or invalid credential is
 * removed here and the service stops; the reason is left in STATUS_PREFS.
 */
public class RiderTrackingService extends Service {

    static final String API_BASE = "https://omnidrop-iota.vercel.app";
    static final String TOKEN_PREFS = "CapacitorStorage";
    static final String TOKEN_KEY = "omnidrop_device_token";
    static final String STATUS_PREFS = "omnidrop_rider_status";
    private static final String TRACKING_CHANNEL = "omnidrop_tracking";
    private static final int NOTIFICATION_ID = 7001;
    private static final long TICK_MS = 15_000;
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
    private volatile boolean shiftActive = false;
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

    /** R2: credential saved and location allowed all the time (needed for a start from the background). */
    static boolean canStart(Context context) {
        String token = context.getSharedPreferences(TOKEN_PREFS, MODE_PRIVATE).getString(TOKEN_KEY, "");
        boolean background = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
        return token != null && !token.isEmpty() && hasFineLocation(context) && background;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannels();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        thread = new HandlerThread("omnidrop-rider");
        thread.start();
        handler = new Handler(thread.getLooper());
        alerts = new OrderAlertController(this, handler);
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
            Notification notification = buildNotification("Esperando turno");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception error) {
            status("state", "error");
            status("error", "service_start_failed");
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!ready) {
            stopSelf();
            return START_NOT_STICKY;
        }
        status("state", "waiting");
        status("error", "");
        handler.removeCallbacks(tick);
        handler.post(tick);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        handler.removeCallbacksAndMessages(null);
        stopLocation();
        alerts.release();
        releaseWakeLock();
        network.shutdownNow();
        thread.quitSafely();
        status("state", "stopped");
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
        handler.postDelayed(tick, pollInterval());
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
            HttpResult result = http("GET", "/api/rider-device/poll?versionCode=" + BuildConfig.VERSION_CODE
                    + "&versionName=" + android.net.Uri.encode(BuildConfig.VERSION_NAME), current, null);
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
        boolean active = shift != null && shift.optBoolean("active", false);
        status("shift", active ? "active" : (shift != null && !shift.isNull("pausedUntil") ? "paused" : "off"));
        status("error", "");
        // APK v1.2.1: on shift, the next poll in 5 s (not the 15 s already scheduled).
        boolean wasActive = shiftActive;
        shiftActive = active;
        if (active && !wasActive) {
            handler.removeCallbacks(tick);
            handler.postDelayed(tick, ACTIVE_TICK_MS);
        }
        JSONArray assigned = data.optJSONArray("assigned");
        hasOrder = assigned != null && assigned.length() > 0;
        if (active) holdWakeLock();
        else releaseWakeLock();
        alerts.onPoll(ids(data.optJSONArray("available")), active);
        if (active) {
            startLocation();
            updateMode();
        } else {
            stopLocation();
        }
        refreshNotification();
    }

    /** Revoked / invalid credential: remove it and stop; the app shows the reason. */
    private void fail(String reason) {
        getSharedPreferences(TOKEN_PREFS, MODE_PRIVATE).edit().remove(TOKEN_KEY).apply();
        status("state", "error");
        status("error", reason);
        stopLocation();
        alerts.stop();
        releaseWakeLock();
        stopSelf();
    }

    /** APK v1.2.1: 5 s while the shift is active, 15 s otherwise. */
    private long pollInterval() {
        return shiftActive ? ACTIVE_TICK_MS : TICK_MS;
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
        if (now - lastPollAt > pollInterval() + POLL_LATE_EXTRA_MS && !polling) handler.post(tick);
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
            HttpResult result = http("POST", "/api/rider-location", current, body.toString());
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
                .setContentTitle("OmniDrop π Rider")
                .setContentText(text)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openApp())
                .build();
    }

    private void refreshNotification() {
        boolean gpsOn = locationManager != null && LocationManagerCompat.isLocationEnabled(locationManager);
        String text = !tracking ? "Esperando turno" : (gpsOn ? "En turno · enviando tu ubicación" : "⚠️ Activá la ubicación del celular");
        if (text.equals(shownText)) return;
        getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification(text));
    }

    /** The available order ids of the poll (the count is shown in the app). */
    private Set<String> ids(JSONArray available) {
        Set<String> ids = new HashSet<>();
        if (available != null) {
            for (int i = 0; i < available.length(); i++) {
                JSONObject order = available.optJSONObject(i);
                if (order != null && !order.optString("id").isEmpty()) ids.add(order.optString("id"));
            }
        }
        status("available", String.valueOf(ids.size()));
        return ids;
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

    private static final class HttpResult {
        final int status;
        final String body;

        HttpResult(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    private static HttpResult http(String method, String path, String token, String json) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(API_BASE + path).openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(10_000);
            connection.setRequestProperty("x-omnidrop-device-token", token);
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
