package app.aura.companion;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.telecom.TelecomManager;
import android.util.Base64;
import android.util.Log;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * 🌙 App band / phone lock ho tab bhi "Hey Aura" (sirf user ke on karne par; upar notification hamesha dikhti hai).
 * Sunna phone ke andar (WakeDetector). Naam sunne ke baad hi baatcheet server tak (LiveCall).
 * Gaana, screen jaisi cheezein bina app ke nahi chalti → notification, dabao toh app wahi kaam kare.
 */
public class WakeService extends Service {
    private static final int ID = 1, ASK = 2, REMIND = 4;
    static final String LISTEN = "listening", EVENTS = "events";
    static volatile WakeService me;
    static volatile boolean appFront, webOn, webTalk, reload; // app saamne · page sun raha · page par baat chal rahi · nayi aawaz sikhayi
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean quit;
    private volatile LiveCall call;
    private volatile long holdUntil, announcedAt;
    private volatile JSONObject contact; // 📞 baat khatam hote hi call
    private volatile long contactAt;
    private PowerManager.WakeLock lock;

    static SharedPreferences prefs(Context c) {
        return MessageListener.prefs(c);
    }

    static boolean enabled(Context c) {
        return prefs(c).getBoolean("wake", false);
    }

    /** Sirf tab chalta hai jab app saamne ho (Android ka niyam: background se mic shuru nahi). */
    static void start(Context c) {
        if (me != null || !enabled(c) || c.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return;
        try {
            c.startForegroundService(new Intent(c, WakeService.class));
        } catch (RuntimeException e) {
            Log.w("Aura", "wake start: " + e.getClass().getSimpleName());
        }
    }

    static void off(Context c) {
        prefs(c).edit().putBoolean("wake", false).apply();
        c.stopService(new Intent(c, WakeService.class));
        c.getSystemService(NotificationManager.class).cancel(ASK);
        MainActivity.send("wakeState", false);
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        channels(this);
    }

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel quiet = new NotificationChannel(LISTEN, "Listening for Hey Aura", NotificationManager.IMPORTANCE_LOW);
        quiet.setShowBadge(false);
        nm.createNotificationChannel(quiet);
        nm.createNotificationChannel(new NotificationChannel(EVENTS, "Things Aura has ready for you", NotificationManager.IMPORTANCE_HIGH));
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        String act = i == null || i.getAction() == null ? "" : i.getAction();
        if (act.equals("off")) {
            off(this);
            return START_NOT_STICKY;
        }
        if (act.equals("dnd") || act.equals("dnd_end")) userDnd(act.equals("dnd") ? System.currentTimeMillis() + 3600_000L : 0);
        if (act.equals("hush")) {
            contact = null;
            LiveCall c = call;
            if (c != null) c.end();
            if (me != null) return START_STICKY;
        }
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(ID, status(null, false), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(ID, status(null, false));
        } catch (RuntimeException e) { // system ne khud dobara chalaya, par background se mic allowed nahi
            Log.w("Aura", "wake foreground: " + e.getClass().getSimpleName());
            wakeMeUp(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (me == null) {
            me = this;
            getSystemService(NotificationManager.class).cancel(REMIND);
            lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "aura:wake");
            lock.acquire();
            new Thread(this::listen, "aura-wake").start();
            MainActivity.send("wakeState", true);
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        quit = true;
        me = null;
        LiveCall c = call;
        if (c != null) c.end();
        if (lock != null && lock.isHeld()) lock.release();
        super.onDestroy();
    }

    /** Phone restart ke baad: Android mic khud shuru nahi karne deta, isliye ek tap maango. */
    static void wakeMeUp(Context c) {
        channels(c);
        c.getSystemService(NotificationManager.class).notify(REMIND, card(c, "Tap so I can hear \"Hey Aura\" again", "Android needs one tap to turn the microphone back on.", openApp(c, null)).build());
    }

    // ---------- 🔕 Chup ----------

    /** Notification se dabaya: turant yahan, phir page aur server ko batao. */
    private void userDnd(long until) {
        Quiet.set(this, until);
        MainActivity.send("dnd", until);
        pushDnd(this);
    }

    /** Server tak na pahunche toh "dndUnsent" rahega, app khulte hi page bhej dega. */
    static void pushDnd(Context c) {
        prefs(c).edit().putBoolean("dndUnsent", true).apply();
        new Thread(() -> {
            try {
                Net.call(c, "PUT", "/api/dnd", "{\"minutes\":" + Quiet.minutes(Quiet.until(c), System.currentTimeMillis()) + "}");
                prefs(c).edit().putBoolean("dndUnsent", false).apply();
            } catch (Exception e) {
                Log.w("Aura", "dnd: " + e.getClass().getSimpleName());
            }
        }, "aura-dnd").start();
    }

    private void askDnd() {
        if (prefs(this).getBoolean("dndUnsent", false)) {
            pushDnd(this);
            return;
        }
        long before = Quiet.until(this);
        new Thread(() -> {
            try {
                long until = new JSONObject(get("/api/daily/status")).getLong("dnd_until") * 1000;
                if (before == Quiet.until(this) && Math.abs(until - before) > 90_000) Quiet.set(this, until);
            } catch (Exception e) {
                Log.w("Aura", "dnd check: " + e.getClass().getSimpleName());
            }
        }, "aura-dnd-check").start();
    }

    /** DND badla: chalti baat rok do, notification sahi karo. */
    static void refresh() {
        WakeService w = me;
        if (w == null) return;
        if (Quiet.dnd(w)) {
            w.contact = null;
            LiveCall c = w.call;
            if (c != null) c.end();
        }
        w.show(null, false);
    }

    // ---------- 🎤 Sunna ----------

    private byte[] asset(String name) throws java.io.IOException {
        try (InputStream in = getAssets().open(name); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] b = new byte[65536];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            return out.toByteArray();
        }
    }

    private AudioRecord openMic() {
        try {
            AudioRecord r = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, 16000, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT, 32000);
            if (r.getState() == AudioRecord.STATE_INITIALIZED) {
                r.startRecording();
                return r;
            }
            r.release();
        } catch (SecurityException | IllegalStateException e) {
            Log.w("Aura", "mic: " + e.getClass().getSimpleName());
        }
        return null;
    }

