package app.aura.companion;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** ⏰ Reminders ke alarm phone par hi: app band ho, internet na ho, tab bhi waqt par yaad dilaye. */
public class ReminderReceiver extends BroadcastReceiver {
    private static final ExecutorService BG = Executors.newSingleThreadExecutor();
    private static final String SAVED = "alarms";

    /** Server se taaza list lao aur alarm lagao. */
    static void sync(Context ctx) {
        Context c = ctx.getApplicationContext();
        BG.execute(() -> syncNow(c));
    }

    private static void syncNow(Context c) {
        try {
            String token = MessageListener.prefs(c).getString("token", "");
            JSONArray fresh = new JSONObject(Net.call(c, "GET", "/api/reminders/alarms", null)).getJSONArray("alarms");
            if (!token.equals(MessageListener.prefs(c).getString("token", ""))) return; // beech mein log out
            cancelAll(c);
            MessageListener.prefs(c).edit().putString(SAVED, fresh.toString()).apply();
            schedule(c);
            if (fresh.length() > 0) MainActivity.askNotify();
        } catch (Exception e) {
            Log.w("Aura", "reminders: " + e.getClass().getSimpleName()); // purane alarm lage rahenge
        }
    }

    private static JSONArray saved(Context c) {
        try {
            return new JSONArray(MessageListener.prefs(c).getString(SAVED, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** Phone restart ke baad Android sab alarm bhool jaata hai, isliye list yahan rakhi hai. */
    static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        boolean exact = android.os.Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
        JSONArray list = saved(c);
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            long at = a.optLong("at") * 1000;
            if (at < System.currentTimeMillis() - 12 * 3600_000L) continue;
            PendingIntent p = intent(c, a);
            if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
        }
        Log.i("Aura", "alarms set: " + list.length() + (exact ? "" : " (not exact)"));
    }

    static void cancelAll(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        JSONArray list = saved(c);
        for (int i = 0; i < list.length(); i++) am.cancel(intent(c, list.optJSONObject(i)));
        MessageListener.prefs(c).edit().remove(SAVED).apply();
    }

    private static PendingIntent intent(Context c, JSONObject a) {
        // data alag → har alarm alag (extras se Android farak nahi karta)
        Intent i = new Intent(c, ReminderReceiver.class).setData(Uri.parse("aura-reminder:" + a.optInt("id") + "/" + a.optLong("at")))
                .putExtra("id", a.optInt("id")).putExtra("at", a.optLong("at")).putExtra("text", a.optString("text"));
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onReceive(Context c, Intent i) {
        int id = i.getIntExtra("id", 0);
        long at = i.getLongExtra("at", 0);
        Log.i("Aura", "reminder time" + (WakeService.appFront ? " (app open)" : ""));
        if (WakeService.appFront) return; // app saamne: page card dikhata aur bolta hai
        WakeService.channels(c);
        PendingIntent open = PendingIntent.getActivity(c, 11, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        c.getSystemService(NotificationManager.class).notify("reminder" + id, 10,
                new Notification.Builder(c, Quiet.dnd(c) ? WakeService.LISTEN : WakeService.EVENTS).setSmallIcon(R.drawable.ic_wave)
                        .setContentTitle(i.getStringExtra("text")).setContentText("Reminder from Aura").setCategory(Notification.CATEGORY_REMINDER)
                        .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(open).build());
        PendingResult wait = goAsync();
        Context app = c.getApplicationContext();
        BG.execute(() -> {
            try {
                Net.call(app, "POST", "/api/reminders/" + id + "/done", "{\"at\":" + at + "}");
                syncNow(app); // roz wale ki agli baari
            } catch (Exception e) {
                Log.w("Aura", "reminder done: " + e.getClass().getSimpleName());
            } finally {
                wait.finish();
            }
        });
    }
}
