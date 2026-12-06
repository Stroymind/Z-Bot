package io.github.stroymind.myreader;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

@CapacitorPlugin(name = "ZonePhoneUse")
public class ZonePhoneUsePlugin extends Plugin {

    private boolean isAccessibilitySettingEnabled() {
        try {
            int accEnabled = Settings.Secure.getInt(
                getContext().getContentResolver(),
                Settings.Secure.ACCESSIBILITY_ENABLED,
                0
            );
            if (accEnabled != 1) return false;
            String enabledServices = Settings.Secure.getString(
                getContext().getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (enabledServices == null || enabledServices.isEmpty()) return false;
            String pkg = getContext().getPackageName();
            String cls = ZonePhoneUseService.class.getName();
            String shortCls = ZonePhoneUseService.class.getSimpleName();
            for (String entry : enabledServices.split(":")) {
                if (entry.contains(pkg) && (entry.contains(cls) || entry.endsWith("/." + shortCls) || entry.endsWith("/" + shortCls))) {
                    return true;
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        boolean running = ZonePhoneUseService.isRunning();
        boolean sysEnabled = isAccessibilitySettingEnabled();
        JSObject ret = new JSObject();
        ret.put("available", true);
        ret.put("enabled", running);
        ret.put("running", running);
        ret.put("systemEnabled", sysEnabled);
        ret.put("foregroundPkg", ZonePhoneUseService.getForegroundPkg());
        ret.put("stopRequested", ZonePhoneUseService.isStopRequested());
        call.resolve(ret);
    }

    @PluginMethod
    public void resetStop(PluginCall call) {
        ZonePhoneUseService.resetStop();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("无法打开无障碍设置: " + e.getMessage());
        }
    }

    @PluginMethod
    public void listInstalledApps(PluginCall call) {
        ZonePhoneUseService svc = ZonePhoneUseService.getInstance();
        if (svc == null) {
            JSObject ret = new JSObject();
            ret.put("apps", new JSArray());
            call.resolve(ret);
            return;
        }
        try {
            JSObject ret = new JSObject();
            ret.put("apps", svc.listInstalledApps());
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("apps", new JSArray());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void dumpScreen(PluginCall call) {
        ZonePhoneUseService svc = ZonePhoneUseService.getInstance();
        if (svc == null) {
            call.reject("Enable Phone Use Accessibility Service first");
            return;
        }
        try {
            JSONObject raw = svc.dumpUiTree();
            JSObject ret = JSObject.fromJSONObject(raw);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Dump screen failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void captureScreen(PluginCall call) {
        ZonePhoneUseService svc = ZonePhoneUseService.getInstance();
        if (svc == null) {
            call.reject("Enable Phone Use Accessibility Service first");
            return;
        }
        svc.captureScreenWithSoM(raw -> {
            try {
                call.resolve(JSObject.fromJSONObject(raw));
            } catch (Exception e) {
                call.reject("Capture screen failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void performAction(PluginCall call) {
        ZonePhoneUseService svc = ZonePhoneUseService.getInstance();
        if (svc == null) {
            call.reject("请先在系统设置中开启「Zone 手机控屏」无障碍服务");
            return;
        }
        String action = call.getString("action", "");
        boolean ok = false;
        switch (action) {
            case "tap":
                ok = svc.performSmartTap(
                    call.getFloat("x", 0f),
                    call.getFloat("y", 0f),
                    50L,
                    call.getString("text", "")
                );
                break;
            case "long_press":
                ok = svc.performSmartTap(
                    call.getFloat("x", 0f),
                    call.getFloat("y", 0f),
                    560L,
                    ""
                );
                break;
            case "swipe":
                ok = svc.performSwipe(
                    call.getFloat("x", 0f), call.getFloat("y", 0f),
                    call.getFloat("x2", 0f), call.getFloat("y2", 0f),
                    call.getInt("durationMs", 320)
                );
                break;
            case "type":
                ok = svc.performTypeText(
                    call.getString("text", ""),
                    call.getFloat("x", 0f),
                    call.getFloat("y", 0f),
                    Boolean.TRUE.equals(call.getBoolean("submit", false))
                );
                break;
            case "press_enter":
                ok = svc.performPressEnter();
                break;
            case "copy_text":
                ok = svc.performCopyText(call.getString("text", ""));
                break;
            case "paste":
                ok = svc.performPasteText(call.getFloat("x", 0f), call.getFloat("y", 0f));
                break;
            case "back":
                ok = svc.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK);
                break;
            case "home":
                ok = svc.performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME);
                break;
            case "recents":
                ok = svc.performGlobalAction(AccessibilityService.GLOBAL_ACTION_RECENTS);
                break;
            case "open_app": {
                JSONObject openRes = svc.openAppWithResult(call.getString("app", ""));
                JSObject retOpen = new JSObject();
                retOpen.put("ok", openRes.optBoolean("ok", false));
                retOpen.put("action", action);
                retOpen.put("pkg", openRes.optString("pkg", ""));
                retOpen.put("label", openRes.optString("label", ""));
                call.resolve(retOpen);
                return;
            }
            case "wait":
                ok = true;
                break;
            default:
                call.reject("不支持的控屏动作: " + action);
                return;
        }
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        ret.put("action", action);
        call.resolve(ret);
    }

    @PluginMethod
    public void setOverlay(PluginCall call) {
        ZonePhoneUseService svc = ZonePhoneUseService.getInstance();
        if (svc == null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        boolean visible = Boolean.TRUE.equals(call.getBoolean("visible", false));
        String text = call.getString("text", "控屏中（点此停止）");
        if (visible) svc.showFloatingOrb(text);
        else svc.hideFloatingOrb();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void bringToFront(PluginCall call) {
        ZonePhoneUseService svc = ZonePhoneUseService.getInstance();
        if (svc != null) svc.bringZoneToFront();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }
}
