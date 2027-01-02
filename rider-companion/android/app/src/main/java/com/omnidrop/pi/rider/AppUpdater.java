package com.omnidrop.pi.rider;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/**
 * v1.5.4: the app brings and installs its own new version. The page says which file of our releases it is, and offers it
 * only once it is on the phone and checked: "Update" has nothing left but to install it.
 *
 * Android only replaces an app with the same package, signed with the same key, and keeps its data. It closes the app
 * meanwhile, and an app cannot open itself again: the new version says with a notice that it is ready (installed).
 */
final class AppUpdater {
    private static final Pattern RELEASE = Pattern.compile("https://github\\.com/zoppilautaro-debug/omnidrop/releases/download"
            + "/v\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}/[a-z-]{1,40}\\.apk");
    private static final int TIMEOUT_MS = 20_000;
    /** When the person was sent to give the permission. Back within this time, the update goes on by itself. */
    private static final String ASKED = "updateAsked";
    private static final long ASKED_MS = 10 * 60_000;

    /** The open page. True: the new version waits for the button. Null: Android is installing it. False: it could not be. */
    static volatile Consumer<Boolean> onChange;
    private static volatile boolean installing;
    /** The person is in the phone's own installer. */
    private static volatile boolean away;
    /** The phone did not take the update from the app: from then on it goes to the phone's own installer. */
    private static volatile boolean byHand;

    private AppUpdater() {}

    /** Only an installer of ours, from our releases. */
    static boolean ours(String url) {
        return url != null && RELEASE.matcher(url).matches();
    }

    /** omnidrop-update://prepare */
    static void prepare(Context context, String url, String sha256) {
        Context app = context.getApplicationContext();
        new Thread(() -> {
            boolean ready = ours(url) && bring(app, url, sha256);
            tell(ready && installing ? null : ready);
        }, "omnidrop-update").start();
    }

    /** omnidrop-update://install, after a tap. */
    static void install(Activity activity) {
        if (!file(activity).exists()) {
            tell(false); // the phone made room and took it away
            return;
        }
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            // Only the first time. Written down: from Android 11 the phone closes the app when the permission is given.
            if (AlertSettings.launch(activity, new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName())))) {
                prefs(activity).edit().putLong(ASKED, System.currentTimeMillis()).commit();
                Toast.makeText(activity, R.string.update_allow, Toast.LENGTH_LONG).show();
            } else tell(false);
            return;
        }
        if (byHand) {
            openInstaller(activity);
            return;
        }
        installing = true;
        Context app = activity.getApplicationContext();
        new Thread(() -> {
            try {
                commit(app);
            } catch (Exception error) {
                openInstaller(app);
            }
        }, "omnidrop-update").start();
    }

    /** The app is in front again, or open again. With the permission it goes on by itself; otherwise the button waits. */
    static void resumed(Activity activity) {
        boolean asked = System.currentTimeMillis() - prefs(activity).getLong(ASKED, 0) < ASKED_MS;
        if (!asked && !away) return;
        prefs(activity).edit().remove(ASKED).apply();
        away = false;
        if (asked && activity.getPackageManager().canRequestPackageInstalls()) install(activity);
        else tell(true);
    }

    /** Right after an update: this is the new version. */
    static void installed(Context context) {
        if (file(context).delete()) OrderAlertController.get(context).notice(R.string.update_ready);
    }

    // -------------------------------------------------------------- inside

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(OrderAlertController.PREFS, Context.MODE_PRIVATE);
    }

    private static void tell(Boolean ready) {
        Consumer<Boolean> page = onChange;
        if (page != null) page.accept(ready);
    }

    private static File file(Context context) {
        return new File(context.getCacheDir(), "update.apk");
    }

    /** One at a time: the page asks again each time it opens, and then the file is already here. */
    private static synchronized boolean bring(Context context, String url, String sha256) {
        File file = file(context);
        try {
            if (!file.exists() || !sha256(file).equals(sha256)) download(url, file);
            PackageInfo found = context.getPackageManager().getPackageArchiveInfo(file.getPath(), 0);
            return sha256(file).equals(sha256) && found != null && context.getPackageName().equals(found.packageName)
                    && found.versionCode > BuildConfig.VERSION_CODE;
        } catch (Exception error) {
            return false; // no signal, or no room: it is asked for again the next time
        }
    }

    /** It follows GitHub to where it keeps the file, always over HTTPS. Nothing of the session goes with it. */
    private static void download(String url, File file) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        try (InputStream in = connection.getInputStream()) {
            Files.copy(in, file.toPath(), StandardCopyOption.REPLACE_EXISTING);
        } finally {
            connection.disconnect();
        }
    }

    static String sha256(File file) throws IOException, GeneralSecurityException {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(file.toPath()));
        return String.format(Locale.ROOT, "%064x", new BigInteger(1, digest));
    }

    /** Android 12 and later: without asking anything, once the permission is given. The ones before ask each time. */
    private static void commit(Context context) throws IOException {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName()); // no other app can be installed from here
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            flags |= PendingIntent.FLAG_MUTABLE; // Android writes its answer in it
        }
        File file = file(context);
        try (PackageInstaller.Session session = installer.openSession(installer.createSession(params))) {
            try (OutputStream out = session.openWrite("omnidrop", 0, file.length())) {
                Files.copy(file.toPath(), out);
                session.fsync(out);
            }
            session.commit(PendingIntent.getBroadcast(context, 6, new Intent(context, InstallReceiver.class), flags)
                    .getIntentSender());
        }
    }

    /** The screens of the phone, with the file that is already here. */
    private static void openInstaller(Context context) {
        installing = false;
        byHand = true;
        away = AlertSettings.launch(context, new Intent(Intent.ACTION_VIEW)
                .setDataAndType(FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file(context)),
                        "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        if (!away) tell(false);
    }

    /** What Android answers to commit(). After a success this app is already closed. */
    public static class InstallReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            switch (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                case PackageInstaller.STATUS_PENDING_USER_ACTION:
                    Intent question = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                    if (question == null || !AlertSettings.launch(context, question)) openInstaller(context);
                    break;
                case PackageInstaller.STATUS_SUCCESS:
                    break;
                case PackageInstaller.STATUS_FAILURE_ABORTED:
                    // The person said no, or the phone did: the button waits, and the next time it is by hand.
                    installing = false;
                    byHand = true;
                    tell(true);
                    break;
                default:
                    openInstaller(context);
            }
        }
    }
}
