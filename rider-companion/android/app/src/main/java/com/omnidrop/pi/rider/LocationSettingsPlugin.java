package com.omnidrop.pi.rider;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bloque 7C: whether the phone's location (GPS) switch is on, and a shortcut to its settings.
 * Bloque 7D: permission checklist (GPS, background location, battery, notifications),
 * one-tap shortcuts for each, and control of the native RiderTrackingService.
 * APK v1.2: also checks the new-order alarm channel (not muted, not lowered).
 * APK v1.2.1: "Probar alarma (5 s)" (testAlarm).
 */
@CapacitorPlugin(name = "LocationSettings")
public class LocationSettingsPlugin extends Plugin {

    private final SharedPreferences.OnSharedPreferenceChangeListener changes = (prefs, key) -> {
        if ("shift".equals(key) || "state".equals(key) || "lastSendResult".equals(key) ||
                "lastSendAt".equals(key) || "error".equals(key) || "available".equals(key)) {
            notifyListeners("trackingChanged", new JSObject());
        }
    };

    @Override public void load() {
        getContext().getSharedPreferences(RiderTrackingService.STATUS_PREFS, Context.MODE_PRIVATE)
                .registerOnSharedPreferenceChangeListener(changes);
    }

    @Override protected void handleOnDestroy() {
        getContext().getSharedPreferences(RiderTrackingService.STATUS_PREFS, Context.MODE_PRIVATE)
                .unregisterOnSharedPreferenceChangeListener(changes);
        super.handleOnDestroy();
    }

