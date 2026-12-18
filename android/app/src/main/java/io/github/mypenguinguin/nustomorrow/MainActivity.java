package io.github.mypenguinguin.nustomorrow;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Shows the NUS Tomorrow website full screen. The website does all the work; this class adds what a
 * web page cannot do on its own: reminders while the app is closed, saving files, location, links
 * to other apps and the back button.
 */
public class MainActivity extends Activity {
    /** Only pages under this address may use the bridge. Everything else opens in another app. */
    static final String HOME = BuildConfig.APP_URL;

    private static final int PICK_FILE = 1;
    private static final int SAVE_FILE = 2;
    private static final int LOCATION = 3;
    private static final int NOTIFICATIONS = 4;

    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private GeolocationPermissions.Callback locationCallback;
    private String locationOrigin;
    private String pendingSave;

    /** Whether the page on screen is ours. Read by the bridge, which runs on another thread. */
    volatile boolean trusted;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Reminders.createChannel(this);

        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        fitSystemBars();
        int page = getColor(R.color.page);
        web.setBackgroundColor(page);
        setBars(page, (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setGeolocationEnabled(true);
        settings.setSupportMultipleWindows(false);
        // Follow the phone's font size setting, as other apps do.
        settings.setTextZoom(Math.round(getResources().getConfiguration().fontScale * 100));
        settings.setUserAgentString(settings.getUserAgentString() + " NUSTomorrowAndroid/" + BuildConfig.VERSION_NAME);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        web.addJavascriptInterface(new Bridge(this), "NativeApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        if (saved != null && web.restoreState(saved) != null) return;
        web.loadUrl(HOME + hashFrom(getIntent()));
    }

    /** Draws behind the status and navigation bars, and pads the page so nothing sits under them or the keyboard. */
    private void fitSystemBars() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        Window window = getWindow();
        window.setDecorFitsSystemWindows(false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        window.setNavigationBarContrastEnforced(false);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets edge = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(edge.left, edge.top, edge.right, edge.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    /** Matches the bars to the page, so they look like part of the app. */
    void setBars(int color, boolean dark) {
        root.setBackgroundColor(color);
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            window.getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
        } else {
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            View decor = window.getDecorView();
            decor.setSystemUiVisibility(dark ? decor.getSystemUiVisibility() & ~flags : decor.getSystemUiVisibility() | flags);
        }
    }

    /** A notification can open a particular screen, such as "#/tasks". */
    private static String hashFrom(Intent intent) {
        String url = intent == null ? null : intent.getStringExtra(Reminders.EXTRA_URL);
        return url != null && url.startsWith("#/") ? url : "";
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String hash = hashFrom(intent);
        if (hash.isEmpty()) return;
        if (trusted) web.evaluateJavascript("location.hash = " + JSONObject.quote(hash), null);
        else web.loadUrl(HOME + hash);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        // Plans the next two weeks of reminders again, in case the app was closed for a while.
        if (trusted) web.evaluateJavascript("window.nativeResume && window.nativeResume()", null);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }

    /** Back closes an open dialog first, then goes back a screen, then leaves the app. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (!trusted) {
            if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript("(window.nativeBack && window.nativeBack()) === true", handled -> {
            if ("true".equals(handled)) return;
            if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
        });
    }

    // Called by the bridge, always on the main thread.

    void openOutside(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_app, Toast.LENGTH_SHORT).show();
        }
    }

    /** Asks where to save, then writes the file there. */
    void saveFile(String name, String type, String text) {
        pendingSave = text;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type).putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(intent, SAVE_FILE);
        } catch (ActivityNotFoundException e) {
            pendingSave = null;
            Toast.makeText(this, R.string.save_failed, Toast.LENGTH_SHORT).show();
        }
    }

    void askForNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Reminders.allowed(this)) {
            Reminders.markAsked(this);
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATIONS);
        } else {
            tellPage("native-notifications", Reminders.status(this));
        }
    }

    void tellPage(String event, String detail) {
        if (!trusted) return;
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent(" + JSONObject.quote(event) + ", { detail: " + JSONObject.quote(detail) + " }))", null);
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (request == LOCATION && locationCallback != null) {
            locationCallback.invoke(locationOrigin, granted, false);
            locationCallback = null;
        } else if (request == NOTIFICATIONS) {
            tellPage("native-notifications", Reminders.status(this));
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        } else if (request == SAVE_FILE) {
            String text = pendingSave;
            pendingSave = null;
            boolean saved = false;
            if (result == RESULT_OK && data != null && data.getData() != null && text != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                    saved = true;
                    Toast.makeText(this, R.string.saved, Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, R.string.save_failed, Toast.LENGTH_SHORT).show();
                }
            }
            // The page records the backup date only when this is "saved".
            tellPage("native-file-saved", saved ? "saved" : "");
        }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri.toString().startsWith(HOME)) return false;
            openOutside(uri);
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            trusted = url != null && url.startsWith(HOME);
        }

        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            trusted = url != null && url.startsWith(HOME);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            // Only on the very first start without internet. After that the site works offline.
            trusted = false;
            boolean dark = (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
            String page = "<!DOCTYPE html><meta name=viewport content='width=device-width'><style>body{font:16px/1.5 sans-serif;margin:0;padding:40px 24px;"
                    + (dark ? "background:#0b1220;color:#e6ebf5" : "background:#f3f5f9;color:#14213d")
                    + "}a{display:inline-block;margin-top:16px;padding:10px 18px;border-radius:10px;background:#0b3d91;color:#fff;text-decoration:none;font-weight:600}</style>"
                    + "<h1 style='font-size:22px'>No internet connection</h1><p>NUS Tomorrow needs the internet the first time it opens. After that it also works offline.</p>"
                    + "<a href='" + HOME + "'>Try again</a>";
            view.loadDataWithBaseURL(null, page, "text/html", "utf-8", null);
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                startActivityForResult(params.createIntent(), PICK_FILE);
                return true;
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
        }

        /** Location is asked for only when you tap a button that needs it, and only for this app's pages. */
        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!HOME.startsWith(origin)) {
                callback.invoke(origin, false, false);
            } else if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                callback.invoke(origin, true, false);
            } else {
                locationCallback = callback;
                locationOrigin = origin;
                requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, LOCATION);
            }
        }
    }
}
