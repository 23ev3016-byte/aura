package app.aura.companion;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 📩 Sirf WhatsApp ki notifications, sirf aamne-saamne wali chat (group nahi), sirf user ke connect karne ke baad. */
public class MessageListener extends NotificationListenerService {
    // Debug build mein "com.android.shell" = emulator par nakli message (adb shell cmd notification post)
    private static final Set<String> APPS = BuildConfig.DEBUG
            ? Set.of("com.whatsapp", "com.whatsapp.w4b", "com.android.shell") : Set.of("com.whatsapp", "com.whatsapp.w4b");
    private final ExecutorService net = Executors.newSingleThreadExecutor();

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("aura", Context.MODE_PRIVATE);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (!APPS.contains(sbn.getPackageName())) return;
        String key = prefs(this).getString("key", "");
        if (key.isEmpty()) return;
        Notification n = sbn.getNotification();
        if ((n.flags & (Notification.FLAG_GROUP_SUMMARY | Notification.FLAG_ONGOING_EVENT)) != 0) return; // "3 new messages", call, backup
        Bundle x = n.extras;
        if (x.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION)) return;
        String sender = String.valueOf(x.getCharSequence(Notification.EXTRA_TITLE, ""));
        String text = String.valueOf(x.getCharSequence(Notification.EXTRA_TEXT, ""));
        if (Messages.worthSending(sender, text)) net.execute(() -> send(key, Messages.body(sender, text)));
    }

    private void send(String key, String body) {
        for (int i = 0; i < 3; i++) { // net kamzor ho toh do baar aur
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(BuildConfig.AURA_URL + "/api/messages/hook").openConnection();
                c.setConnectTimeout(10000);
                c.setReadTimeout(10000);
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("X-Aura-Key", key);
                c.setRequestProperty("Content-Type", "text/plain; charset=utf-8");
                c.setRequestProperty("User-Agent", "AuraAndroid/" + BuildConfig.VERSION_NAME);
                c.getOutputStream().write(body.getBytes(StandardCharsets.UTF_8));
                int code = c.getResponseCode();
                Log.i("Aura", "message sent: " + code); // message ka text log mein kabhi nahi
                if (code == 200) {
                    byte[] b = new byte[200];
                    int n = c.getInputStream().read(b);
                    if (n > 0 && new String(b, 0, n, StandardCharsets.UTF_8).contains("\"ok\":true")) WakeService.announce(); // naya hai, dohraya nahi
                }
                if (code == 401 && key.equals(prefs(this).getString("key", ""))) prefs(this).edit().remove("key").apply(); // Aura mein disconnect kiya
                if (code < 500) return;
            } catch (Exception e) {
                Log.w("Aura", "send failed: " + e.getClass().getSimpleName());
            } finally {
                if (c != null) c.disconnect();
            }
            try {
                Thread.sleep(5000L * (i + 1));
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    @Override
    public void onDestroy() {
        net.shutdown();
        super.onDestroy();
    }
}
