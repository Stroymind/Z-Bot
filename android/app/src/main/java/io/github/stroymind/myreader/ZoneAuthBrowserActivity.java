package io.github.stroymind.myreader;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import org.json.JSONArray;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

public class ZoneAuthBrowserActivity extends Activity {
    public static final String EXTRA_CONNECTOR_ID = "connector_id";
    public static final String EXTRA_AUTH_URL = "auth_url";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_PREFIXES = "prefixes";
    public static final String RESULT_TOKEN = "token";
    public static final String RESULT_CODE = "code";
    public static final String RESULT_STATE = "state";
    public static final String RESULT_CALLBACK_URL = "callback_url";
    public static final String RESULT_ACCOUNT = "account";
    public static final String RESULT_CONNECTOR_ID = "connector_id";
    public static final String RESULT_SWITCH_EXTERNAL = "switch_external";
    public static final String RESULT_EXTERNAL_URL = "external_url";

    private String connectorId = "";
    private final List<String> prefixes = new ArrayList<>();
    private WebView webView;
    private ProgressBar progressBar;
    private TextView hostLabel;
    private ClipboardManager clipboard;
    private ClipboardManager.OnPrimaryClipChangedListener clipListener;
    private boolean finishedWithResult = false;

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()
        ));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent intent = getIntent();
        connectorId = intent.getStringExtra(EXTRA_CONNECTOR_ID);
        if (connectorId == null) connectorId = "";
        String authUrl = intent.getStringExtra(EXTRA_AUTH_URL);
        if (authUrl == null) authUrl = "";
        String title = intent.getStringExtra(EXTRA_TITLE);
        if (title == null || title.isEmpty()) title = "授权连接";
        String prefJson = intent.getStringExtra(EXTRA_PREFIXES);
        if (prefJson != null && !prefJson.isEmpty()) {
            try {
                JSONArray arr = new JSONArray(prefJson);
                for (int i = 0; i < arr.length(); i++) {
                    String p = arr.optString(i, "").trim();
                    if (!p.isEmpty()) prefixes.add(p);
                }
            } catch (Exception ignored) {}
        }

        getWindow().setStatusBarColor(Color.WHITE);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);
        root.setFitsSystemWindows(true);

        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.WHITE);
        topBar.setPadding(dp(12), dp(8), dp(12), dp(8));

        TextView closeBtn = new TextView(this);
        closeBtn.setText("取消");
        closeBtn.setTextColor(Color.parseColor("#111111"));
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        closeBtn.setPadding(dp(8), dp(6), dp(10), dp(6));
        closeBtn.setOnClickListener(v -> finish());

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        titleCol.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);

        TextView titleView = new TextView(this);
        titleView.setText(title);
        titleView.setTextColor(Color.parseColor("#111111"));
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setGravity(Gravity.CENTER);
        titleView.setSingleLine(true);

        hostLabel = new TextView(this);
        hostLabel.setText(hostOf(authUrl));
        hostLabel.setTextColor(Color.parseColor("#6E6E73"));
        hostLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        hostLabel.setGravity(Gravity.CENTER);
        hostLabel.setSingleLine(true);
        hostLabel.setEllipsize(TextUtils.TruncateAt.END);

        titleCol.addView(titleView);
        titleCol.addView(hostLabel);

        final String initialAuthUrl = authUrl;
        TextView extBtn = new TextView(this);
        extBtn.setText("浏览器");
        extBtn.setTextColor(Color.parseColor("#111111"));
        extBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        extBtn.setPadding(dp(8), dp(6), dp(6), dp(6));
        extBtn.setOnClickListener(v -> {
            try {
                if (connectorId != null && connectorId.startsWith("ai-account:") && (initialAuthUrl.startsWith("http://") || initialAuthUrl.startsWith("https://"))) {
                    if (!finishedWithResult) {
                        finishedWithResult = true;
                        Intent out = new Intent();
                        out.putExtra(RESULT_CONNECTOR_ID, connectorId);
                        out.putExtra(RESULT_SWITCH_EXTERNAL, true);
                        out.putExtra(RESULT_EXTERNAL_URL, initialAuthUrl);
                        setResult(RESULT_OK, out);
                        finish();
                    }
                    return;
                }
                String cur = (webView != null && webView.getUrl() != null && !webView.getUrl().isEmpty())
                    ? webView.getUrl() : initialAuthUrl;
                if (cur.startsWith("http://") || cur.startsWith("https://")) {
                    Intent ext = new Intent(Intent.ACTION_VIEW, Uri.parse(cur));
                    ext.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(ext);
                }
            } catch (Exception ignored) {}
        });

        TextView refreshBtn = new TextView(this);
        refreshBtn.setText("刷新");
        refreshBtn.setTextColor(Color.parseColor("#111111"));
        refreshBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        refreshBtn.setPadding(dp(6), dp(6), dp(8), dp(6));
        refreshBtn.setOnClickListener(v -> {
            if (webView != null) webView.reload();
        });

        topBar.addView(closeBtn);
        topBar.addView(titleCol, titleLp);
        topBar.addView(extBtn);
        topBar.addView(refreshBtn);
        root.addView(topBar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgressTintList(android.content.res.ColorStateList.valueOf(Color.parseColor("#111111")));
        root.addView(progressBar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(2)));

        webView = new WebView(this);
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        String origUa = ws.getUserAgentString();
        if (origUa != null) {
            String cleanUa = origUa.replace("; wv)", ")").replace("; wv;", ";").replaceAll("\\s*Version/\\d+\\.\\d+\\s*", " ");
            ws.setUserAgentString(cleanUa.trim());
        }

        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void onDetectedToken(final String raw) {
                runOnUiThread(() -> tryAcceptToken(raw, "inapp_dom"));
            }
        }, "ZoneInAppAuth");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? View.INVISIBLE : View.VISIBLE);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return handleUri(uri);
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return url != null && handleUri(Uri.parse(url));
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                if (url != null && handleUri(Uri.parse(url))) {
                    view.stopLoading();
                    return;
                }
                if (hostLabel != null) hostLabel.setText(hostOf(url));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (hostLabel != null) hostLabel.setText(hostOf(url));
                installDomTokenObserver(view);
            }
        });

        root.addView(webView, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        if (clipboard != null) {
            clipListener = () -> {
                ClipData clip = clipboard.getPrimaryClip();
                if (clip != null && clip.getItemCount() > 0) {
                    CharSequence cs = clip.getItemAt(0).coerceToText(this);
                    if (cs != null) tryAcceptToken(cs.toString(), "clipboard");
                }
            };
            clipboard.addPrimaryClipChangedListener(clipListener);
        }

        if (authUrl.startsWith("http://") || authUrl.startsWith("https://")) {
            webView.loadUrl(authUrl);
        }
    }

    private String hostOf(String url) {
        try {
            String h = Uri.parse(url).getHost();
            return h != null ? h : "";
        } catch (Exception e) {
            return "";
        }
    }

    private boolean handleUri(Uri uri) {
        if (uri == null) return false;
        String s = uri.toString();
        String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
        String path = uri.getPath() != null ? uri.getPath() : "";
        boolean isLoopbackCallback = ("localhost".equals(host) || "127.0.0.1".equals(host))
            && (path.startsWith("/auth/callback") || path.startsWith("/oauth/callback"));
        boolean isZoneCallback = s.startsWith("zone://oauth/callback");
        if (isZoneCallback || isLoopbackCallback) {
            String code = uri.getQueryParameter("code");
            String state = uri.getQueryParameter("state");
            if (code != null && !code.trim().isEmpty()) {
                completeWithCode(code.trim(), state != null ? state : "", s);
                return true;
            }
            String tok = uri.getQueryParameter("token");
            String acct = uri.getQueryParameter("account");
            if (tok != null && !tok.trim().isEmpty()) {
                completeWithResult(tok.trim(), acct != null ? acct : "");
                return true;
            }
        }
        return false;
    }

    private void tryAcceptToken(String raw, String source) {
        if (finishedWithResult || raw == null) return;
        String tok = raw.trim();
        if (tok.length() < 16 || tok.length() > 260 || tok.contains("\n") || tok.contains(" ")) return;
        String low = tok.toLowerCase();
        if (low.contains("your_api_key") || low.contains("your-api-key") || low.contains("sk-xxx") || low.contains("example")) return;
        if (prefixes.isEmpty()) return;
        for (String p : prefixes) {
            if (p.startsWith("re:")) {
                boolean isStrictStructured = p.contains("\\.") || p.contains("-");
                if (!"clipboard".equals(source) && !isStrictStructured) continue;
                try {
                    if (Pattern.compile(p.substring(3), Pattern.CASE_INSENSITIVE).matcher(tok).matches()) {
                        completeWithResult(tok, "");
                        return;
                    }
                } catch (Exception ignored) {}
            } else if (tok.startsWith(p)) {
                if ("sk-".equals(p) && tok.length() < 20) continue;
                completeWithResult(tok, "");
                return;
            }
        }
    }

    private void installDomTokenObserver(WebView view) {
        if (prefixes.isEmpty()) return;
        JSONArray litArr = new JSONArray();
        for (String p : prefixes) {
            if (!p.startsWith("re:")) litArr.put(p);
        }
        if (litArr.length() == 0) return;
        String js = "(function(){try{"
            + "var prefs=" + litArr.toString() + ";"
            + "function scan(){try{"
            + "  var nodes=document.querySelectorAll('#new-oauth-token,code,pre,input[readonly],textarea[readonly],[role=\"dialog\"] input,input[type=\"text\"],[data-clipboard-text]');"
            + "  for(var i=0;i<nodes.length;i++){"
            + "    var el=nodes[i];var v=(el.dataset&&el.dataset.clipboardText)||el.value||el.textContent||'';"
            + "    v=String(v).trim();"
            + "    if(v.length>=16&&v.length<=260&&prefs.some(function(p){return v.indexOf(p)===0&&(p!=='sk-'||v.length>=20);})){ "
            + "      ZoneInAppAuth.onDetectedToken(v);return true;"
            + "    }"
            + "  }"
            + "}catch(e){}return false;}"
            + "if(!scan()){"
            + "  if(window.__zoneAuthObs)window.__zoneAuthObs.disconnect();"
            + "  window.__zoneAuthObs=new MutationObserver(function(){scan();});"
            + "  if(document.body)window.__zoneAuthObs.observe(document.body,{childList:true,subtree:true,characterData:true});"
            + "}"
            + "}catch(e){}})()";
        view.evaluateJavascript(js, null);
    }

    private void completeWithCode(String code, String state, String callbackUrl) {
        if (finishedWithResult) return;
        finishedWithResult = true;
        Intent out = new Intent();
        out.putExtra(RESULT_CONNECTOR_ID, connectorId);
        out.putExtra(RESULT_CODE, code);
        out.putExtra(RESULT_STATE, state);
        out.putExtra(RESULT_CALLBACK_URL, callbackUrl);
        setResult(RESULT_OK, out);
        finish();
    }

    private void completeWithResult(String token, String account) {
        if (finishedWithResult) return;
        finishedWithResult = true;
        Intent out = new Intent();
        out.putExtra(RESULT_CONNECTOR_ID, connectorId);
        out.putExtra(RESULT_TOKEN, token);
        out.putExtra(RESULT_ACCOUNT, account);
        setResult(RESULT_OK, out);
        finish();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (clipboard != null && clipListener != null) {
            try { clipboard.removePrimaryClipChangedListener(clipListener); } catch (Exception ignored) {}
        }
        if (webView != null) {
            try { webView.destroy(); } catch (Exception ignored) {}
        }
        super.onDestroy();
    }
}
