package com.omnidrop.pi.rider;

import android.app.Activity;
import android.app.KeyguardManager;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.widget.TextView;

/**
 * v1.5.1: the alarm over the lock screen, with the screen on. Only its two buttons answer it: in a
 * pocket, a touch anywhere else changes nothing. It shows no customer data.
 */
public final class AlarmActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable watch = this::watch;
    private boolean opening;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setVolumeControlStream(AudioManager.STREAM_ALARM);
        setContentView(R.layout.activity_alarm);
        findViewById(R.id.alarm_open).setOnClickListener(view -> open());
        findViewById(R.id.alarm_silence).setOnClickListener(view -> {
            OrderAlertController.get(this).silence(true);
            finish();
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        watch();
    }

    @Override
    protected void onPause() {
        handler.removeCallbacks(watch);
        super.onPause();
    }

    /** Answered from the notice, or someone else took the order: this screen goes away by itself. */
    private void watch() {
        handler.removeCallbacks(watch);
        if (opening) return;
        if (!OrderAlertController.sounding()) {
            finish();
            return;
        }
        ((TextView) findViewById(R.id.alarm_text)).setText(OrderAlertController.get(this).text());
        handler.postDelayed(watch, 1_000);
    }

    /** The phone asks for its code first. The notice stays until the app is open. */
    private void open() {
        opening = true;
        OrderAlertController.get(this).silence(true);
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (!keyguard.isKeyguardLocked()) {
            openApp();
            return;
        }
        keyguard.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
            @Override
            public void onDismissSucceeded() {
                openApp();
            }

            @Override
            public void onDismissError() {
                openApp();
            }

            @Override
            public void onDismissCancelled() {
                finish();
            }
        });
    }

    private void openApp() {
        startActivity(OrderAlertController.openApp(this));
        finish();
    }
}
