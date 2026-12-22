package com.omnidrop.pi.rider;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Bloque 7C: local plugins must be registered before super.onCreate.
        registerPlugin(LocationSettingsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        silenceIfAlarm(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        silenceIfAlarm(intent);
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction())) {
            RiderTrackingService.reconcile(this, null);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        RiderTrackingService.reconcile(this, null);
    }

    /** APK v1.2: tapping the new-order alarm opens the app and stops the sound. */
    private static void silenceIfAlarm(Intent intent) {
        if (intent != null && intent.getBooleanExtra(OrderAlertController.EXTRA_SILENCE, false)) {
            OrderAlertController.silenceCurrent();
        }
    }
}