    private ByteBuffer test;

    /** Sirf test build: files/mic.wav daalo, mic ki jagah wahi sunai dega (emulator mein asli mic nahi). */
    private void testSound(short[] pcm) {
        java.io.File f = new java.io.File(getFilesDir(), "mic.wav");
        if (f.exists()) {
            try {
                test = ByteBuffer.wrap(java.nio.file.Files.readAllBytes(f.toPath())).order(ByteOrder.LITTLE_ENDIAN);
                test.position(44);
            } catch (java.io.IOException ignored) {
            }
            f.delete();
        }
        java.util.Arrays.fill(pcm, (short) 0);
        for (int i = 0; i < pcm.length && test != null && test.remaining() > 1; i++) pcm[i] = test.getShort();
    }

    private void listen() {
        AudioRecord rec = null;
        AudioManager am = getSystemService(AudioManager.class);
        try (WakeDetector ear = new WakeDetector(asset("mel.onnx"), asset("embed.onnx"), asset("hey_aura.onnx"))) {
            loadPersonal(ear);
            SoundGate gate = new SoundGate();
            double level = 0;
            float base = 0, own = 0;
            long loggedAt = 0, remindersAt = System.currentTimeMillis(), dndAskedAt = remindersAt;
            boolean wasDnd = Quiet.dnd(this);
            while (!quit) {
                if (reload) {
                    reload = false;
                    voiceDue = true;
                    if (voiceNext != Long.MAX_VALUE) voiceNext = 0;
                }
                if (voiceDue && System.currentTimeMillis() >= voiceNext) fetchPersonal();
                if (voiceNew) {
                    voiceNew = false;
                    loadPersonal(ear);
                }
                if (System.currentTimeMillis() - remindersAt > 3600_000L) { // laptop par lagaye reminder bhi phone tak aayein
                    remindersAt = System.currentTimeMillis();
                    ReminderReceiver.sync(this);
                }
                boolean dnd = Quiet.dnd(this);
                if (wasDnd && !dnd) show(null, false); // waqt poora
                if (dnd && System.currentTimeMillis() - dndAskedAt > 300_000L) { // laptop par band kiya ho toh phone bhi jaage
                    dndAskedAt = System.currentTimeMillis();
                    askDnd();
                }
                wasDnd = dnd;
                LiveCall c = call;
                int mode = am.getMode();
                boolean phoneCall = mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_RINGTONE;
                boolean want = c != null || !dnd && !webTalk && !(webOn && appFront) && System.currentTimeMillis() > holdUntil && !phoneCall
                        && mode != AudioManager.MODE_IN_COMMUNICATION;
                if (c != null && phoneCall) {
                    c.end();
                    contact = null;
                    call = null;
                    continue;
                }
                if (!want) {
                    if (rec != null) {
                        rec.release();
                        rec = null;
                        ear.reset();
                    }
                    Thread.sleep(200);
                    continue;
                }
                if (rec == null) rec = openMic();
                short[] pcm = new short[WakeDetector.CHUNK];
                int n = rec == null ? -1 : rec.read(pcm, 0, pcm.length);
                if (n < pcm.length) { // mic kisi aur ke paas
                    if (rec != null) rec.release();
                    rec = null;
                    if (c != null) tick(c, null);
                    Thread.sleep(c != null ? 80 : 1500);
                    continue;
                }
                if (BuildConfig.DEBUG) testSound(pcm);
                if (c != null) {
                    if (!tick(c, pcm)) {
                        ear.reset();
                        gate = new SoundGate();
                    }
                    continue;
                }
                if (System.currentTimeMillis() - loggedAt > 3000) { // sirf number, aawaz nahi
                    Log.i("Aura", String.format(java.util.Locale.ROOT, "wake level %.0f score %.2f own %.2f", level, base, own));
                    loggedAt = System.currentTimeMillis();
                    level = 0;
                    base = own = 0;
                }
                level = Math.max(level, SoundGate.level(pcm));
                for (short[] part : gate.pass(pcm)) {
                    boolean yes = ear.heard(part);
                    base = Math.max(base, ear.base);
                    own = Math.max(own, ear.own);
                    if (!yes) continue;
                    ear.reset();
                    onWake();
                    break;
                }
            }
        } catch (InterruptedException ignored) {
        } catch (Exception | UnsatisfiedLinkError e) {
            Log.e("Aura", "wake stopped", e);
            main.post(this::stopSelf);
        } finally {
            if (rec != null) rec.release();
        }
    }

