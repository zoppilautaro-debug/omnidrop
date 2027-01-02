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
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The loud alarm of the three apps (v1.5.1).
 *
 * It follows what is waiting, not the moment it arrived: after every answer of the server it gets
 * the list, and it rings while there is something nobody answered on this phone. So an order that
 * was already there when the shift starts rings too, and so does one left ringing if Android closed
 * the app.
 *
 * A horn between 1 and 4 kHz, in a loop, on the phone's ALARM volume, which goes up to its maximum
 * while it rings. v1.5.2: it starts softer and goes up to full by itself, in OmniRider (a motorcycle
 * horn, src/rider/res/raw) after 5 seconds at 25 % and in OmniStore after 3 at 40 %; OmniDrop rings in
 * full from the first moment. It stops when the person answers (opens the notice, "Silence", swipes it
 * away or touches the app) or when nothing is left waiting. During a call it only vibrates, and rings
 * when the call ends. "Do not disturb" lets alarms through, unless the person chose total silence.
 *
 * The lock screen shows no customer data: the server only sends ids and kinds. Runs on the main thread.
 */
final class OrderAlertController {

    /** Something the server says is waiting. A loud one rings; the rest is a normal notice, once. */
    static final class Alert {
        final String id;
        final String kind;
        final boolean loud;

        Alert(String id, String kind, boolean loud) {
            this.id = id;
            this.kind = kind;
            this.loud = loud;
        }
    }

    /** Android keeps the first settings of a channel for ever: another alarm needs another channel. */
    static final String CHANNEL = "omnidrop_alarm";
    private static final String NOTICES = "omnidrop_notices";
    private static final String[] OLD_CHANNELS = {"omnidrop_orders", "omnidrop_orders_alarm"};
    static final String PREFS = "omnidrop_alerts";
    /** The switch of the app. Nothing saved: on. */
    static final String SOUND = "sound";
    /** Ids answered on this phone, while the server keeps sending them. */
    private static final String HEARD = "heard";
    /** The ALARM volume the person had, while it is raised. */
    private static final String VOLUME = "volumeBefore";
    static final String EXTRA_SILENCE = "omnidrop_silence_alarm";
    private static final String ACTION_SILENCE = "com.omnidrop.pi.rider.SILENCE_ALARM";
    private static final int ALERT_ID = 7002;
    private static final int NOTICE_ID = 7004;
    /** A test goes on for this long once it is at full volume. */
    private static final long TEST_MS = 5_000;
    private static final long[] VIBRATION = {0, 900, 150, 900, 150, 900, 400};

    private static OrderAlertController instance;
    private static volatile boolean sounding;

    private final Context context;
    private final SharedPreferences prefs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable testEnd = this::endTest;
    private final Runnable rise = this::rise;
    private final Set<String> alerting = new HashSet<>();
    private String text = "";
    private MediaPlayer player;
    private AudioFocusRequest focus;
    /** When the sound started, 0 in silence: another order meanwhile, or a horn made again, does not start softer. */
    private long since;

    static synchronized OrderAlertController get(Context context) {
        if (instance == null) instance = new OrderAlertController(context.getApplicationContext());
        return instance;
    }

    /** It rings (or a test does) and waits for an answer. */
    static boolean sounding() {
        return sounding;
    }

    private OrderAlertController(Context context) {
        this.context = context;
        prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        // Up to v1.5.0 it kept the orders it had seen in silence: none of that counts any more.
        prefs.edit().remove("seen").remove("onShift").apply();
        createChannels(context);
        restoreVolume(); // Android closed the app while it rang
    }

