package app.aura.companion;

import java.nio.FloatBuffer;
import java.util.Arrays;
import java.util.Collections;
import java.util.Random;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;

/**
 * 🗣️ "Hey Aura" phone ke andar hi pehchaano (openWakeWord ke teen chhote model). Aawaz kahin nahi jaati.
 * Har 80 ms: aawaz → mel (8 frame) → embedding (96 number) → pichle 16 embedding → score 0..1. Server ke backend/wake.py jaisa.
 */
final class WakeDetector implements AutoCloseable {
    static final int CHUNK = 1280;
    private static final int MEL = 32, WINDOW = 76, EMB = 96, FRAMES = 16;
    static final float THRESHOLD = 0.5f, PERSONAL = 0.6f;

    private final OrtEnvironment env = OrtEnvironment.getEnvironment();
    private final OrtSession mel, embed, wake;
    private final float[] audio = new float[CHUNK + 480]; // pichle 30 ms bhi chahiye
    private final float[] spec = new float[WINDOW * MEL];
    private final float[] feats = new float[FRAMES * EMB];
    private final float[] restFeats;
    private float[] weights; // 🎯 user ki apni aawaz (backend/wake_voice.py)
    private float bias;
    private int run;
    float base, own; // aakhri score (jaanch ke liye)

    WakeDetector(byte[] melModel, byte[] embedModel, byte[] wakeModel) throws OrtException {
        OrtSession.SessionOptions o = new OrtSession.SessionOptions();
        o.setIntraOpNumThreads(1); // battery: ek hi core
        o.setInterOpNumThreads(1);
        o.addConfigEntry("session.intra_op.allow_spinning", "0");
        mel = env.createSession(melModel, o);
        embed = env.createSession(embedModel, o);
        wake = env.createSession(wakeModel, o);
        Arrays.fill(spec, 1f);
        Random r = new Random(0);
        short[] noise = new short[CHUNK];
        for (int k = 0; k < 30; k++) { // khaali shuruaat ki jagah halka shor, jaise library karti hai
            for (int i = 0; i < CHUNK; i++) noise[i] = (short) (r.nextInt(2000) - 1000);
            features(noise);
        }
        restFeats = feats.clone();
    }

    void personal(float[] w, float b) {
        bias = b;
        weights = w != null && w.length == FRAMES * EMB ? w : null;
    }

    void reset() {
        Arrays.fill(audio, 0f);
        Arrays.fill(spec, 1f);
        System.arraycopy(restFeats, 0, feats, 0, feats.length);
        run = 0;
    }

    private float[] run(OrtSession s, float[] in, long... shape) throws OrtException {
        try (OnnxTensor t = OnnxTensor.createTensor(env, FloatBuffer.wrap(in), shape);
             OrtSession.Result r = s.run(Collections.singletonMap(s.getInputNames().iterator().next(), t))) {
            FloatBuffer b = ((OnnxTensor) r.get(0)).getFloatBuffer();
            float[] out = new float[b.remaining()];
            b.get(out);
            return out;
        }
    }

    private void features(short[] pcm) throws OrtException {
        System.arraycopy(audio, CHUNK, audio, 0, 480);
        for (int i = 0; i < CHUNK; i++) audio[480 + i] = pcm[i];
        float[] m = run(mel, audio, 1, audio.length);
        System.arraycopy(spec, m.length, spec, 0, spec.length - m.length);
        for (int i = 0; i < m.length; i++) spec[spec.length - m.length + i] = m[i] / 10f + 2f;
        float[] e = run(embed, spec, 1, WINDOW, MEL, 1);
        System.arraycopy(feats, EMB, feats, 0, feats.length - EMB);
        System.arraycopy(e, 0, feats, feats.length - EMB, EMB);
    }

    /** Asli model ka score. */
    float score(short[] pcm) throws OrtException {
        features(pcm);
        return run(wake, feats, 1, FRAMES, EMB)[0];
    }

    /** true = "Hey Aura" suna. */
    boolean heard(short[] pcm) throws OrtException {
        base = score(pcm);
        own = 0;
        if (weights != null) {
            double z = bias;
            for (int i = 0; i < feats.length; i++) z += weights[i] * feats[i];
            own = (float) (1 / (1 + Math.exp(-z)));
            run = own >= PERSONAL ? run + 1 : 0;
        }
        return base >= THRESHOLD || run >= 2;
    }

    @Override
    public void close() throws OrtException {
        mel.close();
        embed.close();
        wake.close();
    }
}