    // 🎯 User ki apni aawaz ka model (sirf number). Phone par bhi rakha hai: laptop / internet band ho tab bhi pehchaan chale.
    private volatile boolean voiceDue = true, voiceNew;
    private volatile long voiceNext;
    private int voiceFails;

    /** Phone par rakha model lagao (na ho toh sirf aam model). */
    private void loadPersonal(WakeDetector ear) {
        ear.personal(null, 0);
        String saved = prefs(this).getString("voice", "");
        if (saved.isEmpty()) return;
        try {
            JSONObject j = new JSONObject(saved);
            ByteBuffer b = ByteBuffer.wrap(Base64.decode(j.getString("w"), Base64.DEFAULT)).order(ByteOrder.LITTLE_ENDIAN);
            float[] w = new float[b.remaining() / 4];
            b.asFloatBuffer().get(w);
            ear.personal(w, (float) j.getDouble("b"));
            Log.i("Aura", "personal voice on");
        } catch (org.json.JSONException | IllegalArgumentException e) {
            Log.w("Aura", "personal: " + e.getClass().getSimpleName());
            prefs(this).edit().remove("voice").apply();
        }
    }

    /** Server se naya model, alag thread par (sunna na ruke). Na mile toh baad mein phir: 30 sec, 1 min, 2 min ... 15 min. */
    private void fetchPersonal() {
        voiceDue = false;
        voiceNext = Long.MAX_VALUE; // ek waqt par ek hi
        new Thread(() -> {
            try {
                String token = prefs(this).getString("token", "");
                String got = get("/api/wake/voice/weights");
                String fresh = new JSONObject(got).isNull("w") ? "" : got; // mitaya / off kiya → phone se bhi hatao
                if (token.equals(prefs(this).getString("token", "")) && !fresh.equals(prefs(this).getString("voice", ""))) { // beech mein log out toh nahi hua
                    prefs(this).edit().putString("voice", fresh).apply();
                    voiceNew = true;
                }
                voiceFails = 0;
                voiceNext = 0;
            } catch (Exception e) {
                Log.w("Aura", "personal: " + e.getClass().getSimpleName());
                voiceDue = true;
                voiceNext = System.currentTimeMillis() + Math.min(900_000L, 30_000L << Math.min(voiceFails++, 5));
            }
        }, "aura-voice").start();
    }

