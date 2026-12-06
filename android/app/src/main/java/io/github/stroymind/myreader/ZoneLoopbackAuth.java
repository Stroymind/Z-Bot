package io.github.stroymind.myreader;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebView;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * OAuth for native apps (RFC 8252): sign-in runs in the user's system browser, where existing
 * sessions and Google/Apple sign-in work, and the provider redirects to a loopback address that
 * this app listens on (http://127.0.0.1:PORT/auth/callback). The authorization code is handed to
 * the web layer through window.__onZoneAuthResult; the app is brought back to the foreground.
 */
public final class ZoneLoopbackAuth {
    private static ServerSocket sServer;

    private ZoneLoopbackAuth() {}

    public static synchronized void start(final Activity activity, final WebView web, final String authUrl, final int port) {
        stop();
        try {
            sServer = new ServerSocket(port, 4, InetAddress.getByName("127.0.0.1"));
            sServer.setSoTimeout(10 * 60 * 1000);
        } catch (Exception e) {
            deliver(web, error("Could not open the sign-in return port " + port + ": " + e.getMessage()));
            return;
        }
        final ServerSocket server = sServer;
        Thread t = new Thread(() -> {
            try {
                while (!server.isClosed()) {
                    Socket s = server.accept();
                    String target = readTarget(s);
                    if (target == null || (!target.startsWith("/auth/callback") && !target.startsWith("/oauth/callback"))) {
                        respond(s, 404, "Not found");
                        continue;
                    }
                    Uri u = Uri.parse("http://127.0.0.1:" + port + target);
                    JSONObject payload = new JSONObject();
                    String code = u.getQueryParameter("code");
                    if (code != null && !code.isEmpty()) {
                        payload.put("ok", true);
                        payload.put("code", code);
                        payload.put("state", u.getQueryParameter("state") == null ? "" : u.getQueryParameter("state"));
                        payload.put("callbackUrl", u.toString());
                    } else {
                        payload.put("ok", false);
                        payload.put("error", u.getQueryParameter("error_description") != null ? u.getQueryParameter("error_description") : String.valueOf(u.getQueryParameter("error")));
                    }
                    respond(s, 200, "<!doctype html><meta name=viewport content='width=device-width'><body style='font:16px system-ui;padding:40px;text-align:center'><p>"
                        + (code != null ? "Signed in. You can return to Zbot." : "Sign-in did not complete. Return to Zbot to try again.")
                        + "</p></body>");
                    deliver(web, payload);
                    activity.runOnUiThread(() -> {
                        try {
                            Intent back = new Intent(activity, MainActivity.class);
                            back.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                            activity.startActivity(back);
                        } catch (Exception ignored) {}
                    });
                    break;
                }
            } catch (Exception ignored) {
            } finally {
                stop();
            }
        }, "zbot-loopback-auth");
        t.setDaemon(true);
        t.start();
        activity.runOnUiThread(() -> {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(authUrl));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(i);
            } catch (Exception e) {
                deliver(web, error("No browser available: " + e.getMessage()));
                stop();
            }
        });
    }

    public static synchronized void stop() {
        if (sServer != null) {
            try { sServer.close(); } catch (Exception ignored) {}
            sServer = null;
        }
    }

    private static String readTarget(Socket s) {
        try {
            s.setSoTimeout(5000);
            BufferedReader r = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
            String line = r.readLine();
            if (line == null) return null;
            String[] parts = line.split(" ");
            if (parts.length < 2 || !"GET".equals(parts[0])) return null;
            return parts[1];
        } catch (Exception e) {
            return null;
        }
    }

    private static void respond(Socket s, int status, String body) {
        try {
            byte[] b = body.getBytes(StandardCharsets.UTF_8);
            OutputStream o = s.getOutputStream();
            o.write(("HTTP/1.1 " + status + " OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + b.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            o.write(b);
            o.flush();
        } catch (Exception ignored) {
        } finally {
            try { s.close(); } catch (Exception ignored) {}
        }
    }

    private static JSONObject error(String msg) {
        JSONObject j = new JSONObject();
        try { j.put("ok", false); j.put("error", msg); } catch (Exception ignored) {}
        return j;
    }

    private static void deliver(final WebView web, final JSONObject payload) {
        if (web == null) return;
        final String js = "(function(){try{if(window.__onZoneAuthResult)window.__onZoneAuthResult(" + payload.toString() + ");}catch(e){}})()";
        web.post(() -> web.evaluateJavascript(js, null));
    }
}
