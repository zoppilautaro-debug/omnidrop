package com.omnidrop.pi.rider;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.provider.Settings;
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
 * APK v1.2.1: "Probar alarma" (testAlarm).
 * v1.5.1: what the alarm needs is shared with the web of the three apps (AlertSettings).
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

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", gpsOn());
        call.resolve(result);
    }

    @PluginMethod
    public void open(PluginCall call) {
        if (!AlertSettings.launch(getContext(), new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))) {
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
        result.put("battery", AlertSettings.batteryOn(context));
        result.put("notifications", NotificationManagerCompat.from(context).areNotificationsEnabled());
        result.put("alarm", AlertSettings.alarmOn(context));
        // R2: Xiaomi / Redmi / POCO (HyperOS) also need "Inicio automático", which cannot be read.
        result.put("xiaomi", "xiaomi".equals(AlertSettings.maker()));
        call.resolve(result);
    }

    /** Bloque 7D: fix one item: gps | location | background, or one of AlertSettings. */
    @PluginMethod
    public void fix(PluginCall call) {
        String item = call.getString("item", "");
        boolean ok = false;
        switch (item) {
            case "gps":
                ok = AlertSettings.launch(getContext(), new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                break;
            case "location":
                ok = askLocation();
                break;
            case "background":
                // Android 11+ opens the location permission page ("Permitir todo el tiempo").
                ok = RiderTrackingService.hasFineLocation(getContext())
                        ? AlertSettings.askOnce(getActivity(), "background", backgroundPermission()) : askLocation();
                break;
            default:
                break;
        }
        // The rest, and the app's settings page when its own one does not open.
        if (ok || AlertSettings.fix(getActivity(), item)) call.resolve();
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
        if (AlertSettings.launch(getContext(), new Intent(getContext(), OmniDropWebActivity.class))) call.resolve();
        else call.reject("web_unavailable");
    }

    /** APK v1.2.1: "Probar alarma": the real one, also out of the shift. */
    @PluginMethod
    public void testAlarm(PluginCall call) {
        OrderAlertController.get(getContext()).test();
        call.resolve();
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

    private static String backgroundPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? Manifest.permission.ACCESS_BACKGROUND_LOCATION
                : Manifest.permission.ACCESS_FINE_LOCATION;
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean askLocation() {
        return AlertSettings.askOnce(getActivity(), "location",
                Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION);
    }
}