    private String get(String path) throws java.io.IOException {
        return Net.call(this, "GET", path, null);
    }

    // ---------- 🎙️ Baat ----------

    private void beep(int tone) {
        try {
            ToneGenerator t = new ToneGenerator(AudioManager.STREAM_MUSIC, 70);
            t.startTone(tone, 160);
            main.postDelayed(t::release, 500);
        } catch (RuntimeException ignored) {
        }
    }

    private void onWake() {
        Log.i("Aura", "heard Hey Aura" + (appFront ? " (app open)" : ""));
        if (appFront) { // app khuli hai → wahi jaage, uske paas orb aur player hai
            holdUntil = System.currentTimeMillis() + 5000;
            MainActivity.send("wake", true);
            return;
        }
        if (Quiet.phoneSilent(this)) { // 📵 class / meeting: na beep, na aawaz, na server tak kuch
            Log.i("Aura", "phone silent: only a notification");
            notifyUser(card(this, "Did you call me?", "Your phone is on silent, so I stayed quiet. Tap to talk.", openApp(this, null)));
            return;
        }
        beep(ToneGenerator.TONE_PROP_BEEP2);
        talk("");
    }

    private void talk(String query) {
        contact = null;
        call = new LiveCall(this, BuildConfig.AURA_URL, query, prefs(this).getString("token", ""), this::onEvent);
        show("Listening to you", true);
    }

    private boolean tick(LiveCall c, short[] pcm) {
        JSONObject who = contact;
        boolean now = who != null && !c.speaking() && System.currentTimeMillis() - contactAt > 3500; // beech mein "Stop" daba sakte ho
        if (!now && c.mic(pcm)) return true;
        c.end();
        call = null;
        who = contact; // "Stop" dabaya toh khaali; agli baatcheet tak kabhi nahi bachta
        contact = null;
        if (who != null) {
            dial(who);
        } else {
            if (!c.connected()) {
                beep(ToneGenerator.TONE_PROP_NACK);
                show("Couldn't reach Aura. Check the internet", false);
                return false;
            }
        }
        show(null, false);
        return false;
    }

    private void onEvent(JSONObject e) {
        if (BuildConfig.DEBUG) Log.d("Aura", "event " + e.optString("type"));
        switch (e.optString("type")) {
            case "call_suggest":
                contact = e.optJSONObject("contact");
                contactAt = System.currentTimeMillis();
                break;
            case "helpline":
                helpline();
                break;
            case "app_action":
                if ("dnd_on".equals(e.optString("action"))) {
                    long until = e.optLong("until") * 1000;
                    LiveCall c = call;
                    main.postDelayed(() -> Quiet.set(this, until), c != null && c.connected() ? 3500 : 0); // pehle uski chhoti line
                } else if ("turn_off".equals(e.optString("action"))) main.postDelayed(() -> off(this), 2500);
                else later(e, "Tap to finish this in Aura");
                break;
            case "play_song":
                JSONObject s = e.optJSONObject("song");
                later(e, "Tap to play " + (s == null ? "it" : s.optString("title")));
                break;
            case "reminders":
                ReminderReceiver.sync(this);
                break;
            case "music_control":
                MainActivity.send("live", e);
                break;
            case "draft":
                later(e, "Your message is ready. Tap to check and send");
                break;
            case "voice_note":
                later(e, "Tap to hear the voice note");
                break;
            case "news":
                later(e, "Tap for the news links");
                break;
            case "journey":
            case "open_home":
            case "open_party":
            case "open_screen":
                later(e, "Tap to open it in Aura");
                break;
        }
    }

