package com.omnidrop.pi.rider;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/**
 * R2: starts RiderTrackingService after a reboot or an app update, so the rider
 * does not have to open the app. Only when it can run (credential saved and
 * location "allowed all the time"); Xiaomi also needs "Inicio automático".
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) return;
        if (!RiderTrackingService.canStart(context)) return;
        try {
            ContextCompat.startForegroundService(context, new Intent(context, RiderTrackingService.class));
        } catch (Exception ignored) {
            // Android refused a background start: the app starts it when opened.
        }
    }
}
