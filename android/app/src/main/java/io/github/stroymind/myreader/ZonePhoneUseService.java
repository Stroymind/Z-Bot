package io.github.stroymind.myreader;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.AlarmClock;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class ZonePhoneUseService extends AccessibilityService {
    private static volatile ZonePhoneUseService sInstance;
    private static volatile String sForegroundPkg = "";
    private static volatile boolean sStopRequested = false;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WindowManager windowManager;
    private TextView orbView;
    private WindowManager.LayoutParams orbParams;
    private JSONArray cachedInstalledApps;
    private long cachedInstalledAppsAt;

    public static ZonePhoneUseService getInstance() {
        return sInstance;
    }

    public static boolean isRunning() {
        return sInstance != null;
    }

    public static String getForegroundPkg() {
        return sForegroundPkg == null ? "" : sForegroundPkg;
    }

    public static boolean isStopRequested() {
        return sStopRequested;
    }

    public static void resetStop() {
        sStopRequested = false;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        sInstance = this;
        sStopRequested = false;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event != null && event.getPackageName() != null) {
            String pkg = event.getPackageName().toString();
            if (!pkg.isEmpty() && !pkg.equals("com.android.systemui")) {
                sForegroundPkg = pkg;
            }
        }
    }

    @Override
    public void onInterrupt() {
        hideFloatingOrb();
    }

    @Override
    public boolean onUnbind(Intent intent) {
        hideFloatingOrb();
        sInstance = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        hideFloatingOrb();
        sInstance = null;
        super.onDestroy();
    }

    public interface ScreenCaptureCallback {
        void onResult(JSONObject payload);
    }

    public void captureScreenWithSoM(ScreenCaptureCallback cb) {
        JSONObject tree = dumpUiTree();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            try { tree.put("hasImage", false); } catch (Exception ignored) {}
            cb.onResult(tree);
            return;
        }
        try {
            boolean orbWasVisible = orbView != null && orbView.getVisibility() == View.VISIBLE;
            if (orbWasVisible) mainHandler.post(() -> { if (orbView != null) orbView.setVisibility(View.INVISIBLE); });
            takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new AccessibilityService.TakeScreenshotCallback() {
                @Override
                public void onSuccess(AccessibilityService.ScreenshotResult result) {
                    if (orbWasVisible && orbView != null) orbView.setVisibility(View.VISIBLE);
                    try (HardwareBuffer hb = result.getHardwareBuffer()) {
                        Bitmap hw = Bitmap.wrapHardwareBuffer(hb, result.getColorSpace());
                        if (hw == null) {
                            tree.put("hasImage", false);
                            cb.onResult(tree);
                            return;
                        }
                        Bitmap soft = hw.copy(Bitmap.Config.ARGB_8888, true);
                        hw.recycle();
                        int origW = soft.getWidth();
                        int origH = soft.getHeight();
                        int maxW = 540;
                        float scale = origW > maxW ? (maxW / (float) origW) : 1.0f;
                        int dstW = Math.max(1, Math.round(origW * scale));
                        int dstH = Math.max(1, Math.round(origH * scale));
                        Bitmap scaled = scale < 1.0f ? Bitmap.createScaledBitmap(soft, dstW, dstH, true) : soft;
                        if (scaled != soft) soft.recycle();

                        // Set-of-Mark (SoM) overlay boxes + mark indices on ALL interactive controls across the screen
                        Canvas canvas = new Canvas(scaled);
                        Paint boxPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                        boxPaint.setStyle(Paint.Style.STROKE);
                        boxPaint.setStrokeWidth(2.0f);
                        boxPaint.setColor(Color.argb(220, 255, 59, 48));
                        Paint tagBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                        tagBgPaint.setStyle(Paint.Style.FILL);
                        tagBgPaint.setColor(Color.argb(235, 17, 17, 17));
                        Paint tagTxtPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                        tagTxtPaint.setColor(Color.WHITE);
                        tagTxtPaint.setTextSize(16f);
                        tagTxtPaint.setFakeBoldText(true);

                        JSONArray nodes = tree.optJSONArray("nodes");
                        int drawn = 0;
                        if (nodes != null) {
                            for (int i = 0; i < nodes.length() && drawn < 64; i++) {
                                JSONObject n = nodes.optJSONObject(i);
                                JSONArray b = n != null ? n.optJSONArray("b") : null;
                                if (b == null || b.length() != 4) continue;
                                if (n.optInt("c", 0) == 0 && n.optInt("e", 0) == 0) continue;
                                float l = (float) (b.optInt(0) * scale);
                                float t = (float) (b.optInt(1) * scale);
                                float r = (float) (b.optInt(2) * scale);
                                float bm = (float) (b.optInt(3) * scale);
                                float bw = r - l;
                                float bh = bm - t;
                                if (bw < 6f || bh < 6f) continue;
                                // Skip giant full-screen container wrappers that obscure real controls
                                if (bw > dstW * 0.94f && bh > dstH * 0.78f) continue;
                                canvas.drawRect(l, t, r, bm, boxPaint);
                                String tag = String.valueOf(n.optInt("idx", i));
                                float tw = tagTxtPaint.measureText(tag) + 8f;
                                float tagLeft = Math.min(Math.max(0f, l), Math.max(0f, dstW - tw));
                                float tagTop = t >= 20f ? (t - 20f) : t;
                                canvas.drawRect(tagLeft, tagTop, tagLeft + tw, tagTop + 20f, tagBgPaint);
                                canvas.drawText(tag, tagLeft + 4f, tagTop + 15f, tagTxtPaint);
                                drawn++;
                            }
                        }

                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        scaled.compress(Bitmap.CompressFormat.JPEG, 58, baos);
                        scaled.recycle();
                        String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                        tree.put("hasImage", true);
                        tree.put("dataUrl", "data:image/jpeg;base64," + b64);
                        tree.put("imgW", dstW);
                        tree.put("imgH", dstH);
                        cb.onResult(tree);
                    } catch (Exception ex) {
                        try { tree.put("hasImage", false); } catch (Exception ignored) {}
                        cb.onResult(tree);
                    }
                }

                @Override
                public void onFailure(int errorCode) {
                    if (orbWasVisible && orbView != null) orbView.setVisibility(View.VISIBLE);
                    try { tree.put("hasImage", false); tree.put("captureErr", errorCode); } catch (Exception ignored) {}
                    cb.onResult(tree);
                }
            });
        } catch (Exception ex) {
            try { tree.put("hasImage", false); } catch (Exception ignored) {}
            cb.onResult(tree);
        }
    }

    public JSONObject dumpUiTree() {
        JSONObject out = new JSONObject();
        try {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            int sw = dm.widthPixels;
            int sh = dm.heightPixels;
            out.put("w", sw);
            out.put("h", sh);
            AccessibilityNodeInfo activeRoot = getRootInActiveWindow();
            String pkg = sForegroundPkg;
            if (activeRoot != null && activeRoot.getPackageName() != null) {
                pkg = activeRoot.getPackageName().toString();
            }
            JSONArray nodes = new JSONArray();
            Set<String> seenKeys = new HashSet<>();
            boolean hasOverlayDialog = false;

            // Inspect interactive windows (catches modal dialogs, bottom sheets, system permission/time-limit overlays)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                try {
                    List<AccessibilityWindowInfo> wins = getWindows();
                    if (wins != null && !wins.isEmpty()) {
                        for (AccessibilityWindowInfo win : wins) {
                            if (win == null) continue;
                            int wType = win.getType();
                            if (wType == AccessibilityWindowInfo.TYPE_INPUT_METHOD
                                || wType == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) {
                                continue;
                            }
                            AccessibilityNodeInfo wRoot = win.getRoot();
                            if (wRoot == null) continue;
                            CharSequence wPkgCs = wRoot.getPackageName();
                            String wPkg = wPkgCs != null ? wPkgCs.toString() : "";
                            if ("com.android.systemui".equals(wPkg) && wType == AccessibilityWindowInfo.TYPE_SYSTEM) {
                                wRoot.recycle();
                                continue;
                            }
                            if (win.isFocused() && !wPkg.isEmpty()) {
                                pkg = wPkg;
                            }
                            if (wType == AccessibilityWindowInfo.TYPE_APPLICATION || win.isFocused()) {
                                collectNodes(wRoot, nodes, seenKeys, sw, sh, 0, 140);
                                hasOverlayDialog = true;
                            }
                            wRoot.recycle();
                        }
                    }
                } catch (Exception ignored) {}
            }

            if (activeRoot != null) {
                if (!hasOverlayDialog || nodes.length() < 6) {
                    collectNodes(activeRoot, nodes, seenKeys, sw, sh, 0, 140);
                }
                activeRoot.recycle();
            }

            out.put("pkg", pkg == null ? "" : pkg);
            out.put("nodes", nodes);
            out.put("uiHash", Integer.toHexString((pkg + "|" + nodes.toString()).hashCode()));
        } catch (Exception e) {
            try { out.put("error", e.getMessage()); } catch (Exception ignored) {}
        }
        return out;
    }

    private String collectSubtreeLabel(AccessibilityNodeInfo node, int depth, int maxChars) {
        if (node == null || depth > 4) return "";
        StringBuilder sb = new StringBuilder();
        try {
            int count = Math.min(node.getChildCount(), 12);
            for (int i = 0; i < count && sb.length() < maxChars; i++) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child == null) continue;
                try {
                    if (child.isVisibleToUser()) {
                        CharSequence ct = child.getText();
                        CharSequence cd = child.getContentDescription();
                        String piece = ct != null && ct.length() > 0 ? ct.toString().trim()
                            : (cd != null && cd.length() > 0 ? cd.toString().trim() : "");
                        if (!piece.isEmpty()) {
                            if (sb.length() > 0) sb.append(' ');
                            sb.append(piece);
                        } else if (!child.isClickable() && !child.isEditable()) {
                            String nested = collectSubtreeLabel(child, depth + 1, maxChars - sb.length());
                            if (!nested.isEmpty()) {
                                if (sb.length() > 0) sb.append(' ');
                                sb.append(nested);
                            }
                        }
                    }
                } finally {
                    child.recycle();
                }
            }
        } catch (Exception ignored) {}
        String res = sb.toString().replaceAll("\\s+", " ").trim();
        return res.length() > maxChars ? res.substring(0, maxChars) : res;
    }

    private void collectNodes(AccessibilityNodeInfo node, JSONArray out, Set<String> seenKeys, int sw, int sh, int depth, int limit) {
        if (node == null || out.length() >= limit || depth > 24) return;
        try {
            if (!node.isVisibleToUser()) return;
            Rect r = new Rect();
            node.getBoundsInScreen(r);
            // Strictly skip off-screen RecyclerView/ViewPager ghost nodes
            int left = Math.max(0, r.left);
            int top = Math.max(0, r.top);
            int right = Math.min(sw, r.right);
            int bottom = Math.min(sh, r.bottom);
            int visW = right - left;
            int visH = bottom - top;
            boolean onScreen = visW >= 6 && visH >= 6;

            CharSequence txt = node.getText();
            CharSequence desc = node.getContentDescription();
            String textStr = txt != null ? txt.toString().replaceAll("\\s+", " ").trim() : "";
            String descStr = desc != null ? desc.toString().replaceAll("\\s+", " ").trim() : "";
            boolean clickable = node.isClickable();
            boolean editable = node.isEditable();
            boolean scrollable = node.isScrollable();

            CharSequence clsCs = node.getClassName();
            String shortCls = "";
            if (clsCs != null) {
                String cls = clsCs.toString();
                int dot = cls.lastIndexOf('.');
                shortCls = dot >= 0 ? cls.substring(dot + 1) : cls;
            }
            boolean isHugeBg = onScreen && visW > sw * 0.94 && visH > sh * 0.78 && !editable;

            // Fuse child text onto clickable containers (e.g. LinearLayout wrapping TextView "发布")
            boolean fusedChildren = false;
            if (onScreen && clickable && !editable && !isHugeBg && textStr.isEmpty() && descStr.isEmpty()) {
                String agg = collectSubtreeLabel(node, 0, 56);
                if (!agg.isEmpty()) {
                    textStr = agg;
                    fusedChildren = true;
                }
            }

            if (onScreen && !isHugeBg && (!textStr.isEmpty() || !descStr.isEmpty() || clickable || editable || "WebView".equals(shortCls))) {
                int cx = (left + right) / 2;
                int cy = (top + bottom) / 2;
                String dedupKey = (cx / 12) + ":" + (cy / 12) + ":" + textStr + ":" + descStr + ":" + (clickable ? 1 : 0) + ":" + (editable ? 1 : 0);
                if (seenKeys.add(dedupKey)) {
                    JSONObject item = new JSONObject();
                    item.put("idx", out.length());
                    if (!textStr.isEmpty()) item.put("text", textStr.length() > 80 ? textStr.substring(0, 80) : textStr);
                    if (!descStr.isEmpty() && !descStr.equals(textStr)) {
                        item.put("desc", descStr.length() > 60 ? descStr.substring(0, 60) : descStr);
                    }
                    String resId = node.getViewIdResourceName();
                    if (resId != null && resId.contains("/")) {
                        item.put("id", resId.substring(resId.lastIndexOf('/') + 1));
                    }
                    if ("EditText".equals(shortCls) || "Button".equals(shortCls) || "WebView".equals(shortCls) || "CheckBox".equals(shortCls) || "Switch".equals(shortCls)) {
                        item.put("cls", shortCls);
                    }
                    if (clickable) item.put("c", 1);
                    if (editable) item.put("e", 1);
                    if (scrollable) item.put("s", 1);
                    JSONArray bounds = new JSONArray();
                    bounds.put(left);
                    bounds.put(top);
                    bounds.put(right);
                    bounds.put(bottom);
                    item.put("b", bounds);
                    item.put("cx", cx);
                    item.put("cy", cy);
                    out.put(item);
                }
            }

            // If this small clickable button already fused its child labels and has no interactive descendants, skip duplicate label traversal
            boolean skipPlainChildren = fusedChildren && visW < sw * 0.65 && visH < sh * 0.16;
            int count = node.getChildCount();
            for (int i = 0; i < count && out.length() < limit; i++) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child != null) {
                    if (!skipPlainChildren || child.isClickable() || child.isEditable() || child.getChildCount() > 0) {
                        collectNodes(child, out, seenKeys, sw, sh, depth + 1, limit);
                    }
                    child.recycle();
                }
            }
        } catch (Exception ignored) {}
    }

    private void setOrbTouchableTemp(boolean visible) {
        if (orbView == null) return;
        mainHandler.post(() -> {
            try {
                if (orbView != null) orbView.setVisibility(visible ? View.VISIBLE : View.INVISIBLE);
            } catch (Exception ignored) {}
        });
    }

    public boolean performTap(float x, float y, long durationMs) {
        return performSmartTap(x, y, durationMs, "");
    }

    public boolean performSmartTap(float x, float y, long durationMs, String fallbackText) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        float tapX = x;
        float tapY = y;
        String expLabel = fallbackText == null ? "" : fallbackText.trim();

        // Live Re-Aim & Ad-Shield (< 5ms): if keyboard resize or an ad shifted the button, re-aim to its live center
        if (!expLabel.isEmpty()) {
            float[] reaimed = reaimTargetAndCheckAd(tapX, tapY, expLabel);
            if (reaimed != null) {
                if (reaimed[0] < 0f) {
                    // An unexpected ad banner slid directly over the intended coordinate; refuse mis-tap!
                    return false;
                }
                tapX = reaimed[0];
                tapY = reaimed[1];
            }
        }

        boolean orbWasVisible = orbView != null && orbView.getVisibility() == View.VISIBLE;
        if (orbWasVisible) {
            setOrbTouchableTemp(false);
            try { Thread.sleep(24L); } catch (InterruptedException ignored) {}
        }
        final boolean[] completed = { false };
        final boolean[] finished = { false };
        final Object lock = new Object();
        try {
            Path path = new Path();
            path.moveTo(tapX, tapY);
            GestureDescription.StrokeDescription stroke =
                new GestureDescription.StrokeDescription(path, 0, Math.max(40, durationMs));
            boolean dispatched = dispatchGesture(
                new GestureDescription.Builder().addStroke(stroke).build(),
                new GestureResultCallback() {
                    @Override
                    public void onCompleted(GestureDescription gestureDescription) {
                        synchronized (lock) {
                            completed[0] = true;
                            finished[0] = true;
                            lock.notifyAll();
                        }
                    }
                    @Override
                    public void onCancelled(GestureDescription gestureDescription) {
                        synchronized (lock) {
                            completed[0] = false;
                            finished[0] = true;
                            lock.notifyAll();
                        }
                    }
                },
                mainHandler
            );
            if (dispatched) {
                synchronized (lock) {
                    long deadline = System.currentTimeMillis() + Math.max(420L, durationMs + 320L);
                    while (!finished[0]) {
                        long rem = deadline - System.currentTimeMillis();
                        if (rem <= 0) break;
                        try { lock.wait(rem); } catch (InterruptedException ignored) { break; }
                    }
                }
            }
            if (!dispatched || (finished[0] && !completed[0])) {
                if (performAccessibilityClickFallback(tapX, tapY, expLabel)) {
                    return true;
                }
            }
            return dispatched && (!finished[0] || completed[0]);
        } finally {
            if (orbWasVisible) setOrbTouchableTemp(true);
        }
    }

    private boolean isAdLabel(String s) {
        if (s == null || s.isEmpty()) return false;
        String low = s.toLowerCase();
        return low.contains("广告") || low.contains("推广") || low.contains("立即下载") || low.contains("打开第三方应用") || low.contains("sponsored");
    }

    private float[] reaimTargetAndCheckAd(float x, float y, String expectedLabel) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return null;
        try {
            String expLow = expectedLabel.toLowerCase();
            boolean userWantsAd = isAdLabel(expLow) || expLow.contains("跳过");
            AccessibilityNodeInfo atPt = findClickableAtPoint(root, Math.round(x), Math.round(y), 0);
            if (atPt != null) {
                try {
                    String ptLbl = extractNodeOwnOrSubLabel(atPt).toLowerCase();
                    if (!ptLbl.isEmpty()) {
                        if (ptLbl.equals(expLow) || ptLbl.contains(expLow) || expLow.contains(ptLbl)) {
                            return null; // Still right on target
                        }
                        if (!userWantsAd && isAdLabel(ptLbl)) {
                            // Try to re-aim to the real button first; if gone, abort tap to prevent ad mis-tap
                            float[] moved = findBestMatchingNodeCenter(root, expectedLabel, x, y);
                            return moved != null ? moved : new float[] { -1f, -1f };
                        }
                    }
                } finally {
                    if (atPt != root) atPt.recycle();
                }
            }
            // Only re-aim short distinct button labels (e.g., "发布", "发送", "发表", "确定", "搜索")
            if (expectedLabel.length() <= 14) {
                return findBestMatchingNodeCenter(root, expectedLabel, x, y);
            }
        } catch (Exception ignored) {
        } finally {
            root.recycle();
        }
        return null;
    }

    private String extractNodeOwnOrSubLabel(AccessibilityNodeInfo node) {
        if (node == null) return "";
        CharSequence t = node.getText();
        CharSequence d = node.getContentDescription();
        if (t != null && t.length() > 0) return t.toString().trim();
        if (d != null && d.length() > 0) return d.toString().trim();
        return collectSubtreeLabel(node, 0, 48);
    }

    private float[] findBestMatchingNodeCenter(AccessibilityNodeInfo root, String expectedLabel, float origX, float origY) {
        try {
            List<AccessibilityNodeInfo> hits = root.findAccessibilityNodeInfosByText(expectedLabel);
            if (hits == null || hits.isEmpty()) return null;
            DisplayMetrics dm = getResources().getDisplayMetrics();
            int sw = dm.widthPixels;
            int sh = dm.heightPixels;
            float bestX = -1f, bestY = -1f;
            double bestScore = Double.MAX_VALUE;
            for (AccessibilityNodeInfo n : hits) {
                if (n == null || !n.isVisibleToUser()) continue;
                String lbl = extractNodeOwnOrSubLabel(n).trim();
                boolean exact = lbl.equalsIgnoreCase(expectedLabel);
                Rect r = new Rect();
                n.getBoundsInScreen(r);
                if (r.right <= 0 || r.left >= sw || r.bottom <= 0 || r.top >= sh) continue;
                int cx = (Math.max(0, r.left) + Math.min(sw, r.right)) / 2;
                int cy = (Math.max(0, r.top) + Math.min(sh, r.bottom)) / 2;
                double dist = Math.hypot(cx - origX, cy - origY);
                double score = dist + (exact ? 0.0 : 400.0);
                if (score < bestScore) {
                    bestScore = score;
                    bestX = cx;
                    bestY = cy;
                }
            }
            if (bestX >= 0f && bestY >= 0f) {
                return new float[] { bestX, bestY };
            }
        } catch (Exception ignored) {}
        return null;
    }

    private boolean performAccessibilityClickFallback(float x, float y, String fallbackText) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            if (fallbackText != null && !fallbackText.trim().isEmpty()) {
                List<AccessibilityNodeInfo> byText = root.findAccessibilityNodeInfosByText(fallbackText.trim());
                if (byText != null) {
                    for (AccessibilityNodeInfo n : byText) {
                        AccessibilityNodeInfo cur = n;
                        for (int up = 0; up < 4 && cur != null; up++) {
                            if (cur.isClickable() && cur.isVisibleToUser()) {
                                boolean ok = cur.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                                if (ok) return true;
                            }
                            cur = cur.getParent();
                        }
                    }
                }
            }
            AccessibilityNodeInfo hit = findClickableAtPoint(root, Math.round(x), Math.round(y), 0);
            if (hit != null) {
                boolean ok = hit.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                if (hit != root) hit.recycle();
                return ok;
            }
        } catch (Exception ignored) {
        } finally {
            root.recycle();
        }
        return false;
    }

    private AccessibilityNodeInfo findClickableAtPoint(AccessibilityNodeInfo node, int x, int y, int depth) {
        if (node == null || depth > 24 || !node.isVisibleToUser()) return null;
        Rect r = new Rect();
        node.getBoundsInScreen(r);
        if (!r.contains(x, y)) return null;
        AccessibilityNodeInfo best = null;
        int count = node.getChildCount();
        for (int i = count - 1; i >= 0; i--) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo sub = findClickableAtPoint(child, x, y, depth + 1);
                if (sub != null) {
                    if (sub != child) child.recycle();
                    best = sub;
                    break;
                }
                child.recycle();
            }
        }
        if (best != null) return best;
        return node.isClickable() ? AccessibilityNodeInfo.obtain(node) : null;
    }

    public boolean performSwipe(float x1, float y1, float x2, float y2, long durationMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        boolean orbWasVisible = orbView != null && orbView.getVisibility() == View.VISIBLE;
        if (orbWasVisible) {
            setOrbTouchableTemp(false);
            try { Thread.sleep(20L); } catch (InterruptedException ignored) {}
        }
        final boolean[] finished = { false };
        final Object lock = new Object();
        try {
            Path path = new Path();
            path.moveTo(x1, y1);
            path.lineTo(x2, y2);
            GestureDescription.StrokeDescription stroke =
                new GestureDescription.StrokeDescription(path, 0, Math.max(120, durationMs));
            boolean ok = dispatchGesture(
                new GestureDescription.Builder().addStroke(stroke).build(),
                new GestureResultCallback() {
                    @Override
                    public void onCompleted(GestureDescription gestureDescription) {
                        synchronized (lock) { finished[0] = true; lock.notifyAll(); }
                    }
                    @Override
                    public void onCancelled(GestureDescription gestureDescription) {
                        synchronized (lock) { finished[0] = true; lock.notifyAll(); }
                    }
                },
                mainHandler
            );
            if (ok) {
                synchronized (lock) {
                    long deadline = System.currentTimeMillis() + Math.max(450L, durationMs + 280L);
                    while (!finished[0]) {
                        long rem = deadline - System.currentTimeMillis();
                        if (rem <= 0) break;
                        try { lock.wait(rem); } catch (InterruptedException ignored) { break; }
                    }
                }
            }
            return ok;
        } finally {
            if (orbWasVisible) setOrbTouchableTemp(true);
        }
    }

    public boolean performCopyText(String text) {
        if (text == null) return false;
        final String payload = text;
        final boolean[] ok = { false };
        final Object lock = new Object();
        mainHandler.post(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("zbot", payload));
                    ok[0] = true;
                }
            } catch (Exception ignored) {}
            synchronized (lock) { lock.notifyAll(); }
        });
        synchronized (lock) {
            try { lock.wait(800); } catch (InterruptedException ignored) {}
        }
        return ok[0];
    }

    public boolean performPressEnter() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        boolean ok = false;
        try {
            AccessibilityNodeInfo target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (target == null) target = findFirstEditable(root);
            if (target != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    ok = target.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
                }
                if (target != root) target.recycle();
            }
        } finally {
            root.recycle();
        }
        return ok;
    }

    public boolean performPasteText(float x, float y) {
        if (x > 0f && y > 0f) {
            performTap(x, y, 60L);
            try { Thread.sleep(280L); } catch (InterruptedException ignored) {}
        }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        boolean ok = false;
        try {
            AccessibilityNodeInfo target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (target == null) target = findNearestEditable(root, x, y);
            if (target == null) target = findFirstEditable(root);
            if (target != null) {
                target.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
                ok = target.performAction(AccessibilityNodeInfo.ACTION_PASTE);
                if (target != root) target.recycle();
            }
        } finally {
            root.recycle();
        }
        return ok;
    }

    public boolean performTypeText(String text) {
        return performTypeText(text, 0f, 0f, false);
    }

    public boolean performTypeText(String text, float x, float y, boolean submit) {
        String safeText = text == null ? "" : text;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        AccessibilityNodeInfo target = null;
        boolean needTap = x > 0f && y > 0f;
        if (root != null) {
            AccessibilityNodeInfo curFocus = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (curFocus != null && curFocus.isEditable()) {
                Rect fr = new Rect();
                curFocus.getBoundsInScreen(fr);
                if (!needTap || fr.contains(Math.round(x), Math.round(y))) {
                    target = curFocus;
                    needTap = false;
                } else {
                    curFocus.recycle();
                }
            }
            if (needTap) {
                root.recycle();
                root = null;
            }
        }

        if (needTap) {
            performSmartTap(x, y, 50L, "");
            // Adaptive focus wait: proceed as soon as input gains focus (max 320ms)
            for (int i = 0; i < 6; i++) {
                try { Thread.sleep(55L); } catch (InterruptedException ignored) {}
                AccessibilityNodeInfo r2 = getRootInActiveWindow();
                if (r2 != null) {
                    AccessibilityNodeInfo f2 = r2.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
                    if (f2 != null && f2.isEditable()) {
                        root = r2;
                        target = f2;
                        break;
                    }
                    if (f2 != null) f2.recycle();
                    if (i == 5) root = r2;
                    else r2.recycle();
                }
            }
        }

        if (root == null) root = getRootInActiveWindow();
        if (root == null) return false;
        if (target == null) target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (target == null && x > 0f && y > 0f) target = findNearestEditable(root, x, y);
        if (target == null) target = findFirstEditable(root);
        boolean ok = false;
        if (target != null) {
            target.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, safeText);
            ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
            // Verify custom Chinese rich editors / WebViews / Compose actually accepted ACTION_SET_TEXT
            if (ok && !safeText.isEmpty()) {
                try {
                    Thread.sleep(60L);
                    target.refresh();
                    CharSequence after = target.getText();
                    String afterStr = after != null ? after.toString() : "";
                    String probe = safeText.length() > 6 ? safeText.substring(0, 6) : safeText;
                    if (!afterStr.contains(probe)) {
                        ok = false;
                    }
                } catch (Exception ignored) {}
            }
            if (!ok && performCopyText(safeText)) {
                // Select existing content if any, then paste reliably
                try {
                    CharSequence existing = target.getText();
                    if (existing != null && existing.length() > 0) {
                        Bundle sel = new Bundle();
                        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, 0);
                        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, existing.length());
                        target.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel);
                    }
                } catch (Exception ignored) {}
                ok = target.performAction(AccessibilityNodeInfo.ACTION_PASTE);
            }
            if (submit && ok) {
                try { Thread.sleep(110L); } catch (InterruptedException ignored) {}
                boolean submitted = false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    submitted = target.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
                }
                if (!submitted) {
                    performAccessibilityClickFallback(0f, 0f, "搜索");
                }
            }
            if (target != root) target.recycle();
        } else if (performCopyText(safeText) && x > 0f && y > 0f) {
            // Tier 3: custom WebView / Canvas / Flutter input where node is not flagged isEditable()
            AccessibilityNodeInfo ptNode = findClickableAtPoint(root, Math.round(x), Math.round(y), 0);
            if (ptNode != null) {
                ptNode.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
                ok = ptNode.performAction(AccessibilityNodeInfo.ACTION_PASTE);
                if (ptNode != root) ptNode.recycle();
            }
            if (!ok) {
                performSmartTap(x, y, 540L, "");
                try { Thread.sleep(260L); } catch (InterruptedException ignored) {}
                ok = performAccessibilityClickFallback(0f, 0f, "粘贴")
                    || performAccessibilityClickFallback(0f, 0f, "Paste");
            }
        }
        root.recycle();
        return ok;
    }

    private AccessibilityNodeInfo findNearestEditable(AccessibilityNodeInfo root, float x, float y) {
        List<AccessibilityNodeInfo> all = new ArrayList<>();
        collectEditables(root, all, 0);
        AccessibilityNodeInfo best = null;
        double bestDist = Double.MAX_VALUE;
        for (AccessibilityNodeInfo n : all) {
            Rect r = new Rect();
            n.getBoundsInScreen(r);
            double d = Math.hypot(r.centerX() - x, r.centerY() - y);
            if (d < bestDist) {
                if (best != null) best.recycle();
                best = n;
                bestDist = d;
            } else {
                n.recycle();
            }
        }
        return best;
    }

    private void collectEditables(AccessibilityNodeInfo node, List<AccessibilityNodeInfo> out, int depth) {
        if (node == null || depth > 24 || out.size() >= 16) return;
        try {
            if (!node.isVisibleToUser()) return;
            if (node.isEditable()) {
                out.add(AccessibilityNodeInfo.obtain(node));
            }
            int count = node.getChildCount();
            for (int i = 0; i < count; i++) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child != null) {
                    collectEditables(child, out, depth + 1);
                    child.recycle();
                }
            }
        } catch (Exception ignored) {}
    }

    private AccessibilityNodeInfo findFirstEditable(AccessibilityNodeInfo node) {
        if (node == null) return null;
        if (node.isEditable() && node.isVisibleToUser()) return node;
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo found = findFirstEditable(child);
                if (found != null) {
                    if (found != child) child.recycle();
                    return found;
                }
                child.recycle();
            }
        }
        return null;
    }

    public JSONArray listInstalledApps() {
        long now = System.currentTimeMillis();
        if (cachedInstalledApps != null && (now - cachedInstalledAppsAt) < 60000L) {
            return cachedInstalledApps;
        }
        JSONArray out = new JSONArray();
        try {
            PackageManager pm = getPackageManager();
            Intent launcher = new Intent(Intent.ACTION_MAIN, null);
            launcher.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> apps = pm.queryIntentActivities(launcher, 0);
            Set<String> seen = new HashSet<>();
            for (ResolveInfo info : apps) {
                if (info == null || info.activityInfo == null) continue;
                String pkg = info.activityInfo.packageName;
                if (pkg == null || pkg.isEmpty() || !seen.add(pkg)) continue;
                CharSequence labelCs = info.loadLabel(pm);
                String label = labelCs != null ? labelCs.toString().trim() : "";
                if (label.isEmpty()) continue;
                JSONObject item = new JSONObject();
                item.put("label", label);
                item.put("pkg", pkg);
                out.put(item);
            }
            cachedInstalledApps = out;
            cachedInstalledAppsAt = now;
        } catch (Exception ignored) {}
        return out;
    }

    public boolean openAppByNameOrPkg(String query) {
        return openAppWithResult(query).optBoolean("ok", false);
    }

    public JSONObject openAppWithResult(String query) {
        JSONObject res = new JSONObject();
        try { res.put("ok", false); res.put("pkg", ""); res.put("label", ""); } catch (Exception ignored) {}
        if (query == null || query.trim().isEmpty()) return res;
        String rawTrim = query.trim();
        String q = rawTrim.toLowerCase();
        PackageManager pm = getPackageManager();
        // 1. Direct package name match
        Intent direct = pm.getLaunchIntentForPackage(rawTrim);
        if (direct != null) {
            direct.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(direct);
            try { res.put("ok", true); res.put("pkg", rawTrim); res.put("label", rawTrim); } catch (Exception ignored) {}
            return res;
        }
        // 2. System category intents (Calendar / Clock work across all Android OEMs)
        try {
            if (q.contains("日历") || q.contains("calendar")) {
                Intent cal = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CALENDAR);
                cal.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(cal);
                res.put("ok", true); res.put("pkg", "calendar"); res.put("label", "日历");
                return res;
            }
            if (q.contains("闹钟") || q.contains("时钟") || q.contains("钟表") || q.contains("clock") || q.contains("alarm")) {
                Intent clk = new Intent(AlarmClock.ACTION_SHOW_ALARMS);
                clk.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(clk);
                res.put("ok", true); res.put("pkg", "clock"); res.put("label", "闹钟");
                return res;
            }
        } catch (Exception ignored) {}
        // 3. Exact specificity-ordered Chinese app aliases (strictly separates 微信 vs 企业微信 vs 微信读书, QQ vs QQ音乐/QQ邮箱/QQ浏览器)
        String aliasPkg = mapCommonAppAlias(q);
        if (aliasPkg != null) {
            Intent aliasIntent = pm.getLaunchIntentForPackage(aliasPkg);
            if (aliasIntent != null) {
                aliasIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(aliasIntent);
                try { res.put("ok", true); res.put("pkg", aliasPkg); res.put("label", rawTrim); } catch (Exception ignored) {}
                return res;
            }
        }
        // 4. Scored launcher scan — exact match ALWAYS beats substring, and lookalike sibling apps are blocked
        Intent launcher = new Intent(Intent.ACTION_MAIN, null);
        launcher.addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(launcher, 0);
        ResolveInfo bestInfo = null;
        String bestLabel = "";
        int bestScore = Integer.MIN_VALUE;
        boolean wantEnterprise = q.contains("企业") || q.contains("wework") || q.contains("wecom");
        boolean wantWeread = q.contains("读书") || q.contains("阅读");
        boolean wantQqChild = q.contains("音乐") || q.contains("邮箱") || q.contains("浏览器") || q.contains("空间") || q.contains("安全");
        boolean wantLite = q.contains("极速");
        for (ResolveInfo info : apps) {
            CharSequence labelCs = info.loadLabel(pm);
            String labelOrig = labelCs != null ? labelCs.toString().trim() : "";
            String label = labelOrig.toLowerCase();
            String pkg = info.activityInfo.packageName.toLowerCase();
            if (label.isEmpty()) continue;

            // Block lookalike confusion: never launch 企业微信/微信读书 for 微信, never launch QQ音乐/QQ邮箱/QQ浏览器 for QQ
            if (!wantEnterprise && (pkg.equals("com.tencent.wework") || label.contains("企业微信"))) continue;
            if (!wantWeread && (pkg.equals("com.tencent.weread") || label.contains("微信读书"))) continue;
            if (!wantQqChild && (pkg.equals("com.tencent.qqmusic") || pkg.equals("com.tencent.androidqqmail") || pkg.equals("com.tencent.mtt") || pkg.equals("com.qzone"))) continue;
            if (!wantLite && label.contains("极速版")) continue;

            int score = Integer.MIN_VALUE;
            if (label.equals(q)) {
                score = 1000;
            } else if (pkg.equals(q)) {
                score = 950;
            } else if (label.startsWith(q)) {
                score = 700 - (label.length() - q.length()) * 15;
            } else if (label.contains(q)) {
                score = 450 - (label.length() - q.length()) * 20;
            } else if (q.length() >= 2 && label.length() >= 2 && q.contains(label)) {
                score = 300 - (q.length() - label.length()) * 15;
            } else if (q.length() >= 4 && pkg.contains(q)) {
                score = 200;
            }
            if (score > bestScore) {
                bestScore = score;
                bestInfo = info;
                bestLabel = labelOrig;
            }
        }
        if (bestInfo != null && bestScore > 0) {
            String chosenPkg = bestInfo.activityInfo.packageName;
            Intent launch = pm.getLaunchIntentForPackage(chosenPkg);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(launch);
                try { res.put("ok", true); res.put("pkg", chosenPkg); res.put("label", bestLabel); } catch (Exception ignored) {}
                return res;
            }
        }
        return res;
    }

    private String mapCommonAppAlias(String q) {
        // Strict specificity order: sibling/derivative apps MUST be checked BEFORE parent names
        if (q.contains("企业微信") || q.contains("wework") || q.contains("wecom")) return "com.tencent.wework";
        if (q.contains("微信读书") || q.contains("weread")) return "com.tencent.weread";
        if (q.contains("微信") || q.contains("wechat")) return "com.tencent.mm";
        if (q.contains("qq音乐")) return "com.tencent.qqmusic";
        if (q.contains("qq邮箱")) return "com.tencent.androidqqmail";
        if (q.contains("qq浏览器")) return "com.tencent.mtt";
        if (q.contains("qq空间")) return "com.qzone";
        if (q.equals("tim") || q.contains("腾讯tim")) return "com.tencent.tim";
        if (q.equals("qq") || q.contains("手机qq") || q.contains("腾讯qq") || q.contains("qq")) return "com.tencent.mobileqq";
        if (q.contains("小红书")) return "com.xingin.xhs";
        if (q.contains("抖音极速")) return "com.ss.android.ugc.aweme.lite";
        if (q.contains("抖音") || q.contains("douyin")) return "com.ss.android.ugc.aweme";
        if (q.contains("快手极速")) return "com.kuaishou.nebula";
        if (q.contains("快手")) return "com.smile.gifmaker";
        if (q.contains("b站") || q.contains("哔哩") || q.contains("bilibili")) return "tv.danmaku.bili";
        if (q.contains("知乎")) return "com.zhihu.android";
        if (q.contains("微博")) return "com.sina.weibo";
        if (q.contains("豆瓣")) return "com.douban.frodo";
        if (q.contains("淘宝")) return "com.taobao.taobao";
        if (q.contains("闲鱼")) return "com.taobao.idlefish";
        if (q.contains("京东")) return "com.jingdong.app.mall";
        if (q.contains("拼多多")) return "com.xunmeng.pinduoduo";
        if (q.contains("得物")) return "com.shizhuang.duapp";
        if (q.contains("支付宝")) return "com.eg.android.AlipayGphone";
        if (q.contains("高德")) return "com.autonavi.minimap";
        if (q.contains("百度地图")) return "com.baidu.BaiduMap";
        if (q.contains("12306") || q.contains("铁路")) return "com.MobileTicket";
        if (q.contains("携程")) return "ctrip.android.view";
        if (q.contains("滴滴")) return "com.sdu.didi.psnger";
        if (q.contains("美团外卖")) return "com.sankuai.meituan.takeoutnew";
        if (q.contains("美团")) return "com.sankuai.meituan";
        if (q.contains("大众点评") || q.contains("点评")) return "com.dianping.v1";
        if (q.contains("饿了么")) return "me.ele";
        if (q.contains("盒马")) return "com.wudaokou.hippo";
        if (q.contains("瑞幸")) return "com.lucky.luckyclient";
        if (q.contains("飞书")) return "com.ss.android.lark";
        if (q.contains("钉钉")) return "com.alibaba.android.rimet";
        if (q.contains("网易云")) return "com.netease.cloudmusic";
        if (q.contains("喜马拉雅")) return "com.ximalaya.ting.android";
        if (q.contains("腾讯视频")) return "com.tencent.qqlive";
        if (q.contains("爱奇艺")) return "com.qiyi.video";
        if (q.contains("优酷")) return "com.youku.phone";
        if (q.contains("夸克")) return "com.quark.browser";
        if (q.contains("wps")) return "cn.wps.moffice_eng";
        if (q.contains("notion")) return "notion.id";
        if (q.contains("obsidian")) return "md.obsidian";
        if (q.contains("chrome") || q.contains("谷歌浏览器")) return "com.android.chrome";
        if (q.contains("设置") || q.contains("settings")) return "com.android.settings";
        return null;
    }

    public void bringZoneToFront() {
        try {
            Intent intent = new Intent(this, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            startActivity(intent);
        } catch (Exception ignored) {}
    }

    public void showFloatingOrb(String statusText) {
        mainHandler.post(() -> {
            try {
                if (windowManager == null) {
                    windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
                }
                if (windowManager == null) return;
                String label = "Z · " + (statusText == null || statusText.isEmpty() ? "控屏中（点此停止）" : statusText);
                if (orbView != null) {
                    orbView.setText(label);
                    return;
                }
                float density = getResources().getDisplayMetrics().density;
                TextView tv = new TextView(this);
                tv.setText(label);
                tv.setTextColor(Color.parseColor("#1D1D1F"));
                tv.setTextSize(12.5f);
                int padH = Math.round(14 * density);
                int padV = Math.round(8 * density);
                tv.setPadding(padH, padV, padH, padV);
                GradientDrawable bg = new GradientDrawable();
                bg.setColor(Color.parseColor("#EBFFFFFF"));
                bg.setCornerRadius(999 * density);
                bg.setStroke(Math.round(1 * density), Color.parseColor("#243C3C43"));
                tv.setBackground(bg);
                tv.setElevation(10 * density);

                int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1
                    ? WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;

                WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT
                );
                lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
                lp.x = 0;
                lp.y = Math.round(6 * density);

                tv.setOnTouchListener(new View.OnTouchListener() {
                    private int initX, initY;
                    private float downX, downY;
                    private boolean moved;
                    @Override
                    public boolean onTouch(View v, MotionEvent event) {
                        switch (event.getAction()) {
                            case MotionEvent.ACTION_DOWN:
                                initX = lp.x;
                                initY = lp.y;
                                downX = event.getRawX();
                                downY = event.getRawY();
                                moved = false;
                                return true;
                            case MotionEvent.ACTION_MOVE:
                                float dx = event.getRawX() - downX;
                                float dy = event.getRawY() - downY;
                                if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true;
                                lp.x = initX + Math.round(dx);
                                lp.y = Math.max(0, initY + Math.round(dy));
                                try { windowManager.updateViewLayout(v, lp); } catch (Exception ignored) {}
                                return true;
                            case MotionEvent.ACTION_UP:
                                if (!moved) {
                                    sStopRequested = true;
                                    hideFloatingOrb();
                                    bringZoneToFront();
                                }
                                return true;
                            default:
                                return false;
                        }
                    }
                });

                windowManager.addView(tv, lp);
                orbView = tv;
                orbParams = lp;
            } catch (Exception ignored) {}
        });
    }

    public void hideFloatingOrb() {
        mainHandler.post(() -> {
            if (orbView != null && windowManager != null) {
                try { windowManager.removeView(orbView); } catch (Exception ignored) {}
            }
            orbView = null;
            orbParams = null;
        });
    }
}