    private void dial(JSONObject who) {
        Log.i("Aura", "placing a call"); // naam / number log mein nahi
        Uri tel = Uri.fromParts("tel", who.optString("phone"), null);
        if (checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED) {
            try {
                getSystemService(TelecomManager.class).placeCall(tel, new Bundle());
                return;
            } catch (RuntimeException e) {
                Log.w("Aura", "call: " + e.getClass().getSimpleName());
            }
        }
        PendingIntent p = PendingIntent.getActivity(this, 7, new Intent(Intent.ACTION_DIAL, tel), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        notifyUser(card(this, "Call " + who.optString("name"), "Tap to open the dialer", p));
    }

    /** ❤️ Mushkil waqt: ek tap mein call. */
    private void helpline() {
        Notification.Builder n = card(this, "You're not alone. Talk to someone now", "Tele-MANAS 14416 is free, day and night. In danger, call 112.", dialer("14416", 8));
        n.addAction(new Notification.Action.Builder(null, "Call 14416", dialer("14416", 8)).build());
        n.addAction(new Notification.Action.Builder(null, "Call 112", dialer("112", 9)).build());
        getSystemService(NotificationManager.class).notify(3, n.build());
    }

    private PendingIntent dialer(String number, int id) {
        return PendingIntent.getActivity(this, id, new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + number)), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // ---------- 📩 Naya WhatsApp message, app band ----------

    /** MessageListener ke background thread se, message server par save hone ke baad. */
    static void announce() {
        WakeService w = me;
        if (w != null) w.announceNow();
    }

    private void announceNow() {
        if (!prefs(this).getBoolean("readAloud", false) || Quiet.dnd(this) || appFront || webTalk || call != null || System.currentTimeMillis() - announcedAt < 60000) return;
        if (getSystemService(AudioManager.class).getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return; // phone silent
        if (getSystemService(NotificationManager.class).getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL) return; // DND
        try {
            if (new JSONObject(get("/api/daily/status")).optBoolean("quiet", true)) return; // 🔕 raat
        } catch (Exception e) {
            return;
        }
        announcedAt = System.currentTimeMillis();
        beep(ToneGenerator.TONE_PROP_ACK);
        if (call == null) talk("&greet=message&first=0");
    }

    // ---------- 🔔 Notification ----------

    private static PendingIntent openApp(Context c, JSONObject event) {
        Intent i = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (event != null) {
            prefs(c).edit().putString("event", event.toString()).apply();
            i.putExtra("event", true);
        }
        return PendingIntent.getActivity(c, event == null ? 5 : 6, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static Notification.Builder card(Context c, String title, String text, PendingIntent tap) {
        return new Notification.Builder(c, EVENTS).setSmallIcon(R.drawable.ic_wave).setContentTitle(title).setContentText(text)
                .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(tap);
    }

    private void notifyUser(Notification.Builder n) {
        getSystemService(NotificationManager.class).notify(ASK, n.build());
    }

    private void later(JSONObject e, String title) {
        notifyUser(card(this, title, "Aura has it ready.", openApp(this, e)));
    }

    private PendingIntent self(String action) {
        return PendingIntent.getService(this, action.hashCode(), new Intent(this, WakeService.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
    }

    /** text null = aam haal */
    private Notification status(String text, boolean talking) {
        long dnd = talking ? 0 : Quiet.until(this);
        if (dnd > 0) text = "Do not disturb " + Quiet.text(dnd);
        else if (text == null) text = "Say \"Hey Aura\"";
        Notification.Builder n = new Notification.Builder(this, LISTEN).setSmallIcon(R.drawable.ic_wave).setContentTitle(text)
                .setContentText(talking ? "Talking with Aura" : dnd > 0 ? "Aura is silent and not listening" : "Listening happens on this phone only").setOngoing(true).setContentIntent(openApp(this, null));
        if (talking) n.addAction(new Notification.Action.Builder(null, "Stop", self("hush")).build());
        else if (dnd > 0) n.addAction(new Notification.Action.Builder(null, "End now", self("dnd_end")).build());
        else n.addAction(new Notification.Action.Builder(null, "Quiet for 1 hour", self("dnd")).build());
        n.addAction(new Notification.Action.Builder(null, "Turn off", self("off")).build());
        if (Build.VERSION.SDK_INT >= 31) n.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return n.build();
    }

    private void show(String text, boolean talking) {
        if (!quit) getSystemService(NotificationManager.class).notify(ID, status(text, talking));
    }
}
