package com.omnidrop.pi.rider;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;

/** Keep Pi Browser visible while the server confirms whether tracking is required. */
public final class ShiftDispatchActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setWindowAnimations(0);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        Uri link = getIntent().getData();
        if (!Intent.ACTION_VIEW.equals(getIntent().getAction()) || link == null
                || !"omnidrop-rider".equals(link.getScheme()) || !"shift".equals(link.getHost())
                || !("/start".equals(link.getPath()) || "/stop".equals(link.getPath()))) {
            finish();
            return;
        }
        // Stay visible for Android foreground-service eligibility, without loading Capacitor.
        RiderTrackingService.reconcile(this, () -> runOnUiThread(this::finish));
    }
}
