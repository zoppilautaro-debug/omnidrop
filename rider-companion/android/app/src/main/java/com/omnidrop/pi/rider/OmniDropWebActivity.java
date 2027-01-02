package com.omnidrop.pi.rider;

import android.Manifest;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.SystemBarStyle;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import org.json.JSONException;

/**
 * v1.3.0: the whole OmniDrop web app (Customer, Merchant, Rider, Admin) in a
 * WebView of its own.
 *
 * It is isolated: no Capacitor plugin and no JavaScript interface is added, so
 * the page cannot reach the GPS credential or any native code. The page only
 * learns it runs here from the user agent, and asks for the few native actions
 * by opening a link (see openOutside). Every navigation must stay on the exact
 * HTTPS origin of the pilot (PilotOrigin); the rest is refused or handed to
 * another app after a tap.
 *
 * v1.4.0: three apps (customer, merchant, rider) share this screen, each one with
 * its ROLE in the user agent. Only rider has the GPS screen, service and links.
 *
 * v1.5.0: linking in one tap. The page opens Pi Browser with its code, and the yes
 * comes back to this phone as <scheme>://linked?k=<key>; only the page can use it.
 *
 * v1.5.1: once the person is in its role, the page says what it wants to hear and asks for the
 * settings that are missing (omnidrop-alerts://); this screen tells it the real state of the phone.
 *
 * v1.5.2: in OmniRider and OmniStore the page never sounds by itself: it says what waits, and when no
 * service is asking the server the phone rings from here with the same alarm.
 *
 * v1.5.3: the user agent also has the versionCode, so the page can offer a newer version, and the page knows at once
 * when the phone starts or stops listening by itself.
 *
 * v1.5.4: the page also names the file of a newer version, and this app brings it and installs it (AppUpdater).
 *
 * Leaving this screen never touches RiderTrackingService: a shift goes on.
 */
public class OmniDropWebActivity extends AppCompatActivity {
    private static final String PI_BROWSER = "pi.browser";
    /** The page closes its own top screen (contexts/omnidrop-navigation-context.tsx) and says if it did. */
    private static final String BACK_SCRIPT =
            "(function(){try{return !!(window.omnidropBack&&window.omnidropBack())}catch(e){return false}})()";
    /** The open page takes the key (components/app-wrapper.tsx) and says if it could. */
    private static final String LINKED_SCRIPT =
            "(function(k){try{return !!(window.omnidropLinked&&window.omnidropLinked(k))}catch(e){return false}})('%s')";
    /** The state of the phone for the alerts (AlertSettings): plain values, never a credential. */
    private static final String ALERTS_SCRIPT =
            "(function(s){try{window.omnidropAlerts&&window.omnidropAlerts(s)}catch(e){}})(%s)";
    /** A newer version waits on the phone, is being installed, or could not be (AppUpdater.onChange). */
    private static final String UPDATE_SCRIPT =
            "(function(r){try{window.omnidropUpdate&&window.omnidropUpdate(r)}catch(e){}})(%s)";
    /** The person is looking at the app. */
    static volatile boolean inFront;
    /** A page that comes back to the front and draws nothing in this time starts again. */
    private static final long ALIVE_MS = 6_000;

    private static final boolean RIDER = "rider".equals(BuildConfig.ROLE);
    private static final boolean MERCHANT = "merchant".equals(BuildConfig.ROLE);

    private WebView web;
    private View loading;
    private View offline;
    private boolean failed;
    /** What rings came from the page. */
    private boolean handed;
    private final Runnable restart = this::recreate;
    private final Runnable listeningChanged = () -> web.post(this::tellAlerts);
    private final Consumer<Boolean> updateChanged =
            ready -> web.post(() -> web.evaluateJavascript(String.format(UPDATE_SCRIPT, ready), null));
    private ValueCallback<Uri[]> fileRequest;
    private GeolocationPermissions.Callback locationRequest;
    private String locationOrigin;

