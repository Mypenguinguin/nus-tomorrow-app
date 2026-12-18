package io.github.mypenguinguin.nustomorrow;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Reminders that arrive while the app is closed. The website works out what to remind you of and
 * when (js/core/reminders.js) and hands over the list. This class keeps one alarm set for the next
 * one, shows each reminder once, and plans the next alarm.
 */
final class Reminders {
    static final String CHANNEL = "reminders";
    static final String EXTRA_URL = "url";
    static final String ACTION_FIRE = BuildConfig.APPLICATION_ID + ".REMINDER";

    private static final String PREFS = "reminders";
    /** A reminder due within this much of now is shown with the current alarm. */
    private static final long GRACE = 60_000;

    private Reminders() {}

    static void createChannel(Context context) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, context.getString(R.string.channel_name), NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription(context.getString(R.string.channel_description));
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    static boolean allowed(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return context.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    static void markAsked(Context context) {
        prefs(context).edit().putBoolean("asked", true).apply();
    }

    static String status(Activity activity) {
        if (allowed(activity)) return "granted";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && (!prefs(activity).getBoolean("asked", false) || activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            return "prompt";
        }
        return "denied";
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Replaces the plan. Reminders already shown stay shown, so nothing arrives twice. */
    static synchronized void replace(Context context, JSONArray list) throws Exception {
        long now = System.currentTimeMillis();
        JSONArray kept = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject item = list.getJSONObject(i);
            if (item.getLong("until") > now) kept.put(item);
        }
        JSONObject shown = new JSONObject(prefs(context).getString("shown", "{}"));
        JSONObject stillShown = new JSONObject();
        for (int i = 0; i < kept.length(); i++) {
            String id = kept.getJSONObject(i).getString("id");
            if (shown.has(id)) stillShown.put(id, shown.get(id));
        }
        prefs(context).edit().putString("list", kept.toString()).putString("shown", stillShown.toString()).apply();
        showDue(context);
    }

    /** Shows what is due now, then sets the alarm for the next one. Called by the alarm, at start-up and after a restart. */
    static synchronized void showDue(Context context) {
        long now = System.currentTimeMillis();
        try {
            JSONArray list = new JSONArray(prefs(context).getString("list", "[]"));
            JSONObject shown = new JSONObject(prefs(context).getString("shown", "{}"));
            long next = Long.MAX_VALUE;
            int posted = 0;
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.getJSONObject(i);
                String id = item.getString("id");
                long at = item.getLong("at");
                if (shown.has(id) || item.getLong("until") <= now) continue;
                if (at <= now + GRACE) {
                    shown.put(id, now);
                    // After a long gap, such as a phone that was off, show only the most recent few.
                    if (posted++ < 4) post(context, id, item.optString("title"), item.optString("body"), item.optString("url"));
                } else {
                    next = Math.min(next, at);
                }
            }
            prefs(context).edit().putString("shown", shown.toString()).apply();
            schedule(context, next == Long.MAX_VALUE ? 0 : next);
        } catch (Exception e) {
            android.util.Log.w("NUSTomorrow", "Reminder check failed", e);
        }
    }

    private static void schedule(Context context, long at) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        Intent intent = new Intent(context, ReminderReceiver.class).setAction(ACTION_FIRE);
        PendingIntent pending = PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (at == 0) {
            alarms.cancel(pending);
        } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
        } else {
            // Without exact alarms the phone may deliver it a few minutes late.
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
        }
    }

    static void post(Context context, String id, String title, String body, String url) {
        if (!allowed(context)) return;
        Intent open = new Intent(context, MainActivity.class).putExtra(EXTRA_URL, url)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(context, id.hashCode(), open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String firstLine = body.contains("\n") ? body.substring(0, body.indexOf('\n')) : body;
        Notification notification = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(0xFF0B3D91)
                .setContentTitle(title)
                .setContentText(firstLine)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setShowWhen(true)
                .build();
        // The id is the tag, so a reminder shown again replaces itself instead of stacking.
        context.getSystemService(NotificationManager.class).notify(id, 1, notification);
    }
}
