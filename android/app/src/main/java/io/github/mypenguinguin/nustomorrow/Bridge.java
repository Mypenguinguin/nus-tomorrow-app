package io.github.mypenguinguin.nustomorrow;

import android.content.Intent;
import android.graphics.Color;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What the website can ask the phone to do, as window.NativeApp. Each method runs on a background
 * thread and does nothing unless the page on screen is NUS Tomorrow itself.
 */
final class Bridge {
    private static final Pattern RGB = Pattern.compile("rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)");
    private final MainActivity activity;

    Bridge(MainActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public String version() {
        return BuildConfig.VERSION_NAME;
    }

    /** "granted", "prompt" (can ask) or "denied" (only the phone's settings can change it). */
    @JavascriptInterface
    public String notificationStatus() {
        return activity.trusted ? Reminders.status(activity) : "denied";
    }

    /** Answers with a "native-notifications" event on window. */
    @JavascriptInterface
    public void requestNotifications() {
        if (activity.trusted) activity.runOnUiThread(activity::askForNotifications);
    }

    @JavascriptInterface
    public void openNotificationSettings() {
        if (!activity.trusted) return;
        activity.runOnUiThread(() -> activity.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName())));
    }

    /** Replaces every planned reminder: [{ id, at, until, title, body, url }]. */
    @JavascriptInterface
    public void setReminders(String json) {
        if (!activity.trusted) return;
        try {
            Reminders.replace(activity, new JSONArray(json));
        } catch (Exception e) {
            android.util.Log.w("NUSTomorrow", "Reminders not saved", e);
        }
    }

    /** Shows one notification now: { id, title, body, url }. */
    @JavascriptInterface
    public void notifyNow(String json) {
        if (!activity.trusted) return;
        try {
            JSONObject item = new JSONObject(json);
            Reminders.post(activity, item.getString("id"), item.optString("title"), item.optString("body"), item.optString("url"));
        } catch (Exception e) {
            android.util.Log.w("NUSTomorrow", "Notification not shown", e);
        }
    }

    @JavascriptInterface
    public void saveFile(String name, String type, String text) {
        if (activity.trusted) activity.runOnUiThread(() -> activity.saveFile(name, type, text));
    }

    /** Colours the status and navigation bars to match the page. Takes a CSS colour. */
    @JavascriptInterface
    public void setBars(String cssColor, boolean dark) {
        if (!activity.trusted) return;
        int color;
        try {
            Matcher rgb = RGB.matcher(cssColor);
            color = rgb.find() ? Color.rgb(Integer.parseInt(rgb.group(1)), Integer.parseInt(rgb.group(2)), Integer.parseInt(rgb.group(3)))
                    : Color.parseColor(cssColor.trim());
        } catch (Exception e) {
            return;
        }
        activity.runOnUiThread(() -> activity.setBars(color, dark));
    }
}
