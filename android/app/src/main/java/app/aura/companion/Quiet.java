package app.aura.companion;

import android.content.Context;
import android.media.AudioManager;

import java.text.DateFormat;
import java.util.Date;

/** 🔕 Aura kab chup rahe: Do Not Disturb (user ne lagaya) ya phone silent / vibrate par. */
final class Quiet {
    static final long FOREVER = 9_999_999_999_000L; // backend/clock.py DND_FOREVER

    private Quiet() {
    }

    static long until(Context c) {
        long t = MessageListener.prefs(c).getLong("dndUntil", 0);
        return t > System.currentTimeMillis() ? t : 0;
    }

    static boolean dnd(Context c) {
        return until(c) > 0;
    }

    /** ms, 0 = band */
    static void set(Context c, long until) {
        MessageListener.prefs(c).edit().putLong("dndUntil", until > System.currentTimeMillis() ? until : 0).apply();
        WakeService.refresh();
    }

    static boolean followsPhone(Context c) {
        return MessageListener.prefs(c).getBoolean("followSilent", true);
    }

    static boolean phoneSilent(Context c) {
        return followsPhone(c) && c.getSystemService(AudioManager.class).getRingerMode() != AudioManager.RINGER_MODE_NORMAL;
    }

    static String text(long until) {
        return until >= FOREVER ? "until you turn it off" : "until " + DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(until));
    }

    /** Server ke liye minute: 0 band, -1 hamesha. */
    static int minutes(long until, long now) {
        return until <= now ? 0 : until >= FOREVER ? -1 : (int) Math.max(1, Math.round((until - now) / 60000.0));
    }
}
