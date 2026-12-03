package com.omnidrop.pi.rider;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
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
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Bloque 7D: native heartbeat + GPS, independent of the WebView.
 *
 * Always on (START_STICKY) while the phone is linked. Every 15 s it calls
 * /api/rider-device/poll (heartbeat): the server answers whether the rider's
 * shift (reported by Pi Browser) is active. GPS runs only while it is; then
 * each fix is sent to /api/rider-location at most every 5 s. New available
 * orders raise a notification even with the app closed.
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
    private static final String ORDERS_CHANNEL = "omnidrop_orders";
    private static final int NOTIFICATION_ID = 7001;
    private static final long TICK_MS = 15_000;
    private static final long SEND_MS = 5_000;

    private HandlerThread thread;
    private Handler handler;
    private LocationManager locationManager;
    private boolean tracking = false;
    private long lastSendAt = 0;
    private String riderId = null;
    private Set<String> knownIds = null;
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
        thread.quitSafely();
        status("state", "stopped");
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // ---------------------------------------------------------------- loop

    private void tick() {
        try {
            String current = token();
            if (current.isEmpty()) {
                stopSelf();
                return;
            }
            HttpResult result = http("GET", "/api/rider-device/poll", current, null);
            status("lastPollAt", String.valueOf(System.currentTimeMillis()));
            if (result.status == 401 || result.status == 403) {
                fail(reason(result.body, "invalid_device_token"));
                return;
            }
            if (result.status == 200) {
                JSONObject data = new JSONObject(result.body);
                riderId = data.optString("riderId", riderId);
                JSONObject shift = data.optJSONObject("shift");
                boolean active = shift != null && shift.optBoolean("active", false);
                status("shift", active ? "active" : (shift != null && !shift.isNull("pausedUntil") ? "paused" : "off"));
                status("error", "");
                notifyNewOrders(data.optJSONArray("available"), active);
                if (active) startLocation();
                else stopLocation();
            } else {
                status("error", result.status == 0 ? "offline" : reason(result.body, "HTTP " + result.status));
            }
            refreshNotification();
        } catch (Exception error) {
            status("error", "offline");
        } finally {
            if (!destroyed && !token().isEmpty()) handler.postDelayed(tick, TICK_MS);
        }
    }

    /** Revoked / invalid credential: remove it and stop; the app shows the reason. */
    private void fail(String reason) {
        getSharedPreferences(TOKEN_PREFS, MODE_PRIVATE).edit().remove(TOKEN_KEY).apply();
        status("state", "error");
        status("error", reason);
        stopLocation();
        stopSelf();
    }

    // ------------------------------------------------------------ location

    private void startLocation() {
        if (destroyed || tracking || locationManager == null || !hasFineLocation(this)) return;
        try {
            // Registered even while the location switch is off: fixes start when it is turned on.
            java.util.List<String> providers = locationManager.getAllProviders();
            if (providers.contains(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, SEND_MS, 10f, listener, thread.getLooper());
            }
            if (providers.contains(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, SEND_MS, 10f, listener, thread.getLooper());
            }
            tracking = true;
            status("state", "tracking");
        } catch (SecurityException error) {
            status("error", "location_permission");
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
    }

    private void onLocation(Location location) {
        long now = System.currentTimeMillis();
        if (!tracking || riderId == null || now - lastSendAt < SEND_MS) return;
        lastSendAt = now;
        try {
            JSONObject body = new JSONObject();
            body.put("riderId", riderId);
            body.put("latitude", location.getLatitude());
            body.put("longitude", location.getLongitude());
            if (location.hasAccuracy()) body.put("accuracyM", location.getAccuracy());
            if (location.hasBearing()) body.put("headingDeg", location.getBearing() % 360);
            if (location.hasSpeed()) body.put("speedKmh", location.getSpeed() * 3.6);
            HttpResult result = http("POST", "/api/rider-location", token(), body.toString());
            if (result.status == 401 || result.status == 403) {
                fail(reason(result.body, "invalid_device_token"));
                return;
            }
            status("lastSendAt", String.valueOf(now));
            status("lastSendResult", result.status == 200 ? "OK" : (result.status == 0 ? "Sin conexión" : "Error " + result.status));
        } catch (Exception error) {
            status("lastSendResult", "Sin conexión");
        }
    }

    // -------------------------------------------------------- notifications

    private void createChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
                new NotificationChannel(TRACKING_CHANNEL, "Servicio de turno", NotificationManager.IMPORTANCE_LOW));
        NotificationChannel orders =
                new NotificationChannel(ORDERS_CHANNEL, "Pedidos nuevos", NotificationManager.IMPORTANCE_HIGH);
        orders.setDescription("Aviso con sonido de pedidos nuevos");
        orders.enableVibration(true);
        manager.createNotificationChannel(orders);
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

    /** R2: the count is always shown; the sound alert only while on shift. */
    private void notifyNewOrders(JSONArray available, boolean onShift) {
        if (available == null) return;
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < available.length(); i++) {
            JSONObject order = available.optJSONObject(i);
            if (order != null) ids.add(order.optString("id"));
        }
        status("available", String.valueOf(ids.size()));
        boolean fresh = false;
        if (knownIds != null && onShift) {
            for (String id : ids) if (!knownIds.contains(id)) fresh = true;
        }
        knownIds = ids;
        if (!fresh) return;
        Notification notification = new NotificationCompat.Builder(this, ORDERS_CHANNEL)
                .setSmallIcon(R.drawable.ic_tracking)
                .setContentTitle("🛵 ¡Pedido nuevo disponible!")
                .setContentText("Abrí OmniDrop en Pi Browser para tomarlo.")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .build();
        try {
            getSystemService(NotificationManager.class).notify((int) (System.currentTimeMillis() % 1_000_000) + 1, notification);
        } catch (SecurityException ignored) {
            // notifications not allowed
        }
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
