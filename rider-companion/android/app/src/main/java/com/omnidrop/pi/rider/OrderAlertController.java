package com.omnidrop.pi.rider;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.HashSet;
import java.util.Set;

/**
 * Bloque 4 (APK v1.2): the strong "pocket" alarm for new orders.
 *
 * States: IDLE (nothing ringing), ALERTING (clip in a loop + vibration, at
 * most 30 s), SILENCED (the notification stays, quiet).
 *
 * APK v1.2.2: the clip starts at 20 % and rises to full volume in 7 s (a
 * step every 250 ms), then stays at full volume. This is the player's own
 * level, inside the phone's ALARM volume.
 *
 * R11 rule, as the web horn: only orders that appear AFTER the shift started
 * ring. The orders already waiting when the shift starts (or on the first
 * poll after installing) go in one silent notification "Hay N pedidos
 * esperando". The order ids already handled are kept in SharedPreferences,
 * so a restart of the service never rings again for them.
 *
 * The sound stops at once on: tapping the notification (opens the app),
 * "Silenciar", swiping it away, the alerted orders leaving the available
 * list, the end of the shift, or after 30 s. Lock screen text has no
 * customer data (the poll only gives ids). No full-screen intent.
 *
 * Runs on the service's thread (the handler passed in).
 */
final class OrderAlertController {

    enum State { IDLE, ALERTING, SILENCED }

    static final String CHANNEL = "omnidrop_orders_alarm";
    private static final String OLD_CHANNEL = "omnidrop_orders";
    private static final String PREFS = "omnidrop_alerts";
    private static final String SEEN_KEY = "seen";
    private static final String ON_SHIFT_KEY = "onShift";
    private static final int ALERT_ID = 7002;
    private static final int WAITING_ID = 7003;
    private static final long MAX_RING_MS = 30_000;
    /** APK v1.2.2: "Probar alarma (12 s)": the 7 s ramp plus 5 s at full volume. */
    private static final long TEST_RING_MS = 12_000;
    /** APK v1.2.2: the sound starts soft and reaches full volume in 7 s, then stays there. */
    private static final float RAMP_START_VOLUME = 0.20f;
    private static final long RAMP_MS = 7_000;
    private static final long RAMP_STEP_MS = 250;
    static final String ACTION_SILENCE = "com.omnidrop.pi.rider.SILENCE_ALARM";
    static final String EXTRA_SILENCE = "omnidrop_silence_alarm";
    private static final long[] VIBRATION = {0, 800, 300, 800, 300, 800};

    /** The controller of the running service, for the "Silenciar" button and the app. */
    private static volatile OrderAlertController current;

    private final Context context;
    private final Handler handler;
    private State state = State.IDLE;
    private final Set<String> alerting = new HashSet<>();
    private MediaPlayer player;
    private AudioFocusRequest focus;
    private final Runnable timeout = this::quiet;
    private final Runnable testEnd = this::endTest;
    private final Runnable ramp = this::rampStep;
    private long rampStartedAt = 0; // elapsedRealtime

    OrderAlertController(Context context, Handler handler) {
        this.context = context.getApplicationContext();
        this.handler = handler;
        createChannel(this.context);
        current = this;
    }

    /** Also called by the setup assistant, so the channel exists before it is checked. */
    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        // The old v1.1 channel ("Pedidos nuevos", one short sound) is replaced by this one.
        manager.deleteNotificationChannel(OLD_CHANNEL);
        NotificationChannel channel =
                new NotificationChannel(CHANNEL, "Alarma de pedidos nuevos", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Suena fuerte con un pedido nuevo mientras estás en turno");
        // The clip is played by the app (it loops for up to 30 s); the channel only vibrates.
        channel.setSound(null, null);
        channel.enableVibration(true);
        channel.setVibrationPattern(VIBRATION);
        channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    /** Silences the ringing alarm, if any (from the app or the "Silenciar" button). */
    static void silenceCurrent() {
        OrderAlertController controller = current;
        if (controller != null) controller.handler.post(controller::quiet);
    }

    /**
     * APK v1.2.1: "Probar alarma (5 s)" in the app: the same sound, stream
     * (the phone's ALARM volume) and vibration. False when the service is not
     * running (phone not linked or permissions missing).
     */
    static boolean test() {
        OrderAlertController controller = current;
        if (controller == null) return false;
        controller.handler.post(controller::testRing);
        return true;
    }

    State state() {
        return state;
    }

    /** Called after every poll with the available order ids. */
    void onPoll(Set<String> ids, boolean onShift) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        boolean wasOnShift = prefs.getBoolean(ON_SHIFT_KEY, false);
        Set<String> seen = new HashSet<>(prefs.getStringSet(SEEN_KEY, new HashSet<>()));
        if (!onShift) {
            // APK v1.2.1: IDLE means nothing real rings; a "Probar alarma" test keeps its 5 s.
            if (state != State.IDLE) stop();
            NotificationManagerCompat.from(context).cancel(WAITING_ID);
        } else if (!wasOnShift) {
            // R11: the shift just started; what is already waiting never rings.
            if (!ids.isEmpty()) notifyWaiting(ids.size());
        } else {
            // Alerted orders gone (taken by someone, cancelled): stop the sound.
            if (state == State.ALERTING) {
                alerting.retainAll(ids);
                if (alerting.isEmpty()) stop();
            }
            Set<String> fresh = new HashSet<>(ids);
            fresh.removeAll(seen);
            if (!fresh.isEmpty()) ring(fresh);
        }
        // Only the ids still available are kept: the list never grows without end.
        prefs.edit().putStringSet(SEEN_KEY, new HashSet<>(ids)).putBoolean(ON_SHIFT_KEY, onShift).apply();
    }

