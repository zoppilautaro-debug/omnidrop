package com.omnidrop.pi.rider;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;

/**
 * Brings the listening back after a reboot, an update of the app or, since v1.5.1, when a pause of the
 * rider ends or the phone closed it: an exact alarm that moves forward while it listens and only goes off if it stopped.
 * It never starts anything by itself: the server is asked first, always.
 */
public class BootReceiver extends BroadcastReceiver {
    static final long RETRY_MS = 60_000;
    private static final String ACTION_CHECK = "com.omnidrop.pi.rider.CHECK";
    private static final long KEEP_ALIVE_MS = 5 * 60_000;
    private static volatile long keptAt; // elapsedRealtime, 0: nothing set

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                && !ACTION_CHECK.equals(action)) return;
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) AppUpdater.installed(context);
        Runnable done = goAsync()::finish;
        // OmniRider with its GPS linked: first that service, and the other one only if it does not start.
        if (RiderTrackingService.waits(context)) RiderTrackingService.reconcile(context, () -> AlertListenService.check(context, done));
        else AlertListenService.check(context, done);
    }

    /** Asks the server again after this time, also with the phone asleep. Below zero: not any more. */
    static void checkIn(Context context, long delayMs) {
        keptAt = 0;
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent check = PendingIntent.getBroadcast(context, 5,
                new Intent(context, BootReceiver.class).setAction(ACTION_CHECK),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        alarms.cancel(check);
        if (delayMs < 0) return;
        long at = SystemClock.elapsedRealtime() + delayMs;
        try {
            if (AlertSettings.exactAlarmOn(context)) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, check);
                return;
            }
        } catch (SecurityException taken) {
            // taken away right now: the other one
        }
        alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, check);
    }

    /** Called on every answer while it listens; the alarm is moved once a minute. */
    static void keepAlive(Context context) {
        long now = SystemClock.elapsedRealtime();
        if (keptAt != 0 && now - keptAt < 60_000) return;
        checkIn(context, KEEP_ALIVE_MS);
        keptAt = now;
    }
}
