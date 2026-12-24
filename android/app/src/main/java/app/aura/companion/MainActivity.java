package app.aura.companion;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.PictureInPictureParams;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Rational;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Aura ki web app, phone ki taaqat ke saath: call, WhatsApp notification, share.
 * Page → app: aura:// link (sirf Aura ka apna main page; YouTube iframe jaisa koi aur nahi). App → page: "aura-android" event.
 */
public class MainActivity extends Activity {
    private static final Uri HOME = Uri.parse(BuildConfig.AURA_URL);
    private static final int ASK_MEDIA = 1, ASK_CALL = 2, PICK_FILE = 3, ASK_WAKE = 4;
    private static java.lang.ref.WeakReference<MainActivity> now = new java.lang.ref.WeakReference<>(null);
    private WebView web;
    private PermissionRequest media;
    private ValueCallback<Uri[]> files;
    private Uri dial;
    private View big;
    private WebChromeClient.CustomViewCallback bigDone;
    private String shared;
    private String event; // notification se laaya kaam, page taiyaar hote hi
    private boolean pageReady, waitingForAccess, loaded, playing, stopped;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        now = new java.lang.ref.WeakReference<>(this);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        web.setOnApplyWindowInsetsListener((v, in) -> { // status bar / keyboard ke neeche na chhupe
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                ((View) v.getParent()).setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            return v.onApplyWindowInsets(in);
        });
        setContentView(web);
        keepMusicQuality();
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // Aura khud bol sake
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " AuraAndroid/" + BuildConfig.VERSION_NAME + (BuildConfig.LITE ? " AuraLite" : ""));
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        // ngrok ka "Visit Site" page har file ki jagah aata hai (JS bhi) → page khaali. Header sirf pehle page par lagta hai,
        // isliye wahi cookie rakho jo "Visit Site" dabane se banti hai. Apna server ho toh iska koi asar nahi.
        android.webkit.CookieManager.getInstance().setCookie(BuildConfig.AURA_URL, "abuse_interstitial=" + HOME.getHost() + "; Path=/; Secure; Max-Age=31536000");
        takeShared(getIntent());
        if (state != null) web.restoreState(state);
        if (web.getUrl() == null) load(shared != null ? "/#messages" : "/");
    }

    private void load(String path) {
        web.loadUrl(BuildConfig.AURA_URL + path, Map.of("ngrok-skip-browser-warning", "1"));
    }

    private static boolean ours(Uri u) {
        return u != null && HOME.getScheme().equals(u.getScheme()) && HOME.getAuthority().equals(u.getAuthority());
    }

    private boolean listening() {
        String on = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        return on != null && on.contains(new ComponentName(this, MessageListener.class).flattenToString());
    }

    private void tell(String type, Object value) {
        try {
            String detail = new JSONObject().put("type", type).put("value", value).toString();
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('aura-android',{detail:" + detail + "}))", null);
        } catch (org.json.JSONException ignored) {
        }
    }

    /** WakeService se page tak (app khuli na ho toh kuch nahi). */
    static void send(String type, Object value) {
        MainActivity a = now.get();
        if (a != null) a.runOnUiThread(() -> { if (a.loaded) a.tell(type, value); });
    }

    /** ⏰ Reminder laga hai par notification band: ek baar poochho. */
    static void askNotify() {
        MainActivity a = now.get();
        if (a == null || android.os.Build.VERSION.SDK_INT < 33) return;
        a.runOnUiThread(() -> {
            if (!a.stopped && a.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                a.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 5);
        });
    }

    // ---------- 🌙 "Hey Aura" app band ho tab bhi ----------

    private void askWake() {
        new AlertDialog.Builder(this)
                .setTitle("Listen for \"Hey Aura\" all the time?")
                .setMessage("The microphone stays on even when Aura is closed or the phone is locked, and Android shows its green dot. "
                        + "Until you say \"Hey Aura\", the sound is checked only on this phone and thrown away. After that, your talk goes to "
                        + "Aura's server and Google Gemini, like a normal chat.\n\nAnyone near the phone can wake her, even when it is locked. It uses some extra battery. Turn it off any time from the notification.")
                .setPositiveButton("Turn on", (d, w) -> {
                    List<String> need = new ArrayList<>();
                    need.add(Manifest.permission.RECORD_AUDIO);
                    if (android.os.Build.VERSION.SDK_INT >= 33) need.add(Manifest.permission.POST_NOTIFICATIONS);
                    need.removeIf(p -> checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED);
                    if (need.isEmpty()) wakeOn();
                    else requestPermissions(need.toArray(new String[0]), ASK_WAKE);
                })
                .setNegativeButton("Not now", (d, w) -> tell("wakeState", false))
                .setOnCancelListener(d -> tell("wakeState", false)).show();
    }

    private void wakeOn() {
        boolean ok = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        WakeService.prefs(this).edit().putBoolean("wake", ok).apply();
        if (ok) WakeService.start(this);
        else tell("error", "The microphone is blocked. Allow it for Aura in phone settings.");
        tell("wakeState", ok);
    }

    private void tellEvent() {
        if (event == null || !pageReady) return;
        try {
            tell("live", new JSONObject(event));
        } catch (org.json.JSONException ignored) {
        }
        event = null;
    }

    private void tellStatus() {
        tell("messages", !MessageListener.prefs(this).getString("key", "").isEmpty() && listening());
    }

    private void command(Uri u) {
        switch (String.valueOf(u.getHost())) {
            case "connect":
                String key = u.getQueryParameter("key");
                if (key == null || !key.matches("[A-Za-z0-9_-]{20,64}")) return;
                MessageListener.prefs(this).edit().putString("key", key).apply();
                if (listening()) tellStatus();
                else explainAccess();
                break;
            case "disconnect":
                MessageListener.prefs(this).edit().remove("key").apply();
                tellStatus();
                break;
            case "playing":
            case "paused":
                playing = "playing".equals(u.getHost());
                if (android.os.Build.VERSION.SDK_INT >= 31) setPictureInPictureParams(pip().setAutoEnterEnabled(playing).build());
                break;
            case "sync": // app khuli: login chaabi (WakeService ke liye) aur haal
                String t = u.getQueryParameter("token");
                WakeService.prefs(this).edit().putString("token", t == null ? "" : t).apply();
                pageReady = true;
                tell("wakeState", WakeService.enabled(this));
                tell("readAloud", WakeService.prefs(this).getBoolean("readAloud", false));
                tell("followSilent", Quiet.followsPhone(this));
                tell("phoneSilent", Quiet.phoneSilent(this));
                if (WakeService.prefs(this).getBoolean("dndUnsent", false)) { // net nahi tha tab badla: page server ko batayega
                    WakeService.prefs(this).edit().putBoolean("dndUnsent", false).apply();
                    tell("dnd", Quiet.until(this));
                }
                tellEvent();
                break;
            case "dnd":
                try {
                    Quiet.set(this, Long.parseLong(String.valueOf(u.getQueryParameter("until"))));
                } catch (NumberFormatException ignored) {
                }
                break;
            case "silent_on":
            case "silent_off":
                WakeService.prefs(this).edit().putBoolean("followSilent", "silent_on".equals(u.getHost())).apply();
                tell("followSilent", Quiet.followsPhone(this));
                tell("phoneSilent", Quiet.phoneSilent(this));
                break;
            case "reminders":
                ReminderReceiver.sync(this);
                break;
            case "wake_on":
                askWake();
                break;
            case "wake_off":
                WakeService.off(this);
                break;
            case "read_on":
            case "read_off":
                boolean read = "read_on".equals(u.getHost());
                WakeService.prefs(this).edit().putBoolean("readAloud", read).apply();
                tell("readAloud", read);
                break;
            case "live_on": // page khud sun raha
            case "live_talk": // page par baat chal rahi (app peeche jaaye tab bhi poori ho)
            case "live_off":
                WakeService.webOn = !"live_off".equals(u.getHost());
                WakeService.webTalk = "live_talk".equals(u.getHost());
                break;
            case "wake_reload":
                WakeService.reload = true;
                break;
            case "signout": // log out → is phone par kuch na bache
                WakeService.off(this);
                ReminderReceiver.cancelAll(this);
                Quiet.set(this, 0);
                WakeService.prefs(this).edit().remove("dndUnsent").remove("token").remove("key").remove("readAloud").remove("event").remove("voice").apply();
                break;
            case "ready": // page khula: haal batao, aur share kiya hua text do
                tellStatus();
                if (shared != null) tell("shared", shared);
                shared = null;
                break;
        }
    }

    /** 🔊 Mic khulte hi WebView phone ko "call mode" mein daal deta hai: gaane patle aur fate hue bajte hain. Wapas normal karo. */
    private void keepMusicQuality() {
        if (android.os.Build.VERSION.SDK_INT < 31) return;
        AudioManager am = getSystemService(AudioManager.class);
        am.addOnModeChangedListener(getMainExecutor(), mode -> {
            if (mode != AudioManager.MODE_IN_COMMUNICATION) return;
            am.setMode(AudioManager.MODE_NORMAL); // sirf hamari apni maang hat-ti hai; doosri app ki call par asar nahi
            am.clearCommunicationDevice();
        });
    }

    // ---------- 📺 Home dabaya aur gaana chal raha hai → chhoti tairti video ----------

    private PictureInPictureParams.Builder pip() {
        return new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9));
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (playing && android.os.Build.VERSION.SDK_INT < 31) enterPictureInPictureMode(pip().build()); // 31+ par apne aap
    }

    @Override
    public void onPictureInPictureModeChanged(boolean on, android.content.res.Configuration c) {
        super.onPictureInPictureModeChanged(on, c);
        tell("pip", on);
        if (!on && stopped) tell("pipclosed", true); // ✕ dabaya
    }

    @Override
    protected void onStop() {
        super.onStop();
        stopped = true;
        WakeService.appFront = false;
        if (WakeService.me != null) tell("background", true); // page apna mic chhode, ab WakeService sunega
        if (isInPictureInPictureMode()) tell("pipclosed", true); // screen lock
    }

    @Override
    protected void onStart() {
        super.onStart();
        stopped = false;
        WakeService.appFront = true;
        WakeService.start(this);
        tell("background", false);
        if (pageReady) tell("phoneSilent", Quiet.phoneSilent(this));
    }

    private void explainAccess() {
        new AlertDialog.Builder(this)
                .setTitle("Let Aura read WhatsApp messages?")
                .setMessage("Android calls this notification access. It lets an app see all your notifications, but Aura only uses "
                        + "WhatsApp ones from single chats. Messages with OTPs or passwords never leave this phone. The rest go to your "
                        + "Aura account and are deleted after 7 days.\n\nOn the next screen, turn on Aura. If it is greyed out: open Settings, "
                        + "Apps, Aura, tap the three dots and choose Allow restricted settings, then come back.")
                .setPositiveButton("Continue", (d, w) -> {
                    waitingForAccess = true;
                    open(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
                })
                .setNegativeButton("Not now", (d, w) -> {
                    MessageListener.prefs(this).edit().remove("key").apply();
                    tellStatus();
                })
                .setCancelable(false).show();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (waitingForAccess) {
            waitingForAccess = false;
            tellStatus();
        }
    }

    private void takeShared(Intent i) {
        if (i != null && i.getBooleanExtra("event", false)) { // kaam prefs se lo, intent se nahi: doosri app nakli kaam na bhej sake
            event = WakeService.prefs(this).getString("event", null);
            WakeService.prefs(this).edit().remove("event").apply();
            i.removeExtra("event");
        }
        if (i != null && Intent.ACTION_SEND.equals(i.getAction())) {
            String t = i.getStringExtra(Intent.EXTRA_TEXT);
            shared = t == null ? null : t.substring(0, Math.min(1500, t.length()));
        }
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        takeShared(i);
        tellEvent();
        if (loaded) showShared();
    }

    /** Page reload nahi (gaana na ruke): Messages kholo, woh "ready" bolega, tab text milega. */
    private void showShared() {
        if (shared == null) return;
        web.evaluateJavascript("location.hash='messages'", null);
        tell("check", true);
    }

    private void open(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            tell("error", "No app on this phone can open that.");
        }
    }

    private void call() {
        Uri u = dial;
        dial = null;
        if (u == null) return;
        boolean ok = checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED;
        open(new Intent(ok ? Intent.ACTION_CALL : Intent.ACTION_DIAL, u)); // mana kiya → dialer, number bhara hua
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code == ASK_CALL) call();
        if (code == ASK_WAKE) wakeOn();
        if (code == ASK_MEDIA && media != null) {
            grantMedia(media);
            media = null;
        }
    }

    private void grantMedia(PermissionRequest r) {
        List<String> ok = new ArrayList<>();
        for (String want : r.getResources()) {
            String p = permissionFor(want);
            if (p != null && checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED) ok.add(want);
        }
        if (ok.isEmpty()) r.deny();
        else r.grant(ok.toArray(new String[0]));
    }

    private static String permissionFor(String want) {
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(want)) return Manifest.permission.RECORD_AUDIO;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(want)) return Manifest.permission.CAMERA;
        return null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == PICK_FILE && files != null) {
            files.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            files = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (big != null) leaveFullscreen();
        else if (web.canGoBack()) web.goBack();
        else moveTaskToBack(true); // gaana chalta rahe
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        WakeService.webOn = WakeService.webTalk = WakeService.appFront = false;
        web.destroy();
        super.onDestroy();
    }

    private class Client extends WebViewClient {
        @Override
        public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
            loaded = pageReady = false;
            WakeService.webOn = WakeService.webTalk = false;
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            loaded = ours(Uri.parse(url));
            if (loaded) showShared();
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!r.isForMainFrame()) return !"https".equals(u.getScheme()); // iframe se call / app kholna nahi
            if (ours(u)) return false;
            boolean fromAura = v.getUrl() != null && ours(Uri.parse(v.getUrl()));
            if ("aura".equals(u.getScheme())) {
                if (fromAura) command(u);
            } else if ("tel".equals(u.getScheme())) {
                if (!fromAura) return true;
                dial = u;
                if (checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED) call();
                else requestPermissions(new String[]{Manifest.permission.CALL_PHONE}, ASK_CALL);
            } else if ("https".equals(u.getScheme()) || "whatsapp".equals(u.getScheme())) {
                open(new Intent(Intent.ACTION_VIEW, u)); // wa.me → WhatsApp, khabar → browser
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) sorry(v);
        }

        @Override
        public void onReceivedHttpError(WebView v, WebResourceRequest r, android.webkit.WebResourceResponse e) {
            if (r.isForMainFrame()) sorry(v); // laptop / server band → ngrok apna 404 page deta hai
        }

        private void sorry(WebView v) {
            v.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='background:#0b0710;color:#f6f1fb;"
                    + "font:17px sans-serif;padding:20vh 28px;text-align:center'><h2>Can't reach Aura</h2><p>Check your internet and try again.</p>"
                    + "<p><a style='color:#ff4d8d' href='" + BuildConfig.AURA_URL + "'>Try again</a></p><p>Need someone now? Tele-MANAS "
                    + "<b>14416</b> or emergency <b>112</b>.</p>", "text/html", "utf-8", null);
        }
    }

    private void leaveFullscreen() {
        if (big == null) return;
        ((ViewGroup) getWindow().getDecorView()).removeView(big);
        big = null;
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        bars(true);
        bigDone.onCustomViewHidden();
    }

    private void bars(boolean show) {
        if (android.os.Build.VERSION.SDK_INT < 30) {
            getWindow().getDecorView().setSystemUiVisibility(show ? 0 : View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
            return;
        }
        WindowInsetsController c = getWindow().getInsetsController();
        if (c == null) return;
        c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (show) c.show(WindowInsets.Type.systemBars());
        else c.hide(WindowInsets.Type.systemBars());
    }

    private class Chrome extends WebChromeClient {
        /** 📺 Video poori screen, phone aada. Back dabao → wapas. */
        @Override
        public void onShowCustomView(View v, CustomViewCallback done) {
            if (big != null) {
                done.onCustomViewHidden();
                return;
            }
            big = v;
            bigDone = done;
            v.setBackgroundColor(android.graphics.Color.BLACK);
            ((ViewGroup) getWindow().getDecorView()).addView(v, new ViewGroup.LayoutParams(-1, -1));
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            bars(false);
        }

        @Override
        public void onHideCustomView() {
            leaveFullscreen();
        }

        @Override
        public void onPermissionRequest(PermissionRequest r) {
            runOnUiThread(() -> {
                if (!ours(r.getOrigin())) {
                    r.deny();
                    return;
                }
                List<String> need = new ArrayList<>();
                for (String want : r.getResources()) {
                    String p = permissionFor(want);
                    if (p != null && checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) need.add(p);
                }
                if (need.isEmpty()) {
                    grantMedia(r);
                    return;
                }
                if (media != null) media.deny();
                media = r;
                requestPermissions(need.toArray(new String[0]), ASK_MEDIA);
            });
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (files != null) files.onReceiveValue(null);
            files = cb;
            try {
                startActivityForResult(p.createIntent(), PICK_FILE);
            } catch (ActivityNotFoundException e) {
                files = null;
                return false;
            }
            return true;
        }
    }
}
