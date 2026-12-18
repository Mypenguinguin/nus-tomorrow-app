package io.github.mypenguinguin.nustomorrow;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Runs when a reminder is due, and after the phone restarts, the app updates or the clock changes. */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        Reminders.createChannel(context);
        Reminders.showDue(context);
    }
}