    private static final String ASKED_PREFS = "omnidrop_rider_asked";

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", gpsOn());
        call.resolve(result);
    }

    @PluginMethod
    public void open(PluginCall call) {
        if (!launch(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))) {
            call.reject("location_settings_unavailable");
            return;
        }
        call.resolve();
    }

    /** Bloque 7D: the four checks of the setup assistant. */
    @PluginMethod
    public void checks(PluginCall call) {
        Context context = getContext();
        JSObject result = new JSObject();
        result.put("gps", gpsOn());
        result.put("location", RiderTrackingService.hasFineLocation(context));
        result.put("background", granted(backgroundPermission()));
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        result.put("battery", power != null && power.isIgnoringBatteryOptimizations(context.getPackageName()));
        result.put("notifications", NotificationManagerCompat.from(context).areNotificationsEnabled());
        result.put("alarm", alarmOn(context));
        // R2: Xiaomi / Redmi / POCO (HyperOS) also need "Inicio automático", which cannot be read.
        result.put("xiaomi", isXiaomi());
        call.resolve(result);
    }

    /** Bloque 7D: fix one item: gps | location | background | battery | notifications | app. */
    @PluginMethod
    public void fix(PluginCall call) {
        String item = call.getString("item", "");
        String pkg = getContext().getPackageName();
        Uri packageUri = Uri.parse("package:" + pkg);
        boolean ok;
        switch (item) {
            case "gps":
                ok = launch(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                break;
            case "location":
                ok = askOnce("location", new String[] {
                    Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION
                });
                break;
            case "background":
                // Android 11+ opens the location permission page ("Permitir todo el tiempo").
                ok = !RiderTrackingService.hasFineLocation(getContext())
                        ? askOnce("location", new String[] {
                            Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION
                        })
                        : askOnce("background", new String[] { backgroundPermission() });
                break;
            case "battery":
                ok = launch(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, packageUri))
                        || launch(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                break;
            case "notifications":
                ok = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        && askOnce("notifications", new String[] { Manifest.permission.POST_NOTIFICATIONS });
                if (!ok) {
                    ok = launch(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, pkg));
                }
                break;
            case "alarm":
                // APK v1.2: the alarm channel's own settings page (importance, lock screen).
                ok = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && launch(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                                .putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
                                .putExtra(Settings.EXTRA_CHANNEL_ID, OrderAlertController.CHANNEL));
                if (!ok) {
                    ok = launch(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, pkg));
                }
                break;
            case "autostart":
                // R2: HyperOS / MIUI autostart list; the app settings page is the fallback.
                ok = launch(new Intent().setComponent(new ComponentName(
                        "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")));
                break;
            default:
                ok = false;
        }
        // Fallback (and "app"): the app's settings page (permissions, battery, Xiaomi autostart).
        if (!ok) ok = launch(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri));
        if (ok) call.resolve();
        else call.reject("settings_unavailable");
    }

    /** R2: the installed version, shown in the app (versionName from build.gradle). */
    @PluginMethod
    public void info(PluginCall call) {
        JSObject result = new JSObject();
        try {
            result.put("version", getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0).versionName);
        } catch (Exception error) {
            result.put("version", "");
        }
        call.resolve(result);
    }

    /** v1.3.0: back to the OmniDrop web, as it was left. */
    @PluginMethod
    public void openWeb(PluginCall call) {
        if (launch(new Intent(getContext(), OmniDropWebActivity.class))) call.resolve();
        else call.reject("web_unavailable");
    }

    /** APK v1.2.1: "Probar alarma" (v1.2.2: 12 s, the 7 s ramp + 5 s at full volume). */
    @PluginMethod
    public void testAlarm(PluginCall call) {
        JSObject result = new JSObject();
        result.put("ok", OrderAlertController.test());
        call.resolve(result);
    }

    @PluginMethod
    public void startService(PluginCall call) {
        RiderTrackingService.reconcile(getContext(), () -> call.resolve());
    }

    @PluginMethod
    public void stopService(PluginCall call) {
        getContext().stopService(new Intent(getContext(), RiderTrackingService.class));
        getContext().getSharedPreferences(RiderTrackingService.STATUS_PREFS, Context.MODE_PRIVATE).edit().clear().apply();
        call.resolve();
    }

    /** Bloque 7D: what the service last wrote (state, shift, error, lastSendAt, ...). */
    @PluginMethod
    public void serviceStatus(PluginCall call) {
        SharedPreferences prefs =
                getContext().getSharedPreferences(RiderTrackingService.STATUS_PREFS, Context.MODE_PRIVATE);
        JSObject result = new JSObject();
        for (String key : prefs.getAll().keySet()) result.put(key, prefs.getString(key, ""));
        call.resolve(result);
    }

    // ---------------------------------------------------------------- utils

    private boolean gpsOn() {
        LocationManager manager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        return manager != null && LocationManagerCompat.isLocationEnabled(manager);
    }

    /** APK v1.2: notifications allowed and the alarm channel still at "high" (pops up and vibrates). */
    private static boolean alarmOn(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        OrderAlertController.createChannel(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = manager == null ? null : manager.getNotificationChannel(OrderAlertController.CHANNEL);
        return channel != null && channel.getImportance() >= NotificationManager.IMPORTANCE_HIGH;
    }

    private static boolean isXiaomi() {
        String maker = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(java.util.Locale.ROOT);
        return maker.contains("xiaomi") || maker.contains("redmi") || maker.contains("poco");
    }

    private static String backgroundPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? Manifest.permission.ACCESS_BACKGROUND_LOCATION
                : Manifest.permission.ACCESS_FINE_LOCATION;
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    /**
     * The system dialog the first time (and while Android still shows it); after a
     * refusal it no longer appears, so false sends the user to the settings page.
     */
    private boolean askOnce(String key, String[] permissions) {
        if (getActivity() == null) return false;
        SharedPreferences asked = getContext().getSharedPreferences(ASKED_PREFS, Context.MODE_PRIVATE);
        boolean first = !asked.getBoolean(key, false);
        if (!first && !ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), permissions[0])) return false;
        asked.edit().putBoolean(key, true).apply();
        ActivityCompat.requestPermissions(getActivity(), permissions, 7000);
        return true;
    }

    private boolean launch(Intent intent) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            return true;
        } catch (Exception error) {
            return false;
        }
    }
}
