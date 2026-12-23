package app.aura.companion;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * 🔋 Chuppi mein model mat chalao. Aawaz aaye toh pichle 2 sec bhi saath do (shuru ka "Hey" na chhoote).
 * Kitna shor "aawaz" hai, woh kamre ke hisaab se khud seekhta hai (pankha lagataar chale toh woh chuppi hi hai).
 */
final class SoundGate {
    private static final int KEEP = 25, HOLD = 20;
    private final ArrayDeque<short[]> quiet = new ArrayDeque<>();
    private double floor = 60;
    private int hold;

    static double level(short[] pcm) {
        double sum = 0;
        for (short s : pcm) sum += (double) s * s;
        return Math.sqrt(sum / pcm.length);
    }

    /** Model ko dene wale tukde (chuppi = khaali list). pcm ki apni copy do. */
    List<short[]> pass(short[] pcm) {
        double l = level(pcm);
        floor = l < floor ? floor * 0.8 + l * 0.2 : Math.min(floor * 1.005 + 0.05, 2500);
        if (l > Math.max(70, floor * 2)) hold = HOLD;
        if (hold > 0) {
            hold--;
            if (quiet.isEmpty()) return Collections.singletonList(pcm);
            List<short[]> all = new ArrayList<>(quiet);
            quiet.clear();
            all.add(pcm);
            return all;
        }
        quiet.add(pcm);
        if (quiet.size() > KEEP) quiet.poll();
        return Collections.emptyList();
    }
}
