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
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction())) {
            RiderTrackingService.reconcile(this, null);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        RiderTrackingService.reconcile(this, null);
    }

    /** Any touch on the app answers the alarm. */
    @Override
    public void onUserInteraction() {
        super.onUserInteraction();
        if (OrderAlertController.sounding()) OrderAlertController.get(this).silence(false);
    }
}
