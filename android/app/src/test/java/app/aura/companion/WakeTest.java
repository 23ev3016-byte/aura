package app.aura.companion;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.util.Random;

/** Phone wala detector server wale (Python) jaisa hi score de. WAKE_WAVS = folder jisme wav + expect.txt. */
public class WakeTest {
    private static byte[] asset(String n) throws Exception {
        return Files.readAllBytes(new File("src/main/assets/" + n).toPath());
    }

    static short[] wav(File f) throws Exception {
        ByteBuffer b = ByteBuffer.wrap(Files.readAllBytes(f.toPath())).order(ByteOrder.LITTLE_ENDIAN);
        b.position(44);
        short[] s = new short[b.remaining() / 2];
        b.asShortBuffer().get(s);
        return s;
    }

    @Test
    public void sameScoresAsServer() throws Exception {
        String dir = System.getenv("WAKE_WAVS");
        org.junit.Assume.assumeTrue(dir != null);
        try (WakeDetector d = new WakeDetector(asset("mel.onnx"), asset("embed.onnx"), asset("hey_aura.onnx"))) {
            long ns = 0;
            int steps = 0;
            for (String line : Files.readAllLines(new File(dir, "expect.txt").toPath())) {
                String[] p = line.split(" ");
                short[] all = wav(new File(dir, p[0] + ".wav"));
                d.reset();
                SoundGate gate = new SoundGate();
                float max = 0, gated = 0;
                int ran = 0;
                for (int i = 0; i + 1280 <= all.length; i += 1280, steps++) {
                    long t = System.nanoTime();
                    max = Math.max(max, d.score(java.util.Arrays.copyOfRange(all, i, i + 1280)));
                    ns += System.nanoTime() - t;
                }
                d.reset();
                for (int i = 0; i + 1280 <= all.length; i += 1280)
                    for (short[] c : gate.pass(java.util.Arrays.copyOfRange(all, i, i + 1280))) {
                        gated = Math.max(gated, d.score(c));
                        ran++;
                    }
                System.out.printf("%s python %s java %.3f gate %.3f (%d/%d chunks)%n", p[0], p[1].substring(0, Math.min(5, p[1].length())), max, gated, ran, all.length / 1280);
                assertEquals(p[0], Double.parseDouble(p[1]), max, 0.08);
                assertEquals(p[0], max >= 0.5, gated >= 0.5);
            }
            System.out.printf("%.2f ms per 80 ms%n", ns / 1e6 / steps);
        }
    }

    @Test
    public void gateSleepsInSilenceAndKeepsTheStart() {
        SoundGate g = new SoundGate();
        Random r = new Random(1);
        int ran = 0;
        for (int i = 0; i < 200; i++) ran += g.pass(noise(r, 90)).size(); // pankhe jaisa lagataar shor
        assertTrue("" + ran, ran < 90);
        ran = 0;
        for (int i = 0; i < 100; i++) ran += g.pass(noise(r, 90)).size();
        assertEquals(0, ran);
        assertEquals(26, g.pass(noise(r, 900)).size()); // aawaz + pichle 2 sec
    }

    private static short[] noise(Random r, double level) {
        short[] s = new short[1280];
        for (int i = 0; i < s.length; i++) s[i] = (short) (r.nextGaussian() * level);
        return s;
    }

    @Test
    public void otpStaysOnPhone() {
        assertFalse(Messages.worthSending("Bank", "Your OTP is 1234"));
        assertTrue(Messages.worthSending("Puneet", "kal milte hain"));
    }
}
