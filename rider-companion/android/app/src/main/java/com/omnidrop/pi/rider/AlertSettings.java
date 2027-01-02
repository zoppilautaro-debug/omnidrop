package com.omnidrop.pi.rider;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.location.LocationManagerCompat;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * v1.5.1: what the phone must allow for the alarm to be heard with the screen locked, read from the
 * system, and the way to each setting. The web asks for it once the person is in its role
 * (OmniDropWebActivity), and OmniRider also on its GPS screen (LocationSettingsPlugin).
 *
 * v1.5.2: also the location of OmniRider, for the same step by step guide, and which phone and version
 * it is, for the report of a problem that the person sends to Support.
 *
 * v1.5.3: and whether it is really listening, with its longest silence.
 */
final class AlertSettings {
    private static final String ASKED_PREFS = "omnidrop_rider_asked";
    /** Xiaomi does not let its own settings be read: the person says they are on. Same place as www/app.js. */
    private static final String CONFIRMED = "omnidrop_autostart_ok";

    private AlertSettings() {}

    /** For the page (lib/omnidrop/native-alerts.ts): plain values, never a credential nor whose phone it is. */
    static JSONObject state(Context context) throws JSONException {
        boolean rider = "rider".equals(BuildConfig.ROLE);
        JSONObject state = new JSONObject()
                .put("notifications", alarmOn(context))
                .put("battery", batteryOn(context))
                .put("exactAlarm", exactAlarmOn(context))
                .put("fullScreen", fullScreenOn(context))
                .put("maker", maker())
                .put("confirmed", "1".equals(context
                        .getSharedPreferences(RiderTrackingService.TOKEN_PREFS, Context.MODE_PRIVATE).getString(CONFIRMED, "")))
                // v1.5.3: what really happens, not what the permissions allow. Nothing to listen for: it is left out.
                .put("listening", AlertListenService.listening(context))
                .put("silence", AlertListenService.silence(context))
                .put("model", Build.MANUFACTURER + " " + Build.MODEL)
                .put("android", Build.VERSION.RELEASE)
                .put("app", BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")");
        return rider ? state.put("background", RiderTrackingService.alwaysLocated(context))
                .put("gps", gpsOn(context)).put("linked", RiderTrackingService.linked(context)) : state;
    }

    /** The location switch of the phone. */
    static boolean gpsOn(Context context) {
        LocationManager manager = context.getSystemService(LocationManager.class);
        return manager != null && LocationManagerCompat.isLocationEnabled(manager);
    }

    static void confirm(Context context) {
        context.getSharedPreferences(RiderTrackingService.TOKEN_PREFS, Context.MODE_PRIVATE)
                .edit().putString(CONFIRMED, "1").apply();
    }

    static boolean batteryOn(Context context) {
        PowerManager power = context.getSystemService(PowerManager.class);
        return power != null && power.isIgnoringBatteryOptimizations(context.getPackageName());
    }

    /** Notifications allowed, and the alarm channel still at "high" (it pops up). */
    static boolean alarmOn(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        OrderAlertController.createChannels(context);
        NotificationChannel channel = context.getSystemService(NotificationManager.class)
                .getNotificationChannel(OrderAlertController.CHANNEL);
        return channel != null && channel.getImportance() >= NotificationManager.IMPORTANCE_HIGH;
    }

    /** Android 12 and 12L let the person take it away; before it is not needed, and later it comes with the app. */
    static boolean exactAlarmOn(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || (alarms != null && alarms.canScheduleExactAlarms());
    }

    /** From Android 14 the person may take it away. */
    static boolean fullScreenOn(Context context) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                || context.getSystemService(NotificationManager.class).canUseFullScreenIntent();
    }

    /** "xiaomi" (also Redmi and POCO), "samsung", or "" when nothing else has to be said. */
    static String maker() {
        String maker = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(Locale.ROOT);
        if (maker.contains("xiaomi") || maker.contains("redmi") || maker.contains("poco")) return "xiaomi";
        return maker.contains("samsung") ? "samsung" : "";
    }

    /** Opens the setting of one item; without its own screen, the settings page of the app, which has them all. */
    static boolean fix(Activity activity, String item) {
        String pkg = activity.getPackageName();
        Uri app = Uri.parse("package:" + pkg);
        boolean ok = false;
        switch (item) {
            case "notifications":
                if (!NotificationManagerCompat.from(activity).areNotificationsEnabled()) {
                    ok = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                                    && askOnce(activity, "notifications", Manifest.permission.POST_NOTIFICATIONS))
                            || launch(activity, new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                    .putExtra(Settings.EXTRA_APP_PACKAGE, pkg));
                    break;
                }
                // Allowed, but the alarm itself was lowered.
            case "alarm":
                OrderAlertController.createChannels(activity);
                ok = launch(activity, new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                                .putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
                                .putExtra(Settings.EXTRA_CHANNEL_ID, OrderAlertController.CHANNEL))
                        || launch(activity, new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                .putExtra(Settings.EXTRA_APP_PACKAGE, pkg));
                break;
            case "battery":
                ok = launch(activity, new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app))
                        || launch(activity, new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                break;
            case "exactAlarm":
                ok = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                        && launch(activity, new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app));
                break;
            case "fullScreen":
                ok = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                        && launch(activity, new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app));
                break;
            // Only OmniRider.
            case "gps":
                ok = launch(activity, new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                break;
            case "location":
                ok = askLocation(activity);
                break;
            case "background":
                // Android 11+ opens the location permission page ("Permitir todo el tiempo").
                ok = RiderTrackingService.hasFineLocation(activity) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                        ? askOnce(activity, "background", Manifest.permission.ACCESS_BACKGROUND_LOCATION) : askLocation(activity);
                break;
            // Xiaomi / Redmi / POCO (MIUI, HyperOS): screens of their own.
            case "autostart":
                ok = launch(activity, new Intent().setComponent(new ComponentName("com.miui.securitycenter",
                        "com.miui.permcenter.autostart.AutoStartManagementActivity")));
                break;
            case "noLimits":
                ok = launch(activity, new Intent().setComponent(new ComponentName("com.miui.powerkeeper",
                                "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"))
                        .putExtra("package_name", pkg)
                        .putExtra("package_label", activity.getString(R.string.app_name)));
                break;
            case "lockScreen":
                ok = launch(activity, new Intent("miui.intent.action.APP_PERM_EDITOR")
                        .setClassName("com.miui.securitycenter",
                                "com.miui.permcenter.permissions.PermissionsEditorActivity")
                        .putExtra("extra_pkgname", pkg));
                break;
            default:
                break;
        }
        return ok || launch(activity, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app));
    }

    /**
     * The system dialog the first time (and while Android still shows it); after a
     * refusal it no longer appears, so false sends the person to the settings page.
     */
    static boolean askOnce(Activity activity, String key, String... permissions) {
        SharedPreferences asked = activity.getSharedPreferences(ASKED_PREFS, Context.MODE_PRIVATE);
        boolean first = !asked.getBoolean(key, false);
        if (!first && !ActivityCompat.shouldShowRequestPermissionRationale(activity, permissions[0])) return false;
        asked.edit().putBoolean(key, true).apply();
        ActivityCompat.requestPermissions(activity, permissions, 7000);
        return true;
    }

    private static boolean askLocation(Activity activity) {
        return askOnce(activity, "location",
                Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION);
    }

    static boolean launch(Context context, Intent intent) {
        try {
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (Exception error) {
            return false;
        }
    }
}