    /** Also called before the channel is checked. */
    static void createChannels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (String old : OLD_CHANNELS) manager.deleteNotificationChannel(old);
        NotificationChannel alarm = new NotificationChannel(
                CHANNEL, context.getString(R.string.alarm_channel), NotificationManager.IMPORTANCE_HIGH);
        alarm.setDescription(context.getString(R.string.alarm_channel_text));
        alarm.setSound(null, null); // the app plays the horn, in a loop
        alarm.enableVibration(true);
        alarm.setVibrationPattern(VIBRATION);
        alarm.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(alarm);
        manager.createNotificationChannel(new NotificationChannel(
                NOTICES, context.getString(R.string.notices_channel), NotificationManager.IMPORTANCE_HIGH));
    }

    /** After every answer of the server: everything that waits now. Empty at the end of the shift or of the store's day. */
    void update(List<Alert> alerts) {
        main.post(() -> apply(alerts));
    }

    /** The person answered: what rings stops and does not come back. `keep` leaves the notice, quiet, as a reminder. */
    void silence(boolean keep) {
        main.post(() -> {
            if (alerting.isEmpty()) {
                quiet();
                if (!keep) NotificationManagerCompat.from(context).cancel(ALERT_ID);
                return;
            }
            Set<String> heard = heard();
            heard.addAll(alerting);
            prefs.edit().putStringSet(HEARD, heard).apply();
            alerting.clear();
            quiet();
            if (keep) show(false);
            else NotificationManagerCompat.from(context).cancel(ALERT_ID);
        });
    }

    /** "Probar alarma": the same horn for a moment, or until the screen is touched. */
    void test() {
        main.post(() -> {
            if (sounding) return;
            startSound();
            main.postDelayed(testEnd, softMs(BuildConfig.ROLE) + TEST_MS);
        });
    }

    /** What the lock screen says. */
    String text() {
        return text;
    }

    /** A normal notice, without the alarm. */
    void notice(int message) {
        notify(NOTICE_ID, builder(NOTICES, context.getString(message)));
    }

    /** v1.5.2: how long it sounds softer before the full volume. */
    static long softMs(String role) {
        return "rider".equals(role) ? 5_000 : "merchant".equals(role) ? 3_000 : 0;
    }

    /** The part of the phone's maximum the horn sounds at, after ringing for this long. */
    static float volume(String role, long ringingMs) {
        if (ringingMs >= softMs(role)) return 1f;
        return "rider".equals(role) ? 0.25f : 0.40f;
    }

    /** What nobody answered yet. `heard` forgets what the server no longer sends, so it never grows without end. */
    static List<Alert> unanswered(List<Alert> alerts, Set<String> heard) {
        Set<String> ids = new HashSet<>();
        List<Alert> waiting = new ArrayList<>();
        for (Alert alert : alerts) {
            ids.add(alert.id);
            if (!heard.contains(alert.id)) waiting.add(alert);
        }
        heard.retainAll(ids);
        return waiting;
    }

    // -------------------------------------------------------------- inside

    private Set<String> heard() {
        return new HashSet<>(prefs.getStringSet(HEARD, new HashSet<>()));
    }

    private void apply(List<Alert> alerts) {
        // Turned off: nothing counts as answered, so what still waits rings when it is on again.
        if (!prefs.getBoolean(SOUND, true)) {
            alerting.clear();
            quiet();
            NotificationManagerCompat.from(context).cancel(ALERT_ID);
            return;
        }
        Set<String> heard = heard();
        List<Alert> waiting = unanswered(alerts, heard);
        // A customer who is looking at the app sees it there, and the page sounds by itself.
        boolean seen = "customer".equals(BuildConfig.ROLE) && OmniDropWebActivity.inFront;
        List<Alert> loud = new ArrayList<>();
        for (Alert alert : waiting) {
            if (alert.loud && !seen) {
                loud.add(alert);
                continue;
            }
            heard.add(alert.id);
            if (!seen) notice(message(alert.kind));
        }
        prefs.edit().putStringSet(HEARD, heard).apply();
        if (!loud.isEmpty()) {
            ring(loud);
            return;
        }
        if (!alerting.isEmpty()) {
            alerting.clear();
            quiet();
        }
        if (alerts.stream().noneMatch(alert -> alert.loud)) NotificationManagerCompat.from(context).cancel(ALERT_ID);
    }

    private void ring(List<Alert> waiting) {
        Set<String> ids = new HashSet<>();
        for (Alert alert : waiting) ids.add(alert.id);
        if (!ids.equals(alerting)) {
            // A quiet notice left by "Silence" would keep the new one from showing up.
            if (alerting.isEmpty()) NotificationManagerCompat.from(context).cancel(ALERT_ID);
            alerting.clear();
            alerting.addAll(ids);
            String kind = waiting.get(0).kind;
            text = "order".equals(kind) && waiting.size() > 1
                    ? context.getString(R.string.alarm_orders, waiting.size())
                    : context.getString(message(kind));
            show(true);
        }
        main.removeCallbacks(testEnd);
        startSound();
    }

    private static int message(String kind) {
        switch (kind) {
            case "order": return R.string.alarm_order;
            case "message": return R.string.alarm_message;
            case "cancelled": return R.string.alarm_cancelled;
            case "preparing": return R.string.notice_preparing;
            case "onTheWay": return R.string.notice_on_the_way;
            default: return R.string.alarm_other;
        }
    }

    private void show(boolean loud) {
        NotificationCompat.Builder builder = builder(CHANNEL, text)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setOnlyAlertOnce(true)
                .setSilent(!loud)
                .setDeleteIntent(answer(false));
        if (loud) {
            PendingIntent screen = PendingIntent.getActivity(context, 4,
                    new Intent(context, AlarmActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            builder.setFullScreenIntent(screen, true)
                    .addAction(0, context.getString(R.string.alarm_silence), answer(true));
        }
        notify(ALERT_ID, builder);
    }

    private NotificationCompat.Builder builder(String channel, String message) {
        // The web, where the orders are, and not the GPS screen.
        PendingIntent open = PendingIntent.getActivity(context, 2, openApp(context),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(context, channel)
                .setSmallIcon(R.drawable.ic_tracking)
                .setContentTitle(context.getString(R.string.app_name))
                .setContentText(message)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setContentIntent(open);
    }

    static Intent openApp(Context context) {
        return new Intent(context, OmniDropWebActivity.class)
                .putExtra(EXTRA_SILENCE, true)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    private PendingIntent answer(boolean keep) {
        Intent intent = new Intent(context, SilenceReceiver.class).setAction(ACTION_SILENCE).putExtra("keep", keep);
        return PendingIntent.getBroadcast(context, keep ? 1 : 3, intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void notify(int id, NotificationCompat.Builder builder) {
        try {
            NotificationManagerCompat.from(context).notify(id, builder.build());
        } catch (SecurityException ignored) {
            // notifications not allowed: the alarm still sounds
        }
    }

    /** Called again on every answer while it rings: after a call, or if the phone cut the sound, it comes back. */
    private void startSound() {
        sounding = true;
        if (player != null) return;
        AudioAttributes alarm = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        Vibrator vibrator = context.getSystemService(Vibrator.class);
        if (vibrator != null && vibrator.hasVibrator()) {
            vibrator.vibrate(VibrationEffect.createWaveform(VIBRATION, 0), alarm);
        }
        AudioManager audio = context.getSystemService(AudioManager.class);
        int mode = audio.getMode();
        if (mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION
                || mode == AudioManager.MODE_RINGTONE) return;
        raiseVolume(audio);
        // It stops the music. If Android does not grant it, the alarm sounds over it.
        if (focus == null) {
            focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(alarm).build();
            audio.requestAudioFocus(focus);
        }
        MediaPlayer horn = new MediaPlayer();
        try {
            horn.setAudioAttributes(alarm);
            horn.setDataSource(context,
                    Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.omnidrop_alarm));
            horn.setLooping(true);
            horn.setOnErrorListener((failed, what, extra) -> {
                failed.release();
                if (player == failed) player = null;
                return true;
            });
            horn.prepare();
            player = horn;
            if (since == 0) since = SystemClock.elapsedRealtime();
            rise();
            horn.start();
        } catch (Exception error) {
            horn.release();
            player = null;
        }
    }

    /** The volume that belongs to this moment. While it is the softer one, the full one comes by itself. */
    private void rise() {
        main.removeCallbacks(rise);
        if (player == null) return;
        long ringing = SystemClock.elapsedRealtime() - since;
        float volume = volume(BuildConfig.ROLE, ringing);
        player.setVolume(volume, volume);
        if (volume < 1) main.postDelayed(rise, softMs(BuildConfig.ROLE) - ringing);
    }

    /** Stops sound and vibration, and gives the phone its volume back. The notice is not touched. */
    private void quiet() {
        main.removeCallbacks(testEnd);
        main.removeCallbacks(rise);
        if (!sounding) return;
        sounding = false;
        since = 0;
        if (player != null) player.release();
        player = null;
        Vibrator vibrator = context.getSystemService(Vibrator.class);
        if (vibrator != null) vibrator.cancel();
        if (focus != null) context.getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
        focus = null;
        restoreVolume();
    }

    private void endTest() {
        if (alerting.isEmpty()) quiet(); // an order that came in meanwhile keeps ringing
    }

    private void raiseVolume(AudioManager audio) {
        int now = audio.getStreamVolume(AudioManager.STREAM_ALARM);
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_ALARM);
        if (now >= max) return;
        if (!prefs.contains(VOLUME)) prefs.edit().putInt(VOLUME, now).apply();
        try {
            audio.setStreamVolume(AudioManager.STREAM_ALARM, max, 0);
        } catch (SecurityException ignored) {
            // total silence chosen by the person: Android does not let it change
        }
    }

    private void restoreVolume() {
        int before = prefs.getInt(VOLUME, -1);
        if (before < 0) return;
        prefs.edit().remove(VOLUME).apply();
        AudioManager audio = context.getSystemService(AudioManager.class);
        // Moved by hand while it rang: it stays where the person left it.
        if (audio.getStreamVolume(AudioManager.STREAM_ALARM) != audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)) return;
        try {
            audio.setStreamVolume(AudioManager.STREAM_ALARM, before, 0);
        } catch (SecurityException ignored) {
            // as above
        }
    }

    /** "Silence" and swipe away. */
    public static final class SilenceReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            get(context).silence(intent.getBooleanExtra("keep", false));
        }
    }
}
