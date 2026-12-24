package app.aura.companion;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 🔁 Phone restart / app update → "Hey Aura" on tha toh yaad dilao. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        ReminderReceiver.schedule(c);
        if (WakeService.enabled(c)) WakeService.wakeMeUp(c);
    }
}