    private final ActivityResultLauncher<Intent> filePicker = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), result -> {
                if (fileRequest == null) return;
                fileRequest.onReceiveValue(
                        WebChromeClient.FileChooserParams.parseResult(result.getResultCode(), result.getData()));
                fileRequest = null;
            });

    private final ActivityResultLauncher<String[]> locationPermission = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(), granted ->
                    answerLocation(granted.containsValue(true)));

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this, SystemBarStyle.dark(0), SystemBarStyle.dark(0));
        setContentView(R.layout.activity_omnidrop_web);
        web = findViewById(R.id.web);
        loading = findViewById(R.id.loading);
        offline = findViewById(R.id.offline);
        // The page is drawn between the system bars and above the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root), (view, insets) -> {
            Insets space = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(space.left, space.top, space.right, space.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        findViewById(R.id.retry).setOnClickListener(view -> load());
        View gps = findViewById(R.id.open_gps);
        if (RIDER) gps.setOnClickListener(view -> openGps());
        else gps.setVisibility(View.GONE);
        // A store's counter: the screen stays on while the app is open, so new orders are seen and heard.
        if (MERCHANT) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " OmniDropAndroid/" + BuildConfig.VERSION_NAME
                + " OmniDropRole/" + BuildConfig.ROLE + " OmniDropCode/" + BuildConfig.VERSION_CODE);
        if (MERCHANT) settings.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        AlertListenService.onChange = listeningChanged;
        AppUpdater.onChange = updateChanged;

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                goBack();
            }
        });
        answerAlarm(getIntent());
        String key = PilotOrigin.linkKey(getIntent().getDataString());
        load(key == null ? PilotOrigin.HOME : PilotOrigin.LINKED + key);
    }

    /** Back from Pi Browser with the app still open. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        answerAlarm(intent);
        String key = PilotOrigin.linkKey(intent.getDataString());
        if (key == null) return;
        web.evaluateJavascript(String.format(LINKED_SCRIPT, key), taken -> {
            if (!"true".equals(taken)) load(PilotOrigin.LINKED + key);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        web.resumeTimers();
        if (!failed && loading.getVisibility() != View.VISIBLE) checkAlive();
        inFront = true;
        // Like MainActivity: opening the app recovers a shift the server still has active. Without the GPS linked, only the alerts.
        if (RIDER) RiderTrackingService.reconcile(this, () -> AlertListenService.check(this, null));
        else AlertListenService.check(this, null);
        // Back from a setting of the phone: the page learns at once what changed.
        tellAlerts();
        AppUpdater.resumed(this);
    }

    /** Any touch on the app answers the alarm. */
    @Override
    public void onUserInteraction() {
        super.onUserInteraction();
        if (OrderAlertController.sounding()) OrderAlertController.get(this).silence(false);
    }

    @Override
    protected void onPause() {
        inFront = false;
        web.removeCallbacks(restart);
        web.onPause();
        // The session given in Pi Browser (HttpOnly cookie) survives if Android closes the app.
        CookieManager.getInstance().flush();
        AlertListenService.check(this, null);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (AlertListenService.onChange == listeningChanged) AlertListenService.onChange = null;
        if (AppUpdater.onChange == updateChanged) AppUpdater.onChange = null;
        // Without the page nobody would say that what rings from here was answered somewhere else.
        ring("");
        ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    /** Android may bring a page back frozen: without a new frame in time, it opens again (the session is kept). */
    private void checkAlive() {
        web.removeCallbacks(restart);
        web.postDelayed(restart, ALIVE_MS);
        web.postVisualStateCallback(0, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long requestId) {
                web.removeCallbacks(restart);
            }
        });
    }

    private void load() {
        String current = web.getUrl();
        load(PilotOrigin.matches(current) ? current : PilotOrigin.HOME);
    }

    private void load(String page) {
        web.removeCallbacks(restart);
        failed = false;
        offline.setVisibility(View.GONE);
        loading.setVisibility(View.VISIBLE);
        web.loadUrl(page);
    }

    private void showOffline() {
        failed = true;
        loading.setVisibility(View.GONE);
        offline.setVisibility(View.VISIBLE);
    }

    /** One step per press: the page's top screen, else its previous page, else the app goes to the background. */
    private void goBack() {
        if (failed) {
            moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript(BACK_SCRIPT, handled -> {
            if ("true".equals(handled)) return;
            if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
        });
    }

    private void openGps() {
        startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    /** Opened from the notice of the alarm: once, also if Android builds this screen again. */
    private void answerAlarm(Intent intent) {
        if (!intent.getBooleanExtra(OrderAlertController.EXTRA_SILENCE, false)) return;
        intent.removeExtra(OrderAlertController.EXTRA_SILENCE);
        OrderAlertController.get(this).silence(false);
    }

    /** omnidrop-alerts://set?sound=1&listen=1&store=x | ring?ids=a,b | fix?item=x | confirm | test (lib/omnidrop/native-alerts.ts). */
    private void onAlerts(Uri link) {
        switch (String.valueOf(link.getHost())) {
            case "set":
                // Just signed in: the session is on the phone also if it is turned off right now.
                CookieManager.getInstance().flush();
                boolean sound = !"0".equals(link.getQueryParameter("sound"));
                getSharedPreferences(OrderAlertController.PREFS, MODE_PRIVATE).edit()
                        .putBoolean(OrderAlertController.SOUND, sound).apply();
                String store = link.getQueryParameter("store");
                AlertListenService.set(this, sound && "1".equals(link.getQueryParameter("listen")), store == null ? "" : store);
                break;
            case "ring":
                ring(link.getQueryParameter("ids"));
                return;
            case "fix":
                AlertSettings.fix(this, String.valueOf(link.getQueryParameter("item")));
                break;
            case "confirm":
                AlertSettings.confirm(this);
                break;
            case "test":
                OrderAlertController.get(this).test();
                break;
            default:
                return;
        }
        tellAlerts();
    }

    /** Everything that waits on the page. A service that asks the server knows it better: then this changes nothing. */
    private void ring(String ids) {
        if (AlertListenService.running()) return;
        List<OrderAlertController.Alert> waiting = new ArrayList<>();
        for (String id : ids == null ? new String[0] : ids.split(",")) {
            if (!id.isEmpty()) waiting.add(new OrderAlertController.Alert(id, "order", true));
        }
        if (!waiting.isEmpty() || handed) OrderAlertController.get(this).update(waiting);
        handed = !waiting.isEmpty();
    }

    private void tellAlerts() {
        try {
            web.evaluateJavascript(String.format(ALERTS_SCRIPT, AlertSettings.state(this)), null);
        } catch (JSONException impossible) {
            // plain values only
        }
    }

    /** Everything that is not a page of the pilot. Unknown schemes (intent:, file:, http:...) are refused. */
    private void openOutside(Uri link, boolean tapped) {
        String url = link.toString();
        String scheme = link.getScheme() == null ? "" : link.getScheme();
        switch (scheme) {
            case "omnidrop-rider":
                if (url.equals("omnidrop-rider://background")) moveTaskToBack(true);
                else if (!RIDER) break;
                else if (url.equals("omnidrop-rider://start") && tapped) openGps();
                // Same as ShiftDispatchActivity: the link authorizes nothing, the server is asked.
                else if (url.equals("omnidrop-rider://shift/start") || url.equals("omnidrop-rider://shift/stop"))
                    RiderTrackingService.reconcile(this, null);
                break;
            case "omnidrop-alerts":
                onAlerts(link);
                break;
            case "omnidrop-update":
                if ("prepare".equals(link.getHost()))
                    AppUpdater.prepare(this, link.getQueryParameter("url"), link.getQueryParameter("sha256"));
                else if (tapped && "install".equals(link.getHost())) AppUpdater.install(this);
                break;
            case "pi":
                if (tapped && PilotOrigin.matchesPiLink(url)) openPiBrowser(link);
                break;
            case "https":
                if (tapped) launch(new Intent(Intent.ACTION_VIEW, link).addCategory(Intent.CATEGORY_BROWSABLE));
                break;
            case "tel":
                if (tapped) launch(new Intent(Intent.ACTION_DIAL, link));
                break;
            case "mailto":
                if (tapped) launch(new Intent(Intent.ACTION_SENDTO, link));
                break;
            default:
                break;
        }
    }

    /** Only when nothing opens the pi:// link the address is copied: what the person had copied is not touched. */
    private void openPiBrowser(Uri link) {
        if (launch(new Intent(Intent.ACTION_VIEW, link))) return;
        ClipboardManager clipboard = getSystemService(ClipboardManager.class);
        clipboard.setPrimaryClip(ClipData.newPlainText("OmniDrop", link.buildUpon().scheme("https").build().toString()));
        Intent browser = getPackageManager().getLaunchIntentForPackage(PI_BROWSER);
        boolean opened = browser != null && launch(browser);
        Toast.makeText(this, opened ? R.string.pi_address_copied : R.string.pi_browser_missing, Toast.LENGTH_LONG).show();
    }

    private boolean launch(Intent intent) {
        try {
            startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    private void answerLocation(boolean allowed) {
        if (locationRequest == null) return;
        locationRequest.invoke(locationOrigin, allowed, false);
        locationRequest = null;
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (PilotOrigin.matches(request.getUrl().toString())) return false;
            openOutside(request.getUrl(), request.hasGesture());
            return true;
        }

        @Override
        public void onPageCommitVisible(WebView view, String url) {
            loading.setVisibility(View.GONE);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            loading.setVisibility(View.GONE);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showOffline();
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && response.getStatusCode() >= 500) showOffline();
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            // Pictures and map tiles may fail on their own; the page itself may not.
            if (PilotOrigin.matches(error.getUrl())) showOffline();
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Android closed the page to free memory: start it again instead of crashing the app and its shift.
            recreate();
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!PilotOrigin.matches(origin)) {
                callback.invoke(origin, false, false);
                return;
            }
            answerLocation(false);
            locationRequest = callback;
            locationOrigin = origin;
            if (RiderTrackingService.hasFineLocation(OmniDropWebActivity.this)) answerLocation(true);
            else locationPermission.launch(new String[] {
                Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileRequest != null) fileRequest.onReceiveValue(null);
            fileRequest = callback;
            try {
                filePicker.launch(params.createIntent());
            } catch (Exception error) {
                fileRequest = null;
                return false;
            }
            return true;
        }
    }
}
