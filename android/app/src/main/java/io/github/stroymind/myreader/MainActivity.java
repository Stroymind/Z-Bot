package io.github.stroymind.myreader;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static volatile String sPendingDeepLink = "";
    private volatile String pendingAuthOrigin = "";

    private static boolean isAllowedBridgeOrigin(String url) {
        if (url == null || url.isEmpty()) return false;
        try {
            Uri uri = Uri.parse(url);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if ("localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host)) {
                return "https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme) || "capacitor".equalsIgnoreCase(scheme);
            }
        } catch (Exception ignored) {}
        return false;
    }

    private static String extractOrigin(String url) {
        if (url == null || url.isEmpty()) return "";
        try {
            Uri uri = Uri.parse(url);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null) return "";
            int port = uri.getPort();
            return scheme.toLowerCase() + "://" + host.toLowerCase() + (port > 0 ? (":" + port) : "");
        } catch (Exception ignored) {}
        return "";
    }

    public static class ZoneNativeHaptic {
        private final Activity hostActivity;
        private final Context appCtx;
        private final WebView webView;

        public ZoneNativeHaptic(Activity act, WebView web) {
            this.hostActivity = act;
            this.appCtx = act.getApplicationContext();
            this.webView = web;
        }

        @JavascriptInterface
        public void openInAppAuth(final String connectorId, final String rawUrl, final String title, final String prefixesJson) {
            final String u = rawUrl == null ? "" : rawUrl.trim();
            if (!u.startsWith("http://") && !u.startsWith("https://")) return;
            hostActivity.runOnUiThread(() -> {
                try {
                    String currentUrl = webView != null ? webView.getUrl() : "";
                    if (!isAllowedBridgeOrigin(currentUrl)) return;
                    if (hostActivity instanceof MainActivity) {
                        ((MainActivity) hostActivity).pendingAuthOrigin = extractOrigin(currentUrl);
                    }
                    Intent i = new Intent(hostActivity, ZoneAuthBrowserActivity.class);
                    i.putExtra(ZoneAuthBrowserActivity.EXTRA_CONNECTOR_ID, connectorId == null ? "" : connectorId);
                    i.putExtra(ZoneAuthBrowserActivity.EXTRA_AUTH_URL, u);
                    i.putExtra(ZoneAuthBrowserActivity.EXTRA_TITLE, title == null ? "" : title);
                    i.putExtra(ZoneAuthBrowserActivity.EXTRA_PREFIXES, prefixesJson == null ? "[]" : prefixesJson);
                    hostActivity.startActivityForResult(i, 9527);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void openSystemAuth(final String rawUrl, final int port) {
            final String u = rawUrl == null ? "" : rawUrl.trim();
            if (!u.startsWith("https://")) return;
            if (port < 1024 || port > 65535) return;
            ZoneLoopbackAuth.start(hostActivity, webView, u, port);
        }

        @JavascriptInterface
        public void openExternalUrl(final String rawUrl) {
            final String u = rawUrl == null ? "" : rawUrl.trim();
            if (!u.startsWith("http://") && !u.startsWith("https://")) return;
            hostActivity.runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    hostActivity.startActivity(i);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void tick(final String kind) {
            final String k = kind == null ? "tick" : kind.trim();
            try {
                Vibrator vib = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    android.os.VibratorManager vm = (android.os.VibratorManager) appCtx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                    if (vm != null) vib = vm.getDefaultVibrator();
                }
                if (vib == null) {
                    vib = (Vibrator) appCtx.getSystemService(Context.VIBRATOR_SERVICE);
                }
                if (vib == null || !vib.hasVibrator()) {
                    if (webView != null) {
                        webView.post(() -> {
                            try {
                                int c = HapticFeedbackConstants.CLOCK_TICK;
                                if ("medium".equals(k) || "heavy".equals(k) || "snap".equals(k) || "lift".equals(k)) {
                                    c = HapticFeedbackConstants.KEYBOARD_TAP;
                                } else if (("delete".equals(k) || "error".equals(k)) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                                    c = HapticFeedbackConstants.REJECT;
                                } else if ("success".equals(k) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                                    c = HapticFeedbackConstants.CONFIRM;
                                }
                                webView.performHapticFeedback(c, HapticFeedbackConstants.FLAG_IGNORE_GLOBAL_SETTING);
                            } catch (Exception ignored) {}
                        });
                    }
                    return;
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && vib.areAllPrimitivesSupported(
                        VibrationEffect.Composition.PRIMITIVE_TICK,
                        VibrationEffect.Composition.PRIMITIVE_CLICK)) {
                    final VibrationEffect.Composition comp = VibrationEffect.startComposition();
                    final boolean hasLowTick = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                            && vib.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_LOW_TICK);
                    if ("stream".equals(k)) {
                        comp.addPrimitive(hasLowTick ? VibrationEffect.Composition.PRIMITIVE_LOW_TICK : VibrationEffect.Composition.PRIMITIVE_TICK, 0.24f);
                    } else if ("tick".equals(k)) {
                        comp.addPrimitive(hasLowTick ? VibrationEffect.Composition.PRIMITIVE_LOW_TICK : VibrationEffect.Composition.PRIMITIVE_TICK, 0.42f);
                    } else if ("light".equals(k)) {
                        comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.54f);
                    } else if ("medium".equals(k)) {
                        comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.72f);
                    } else if ("heavy".equals(k) || "snap".equals(k) || "lift".equals(k)) {
                        comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.95f);
                    } else if ("success".equals(k)) {
                        comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.48f);
                        comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.82f, 48);
                    } else if ("delete".equals(k) || "error".equals(k)) {
                        comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.68f);
                        comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.85f, 42);
                    } else {
                        comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.48f);
                    }
                    vib.vibrate(comp.compose());
                    return;
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    int effectId = VibrationEffect.EFFECT_TICK;
                    if ("medium".equals(k)) {
                        effectId = VibrationEffect.EFFECT_CLICK;
                    } else if ("heavy".equals(k) || "snap".equals(k) || "lift".equals(k)) {
                        effectId = VibrationEffect.EFFECT_HEAVY_CLICK;
                    } else if ("success".equals(k) || "delete".equals(k) || "error".equals(k)) {
                        effectId = VibrationEffect.EFFECT_DOUBLE_CLICK;
                    }
                    vib.vibrate(VibrationEffect.createPredefined(effectId));
                    return;
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    if ("success".equals(k) || "delete".equals(k) || "error".equals(k)) {
                        vib.vibrate(VibrationEffect.createWaveform(new long[]{0, 8, 40, 12}, new int[]{0, 95, 0, 150}, -1));
                    } else if ("heavy".equals(k) || "snap".equals(k) || "lift".equals(k)) {
                        vib.vibrate(VibrationEffect.createOneShot(14L, 165));
                    } else if ("medium".equals(k)) {
                        vib.vibrate(VibrationEffect.createOneShot(10L, 115));
                    } else {
                        vib.vibrate(VibrationEffect.createOneShot(6L, 65));
                    }
                    return;
                }
                long ms = ("heavy".equals(k) || "snap".equals(k) || "lift".equals(k)) ? 14L : ("medium".equals(k) ? 10L : 6L);
                vib.vibrate(ms);
            } catch (Exception ignored) {}
        }
    }

    public static String consumePendingDeepLink() {
        String out = sPendingDeepLink == null ? "" : sPendingDeepLink;
        sPendingDeepLink = "";
        return out;
    }

    private void captureDeepLink(Intent intent, boolean dispatchToWeb) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        String uri = data.toString();
        if (!uri.startsWith("zone://")) return;
        sPendingDeepLink = uri;
        if (dispatchToWeb) {
            WebView web = getBridge() != null ? getBridge().getWebView() : null;
            if (web != null) {
                String quoted = JSONObject.quote(uri);
                web.post(() -> web.evaluateJavascript(
                    "(function(){try{if(window.__app&&window.__app.openDeepLink)window.__app.openDeepLink(" + quoted + ");}catch(e){}})()",
                    null
                ));
            }
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ZoneVoicePlugin.class);
        registerPlugin(ZonePhoneUsePlugin.class);
        registerPlugin(ZoneShortcutPlugin.class);
        registerPlugin(ZoneEdgeDockPlugin.class);
        captureDeepLink(getIntent(), false);
        try {
            android.content.SharedPreferences dockPrefs = getApplicationContext().getSharedPreferences("zone_edge_dock_v1", Context.MODE_PRIVATE);
            if (dockPrefs.getInt("_schema_v", 0) < 2) {
                dockPrefs.edit().clear().putInt("_schema_v", 2).apply();
            }
        } catch (Exception ignored) {}
        super.onCreate(savedInstanceState);
        WebView web = getBridge() != null ? getBridge().getWebView() : null;
        if (web != null) {
            web.setOverScrollMode(View.OVER_SCROLL_NEVER);
            web.setVerticalFadingEdgeEnabled(false);
            web.setHapticFeedbackEnabled(true);
            try {
                web.addJavascriptInterface(new ZoneNativeHaptic(this, web), "ZoneNativeHaptic");
            } catch (Exception ignored) {}
            WebSettings ws = web.getSettings();
            ws.setSupportZoom(false);
            ws.setBuiltInZoomControls(false);
            ws.setDisplayZoomControls(false);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ws.setForceDark(WebSettings.FORCE_DARK_OFF);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ws.setAlgorithmicDarkeningAllowed(false);
            }
        }
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge() != null ? getBridge().getWebView() : null;
                if (web == null) {
                    moveTaskToBack(true);
                    return;
                }
                web.evaluateJavascript(
                    "(function(){try{return !!(window.__app&&window.__app.handleBack&&window.__app.handleBack());}catch(e){return false;}})()",
                    value -> {
                        if (!"true".equals(value)) moveTaskToBack(true);
                    }
                );
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureDeepLink(intent, true);
    }

    @Override
    protected void onDestroy() {
        pendingAuthOrigin = "";
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == 9527) {
            WebView web = getBridge() != null ? getBridge().getWebView() : null;
            final String expectedOrigin = pendingAuthOrigin;
            pendingAuthOrigin = "";
            String currentUrl = web != null ? web.getUrl() : "";
            if (expectedOrigin == null || expectedOrigin.isEmpty() || !expectedOrigin.equals(extractOrigin(currentUrl)) || !isAllowedBridgeOrigin(currentUrl)) {
                return;
            }
            if (resultCode == RESULT_OK && data != null && data.getBooleanExtra(ZoneAuthBrowserActivity.RESULT_SWITCH_EXTERNAL, false)) {
                String extUrl = data.getStringExtra(ZoneAuthBrowserActivity.RESULT_EXTERNAL_URL);
                if (extUrl != null && (extUrl.startsWith("https://") || extUrl.startsWith("http://"))) {
                    ZoneLoopbackAuth.start(this, web, extUrl, 1455);
                    return;
                }
            }
            if (web != null) {
                try {
                    JSONObject payload = new JSONObject();
                    if (resultCode == RESULT_OK && data != null) {
                        payload.put("ok", true);
                        payload.put("connectorId", data.getStringExtra(ZoneAuthBrowserActivity.RESULT_CONNECTOR_ID));
                        payload.put("token", data.getStringExtra(ZoneAuthBrowserActivity.RESULT_TOKEN));
                        payload.put("code", data.getStringExtra(ZoneAuthBrowserActivity.RESULT_CODE));
                        payload.put("state", data.getStringExtra(ZoneAuthBrowserActivity.RESULT_STATE));
                        payload.put("callbackUrl", data.getStringExtra(ZoneAuthBrowserActivity.RESULT_CALLBACK_URL));
                        payload.put("account", data.getStringExtra(ZoneAuthBrowserActivity.RESULT_ACCOUNT));
                    } else {
                        payload.put("ok", false);
                        payload.put("cancelled", true);
                    }
                    final String js = "(function(){try{if(window.__onZoneAuthResult)window.__onZoneAuthResult(" + payload.toString() + ");}catch(e){}})()";
                    web.post(() -> web.evaluateJavascript(js, null));
                } catch (Exception ignored) {}
            }
        }
    }
}
