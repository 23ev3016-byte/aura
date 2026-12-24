package app.aura.companion;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * 🎙️ Screen ke bina Aura se ek baatcheet: mic → server (Gemini Live) → speaker. Web wale Live ka chhota roop.
 * Aura bolte waqt mic ki jagah chuppi jaati hai, warna phone ke speaker se apni hi aawaz sun ke ruk jaati.
 */
final class LiveCall extends WebSocketListener {
    interface Events {
        void onEvent(JSONObject e);
    }

    private static final OkHttpClient HTTP = new OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.SECONDS).pingInterval(20, TimeUnit.SECONDS).build();
    private static final int RATE = 24000;
    private static final long IDLE_MS = 12000, READY_MS = 20000, TAIL_MS = 350, MAX_MS = 10 * 60000, UNANSWERED_MS = 40000;
    private static final byte[] SILENCE = new byte[WakeDetector.CHUNK * 2];

    private final Events events;
    private final AudioManager am;
    private final AudioFocusRequest focus;
    private final AudioTrack track;
    private final WebSocket ws;
    private final LinkedBlockingQueue<byte[]> play = new LinkedBlockingQueue<>();
    private final long started = System.currentTimeMillis();
    private volatile long lastAt = started, spokeAt, readyAt;
    private volatile long written;
    private volatile boolean ready, failed, done, muted;

    LiveCall(Context c, String base, String query, String token, Events events) {
        this.events = events;
        am = c.getSystemService(AudioManager.class);
        AudioAttributes a = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(a).build();
        am.requestAudioFocus(focus); // doosri app ka gaana tab tak ruke
        track = new AudioTrack.Builder().setAudioAttributes(a)
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setBufferSizeInBytes(RATE).setTransferMode(AudioTrack.MODE_STREAM).build(); // 0.5 sec
        track.play();
        new Thread(this::speaker, "aura-speaker").start();
        Request.Builder r = new Request.Builder().url(base.replaceFirst("^http", "ws") + "/ws/live?bg=1" + query)
                .header("User-Agent", "AuraAndroid/" + BuildConfig.VERSION_NAME);
        if (!token.isEmpty()) r.header("Authorization", "Bearer " + token);
        ws = HTTP.newWebSocket(r.build(), this);
    }

    private void speaker() {
        while (!done) {
            try {
                byte[] b = play.poll(200, TimeUnit.MILLISECONDS);
                if (b == null || muted) continue;
                int n = track.write(b, 0, b.length);
                if (n > 0) written += n / 2;
            } catch (InterruptedException | IllegalStateException e) {
                return;
            }
        }
    }

    boolean speaking() {
        boolean now = !play.isEmpty() || written > (track.getPlaybackHeadPosition() & 0xffffffffL);
        if (now) spokeAt = lastAt = System.currentTimeMillis();
        return now || System.currentTimeMillis() - spokeAt < TAIL_MS;
    }

    /** Har 80 ms. false = baat khatam. */
    boolean mic(short[] pcm) {
        if (done) return false;
        long now = System.currentTimeMillis();
        boolean talking = speaking();
        if (failed && !talking) return end();
        if (!ready && now - started > READY_MS) {
            failed = true;
            return end();
        }
        if (ready && !talking && now - lastAt > IDLE_MS || now - started > MAX_MS) return end();
        // Aas-paas ke log (class, TV) bolte rahein aur Aura ko jawab dene layak kuch na mile → band. 24 Dec: class mein 2:42 min khuli rahi thi
        if (ready && !talking && now - Math.max(spokeAt, readyAt) > UNANSWERED_MS) return end();
        byte[] b = SILENCE;
        if (!talking && pcm != null) {
            b = new byte[pcm.length * 2];
            for (int i = 0; i < pcm.length; i++) {
                b[2 * i] = (byte) pcm[i];
                b[2 * i + 1] = (byte) (pcm[i] >> 8);
            }
        }
        ws.send(ByteString.of(b));
        return true;
    }

    boolean end() {
        if (done) return false;
        done = true;
        ws.close(1000, null);
        try {
            track.pause();
            track.flush();
            track.release();
        } catch (IllegalStateException ignored) {
        }
        am.abandonAudioFocusRequest(focus);
        return false;
    }

    boolean connected() {
        return ready;
    }

    @Override
    public void onMessage(WebSocket w, ByteString b) {
        play.add(b.toByteArray());
    }

    @Override
    public void onMessage(WebSocket w, String s) {
        try {
            JSONObject e = new JSONObject(s);
            lastAt = System.currentTimeMillis();
            switch (e.optString("type")) {
                case "ready":
                    readyAt = System.currentTimeMillis();
                    ready = true;
                    break;
                case "interrupted":
                    play.clear();
                    break;
                case "error":
                    failed = true;
                    break;
                case "voice_mute":
                    muted = e.optBoolean("on");
                    if (muted) play.clear();
                    break;
            }
            events.onEvent(e);
        } catch (JSONException ignored) {
        }
    }

    @Override
    public void onClosing(WebSocket w, int code, String why) {
        failed = true;
    }

    @Override
    public void onFailure(WebSocket w, Throwable t, Response r) {
        if (!done) Log.w("Aura", "live: " + t.getClass().getSimpleName() + (r != null ? " " + r.code() : ""));
        failed = true;
    }
}