    /** End of shift or service: no sound, no alarm notification. */
    void stop() {
        quiet();
        alerting.clear();
        state = State.IDLE;
        NotificationManagerCompat.from(context).cancel(ALERT_ID);
    }

    void release() {
        stop();
        if (current == this) current = null;
    }

    // -------------------------------------------------------------- inside

    private void ring(Set<String> fresh) {
        alerting.addAll(fresh);
        int count = alerting.size();
        PendingIntent silence = PendingIntent.getBroadcast(
                context, 1, new Intent(context, SilenceReceiver.class).setAction(ACTION_SILENCE),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_tracking)
                .setContentTitle(count == 1 ? "🛵 ¡Pedido nuevo disponible!" : "🛵 ¡" + count + " pedidos nuevos!")
                .setContentText("Abrí OmniDrop en Pi Browser para tomarlo.")
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setVibrate(VIBRATION)
                .setAutoCancel(true)
                .setContentIntent(openApp())
                .setDeleteIntent(silence)
                .addAction(0, "Silenciar", silence);
        try {
            NotificationManagerCompat.from(context).notify(ALERT_ID, builder.build());
        } catch (SecurityException ignored) {
            // notifications not allowed: the sound still plays
        }
        state = State.ALERTING;
        // APK v1.2.2: another new order while it rings keeps the sound (and its volume) going.
        if (player == null) startSound();
        handler.removeCallbacks(timeout);
        handler.postDelayed(timeout, MAX_RING_MS);
    }

    private void notifyWaiting(int count) {
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_tracking)
                .setContentTitle(count == 1 ? "Hay 1 pedido esperando" : "Hay " + count + " pedidos esperando")
                .setContentText("Abrí OmniDrop en Pi Browser para verlos.")
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setSilent(true)
                .setAutoCancel(true)
                .setContentIntent(openApp());
        try {
            NotificationManagerCompat.from(context).notify(WAITING_ID, builder.build());
        } catch (SecurityException ignored) {
            // notifications not allowed
        }
    }

    private PendingIntent openApp() {
        Intent intent = new Intent(context, MainActivity.class)
                .putExtra(EXTRA_SILENCE, true)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 2, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Stops sound and vibration; the notification stays (SILENCED). */
    private void quiet() {
        handler.removeCallbacks(timeout);
        handler.removeCallbacks(ramp);
        if (player != null) {
            try {
                player.stop();
            } catch (Exception ignored) {
                // already stopped
            }
            player.release();
            player = null;
        }
        Vibrator vibrator = context.getSystemService(Vibrator.class);
        if (vibrator != null) vibrator.cancel();
        AudioManager audio = context.getSystemService(AudioManager.class);
        if (audio != null && focus != null) audio.abandonAudioFocusRequest(focus);
        focus = null;
        if (state == State.ALERTING) state = State.SILENCED;
    }

    private void startSound() {
        quiet();
        state = State.ALERTING;
        AudioAttributes attributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        Vibrator vibrator = context.getSystemService(Vibrator.class);
        if (vibrator != null && vibrator.hasVibrator()) {
            vibrator.vibrate(VibrationEffect.createWaveform(VIBRATION, 0));
        }
        AudioManager audio = context.getSystemService(AudioManager.class);
        if (audio == null) return;
        // Android 15+: a foreground service (this one) may ask for audio focus.
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attributes)
                .build();
        if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            // A phone call or similar: vibration only.
            focus = null;
            return;
        }
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(attributes);
            player.setDataSource(context,
                    Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.omnidrop_alarm));
            player.setLooping(true);
            player.prepare();
            player.setVolume(RAMP_START_VOLUME, RAMP_START_VOLUME);
            player.start();
            rampStartedAt = SystemClock.elapsedRealtime();
            handler.postDelayed(ramp, RAMP_STEP_MS);
        } catch (Exception error) {
            if (player != null) player.release();
            player = null;
        }
    }

    /** A test is not an order: the state stays as it was, so a poll never stops or counts it. */
    private void testRing() {
        if (state == State.ALERTING) return; // a real new order is ringing
        State before = state;
        startSound();
        state = before;
        handler.removeCallbacks(testEnd);
        handler.postDelayed(testEnd, TEST_RING_MS);
    }

    private void endTest() {
        if (state != State.ALERTING) quiet(); // a real order that started meanwhile keeps ringing
    }

    /** APK v1.2.2: 0.20 -> 1.0 over the first 7 s, a step every 250 ms; full volume after. */
    private void rampStep() {
        if (player == null) return;
        float done = Math.min(1f, (SystemClock.elapsedRealtime() - rampStartedAt) / (float) RAMP_MS);
        float volume = RAMP_START_VOLUME + (1f - RAMP_START_VOLUME) * done;
        try {
            player.setVolume(volume, volume);
        } catch (Exception ignored) {
            return; // the player was released meanwhile
        }
        if (done < 1f) handler.postDelayed(ramp, RAMP_STEP_MS);
    }

    /** "Silenciar" button and swipe away. */
    public static final class SilenceReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            silenceCurrent();
        }
    }
}
