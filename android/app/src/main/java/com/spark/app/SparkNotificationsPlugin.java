package com.spark.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "SparkNotifications",
    permissions = {
        @Permission(
            strings = { "android.permission.POST_NOTIFICATIONS" },
            alias = "notifications"
        )
    }
)
public class SparkNotificationsPlugin extends Plugin {

    private static final String CHANNEL_ID = "spark_social_alerts";
    private static final String CHANNEL_NAME = "SPARK Activity & Videos";
    private static final String CHANNEL_DESC = "Likes, comments, reposts, followers, live alerts, and new videos";
    private static final String PERM_POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";
    private static final String EXTRA_PUSH_URL = "spark_push_url";
    private static final String EXTRA_PUSH_ID = "spark_push_id";

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private String pendingLaunchUrl = null;
    private String pendingLaunchId = null;

    @Override
    public void load() {
        ensureNotificationChannel();
        captureIntentExtras(getActivity() != null ? getActivity().getIntent() : null, false);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        captureIntentExtras(intent, true);
    }

    private void captureIntentExtras(Intent intent, boolean notifyNow) {
        if (intent == null) return;
        String url = intent.getStringExtra(EXTRA_PUSH_URL);
        String notifId = intent.getStringExtra(EXTRA_PUSH_ID);
        if (url != null && !url.trim().isEmpty()) {
            pendingLaunchUrl = url.trim();
            pendingLaunchId = notifId != null ? notifId.trim() : "";
            intent.removeExtra(EXTRA_PUSH_URL);
            intent.removeExtra(EXTRA_PUSH_ID);
            if (notifyNow) {
                JSObject data = new JSObject();
                data.put("url", pendingLaunchUrl);
                data.put("notificationId", pendingLaunchId);
                notifyListeners("notificationTap", data, true);
            }
        }
    }

    private boolean hasNotificationPermission() {
        Context ctx = getContext();
        if (ctx == null) return false;
        boolean enabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= 33) {
            boolean granted =
                ContextCompat.checkSelfPermission(ctx, PERM_POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED;
            return granted && enabled;
        }
        return enabled;
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        Context ctx = getContext();
        if (ctx == null) return;
        NotificationManager manager =
            (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        NotificationChannel existing = manager.getNotificationChannel(CHANNEL_ID);
        if (existing != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(CHANNEL_DESC);
        channel.enableLights(true);
        channel.setLightColor(Color.parseColor("#7C3AED"));
        channel.enableVibration(true);
        channel.setShowBadge(true);
        manager.createNotificationChannel(channel);
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject ret = new JSObject();
        boolean granted = hasNotificationPermission();
        ret.put("granted", granted);
        ret.put("state", granted ? "granted" : "prompt");
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        ensureNotificationChannel();
        if (hasNotificationPermission()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            ret.put("state", "granted");
            call.resolve(ret);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissionForAlias("notifications", call, "notificationsPermissionCallback");
        } else {
            boolean enabled = hasNotificationPermission();
            JSObject ret = new JSObject();
            ret.put("granted", enabled);
            ret.put("state", enabled ? "granted" : "denied");
            call.resolve(ret);
        }
    }

    @PermissionCallback
    private void notificationsPermissionCallback(PluginCall call) {
        boolean granted = hasNotificationPermission();
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("state", granted ? "granted" : "denied");
        call.resolve(ret);
    }

    @PluginMethod
    public void getLaunchTarget(PluginCall call) {
        JSObject ret = new JSObject();
        if (pendingLaunchUrl != null && !pendingLaunchUrl.isEmpty()) {
            ret.put("url", pendingLaunchUrl);
            ret.put("notificationId", pendingLaunchId != null ? pendingLaunchId : "");
            pendingLaunchUrl = null;
            pendingLaunchId = null;
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        if (!hasNotificationPermission()) {
            JSObject res = new JSObject();
            res.put("ok", false);
            call.resolve(res);
            return;
        }

        final String rawId = call.getString("id", String.valueOf(System.currentTimeMillis()));
        final String title = call.getString("title", "SPARK");
        final String body = call.getString("body", "");
        final String avatarUrl = call.getString("avatarUrl", "");
        final String imageUrl = call.getString("imageUrl", "");
        final String targetUrl = call.getString("targetUrl", "/notifications");
        final String groupKey = call.getString("groupKey", "spark-social");

        executor.execute(() -> {
            try {
                Context ctx = getContext();
                if (ctx == null) {
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    call.resolve(res);
                    return;
                }
                ensureNotificationChannel();

                Bitmap downloadedAvatar = downloadBitmapSafe(avatarUrl, 192);
                Bitmap circularAvatar =
                    downloadedAvatar != null
                        ? toCircularBitmap(downloadedAvatar, 128)
                        : createInitialAvatarBitmap(title, 128);
                Bitmap coverBitmap = downloadBitmapSafe(imageUrl, 640);

                Intent tapIntent = new Intent(ctx, MainActivity.class);
                tapIntent.addFlags(
                    Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
                );
                tapIntent.putExtra(EXTRA_PUSH_URL, targetUrl);
                tapIntent.putExtra(EXTRA_PUSH_ID, rawId);

                int notifId = Math.abs(rawId.hashCode());
                if (notifId == 0) notifId = (int) (System.currentTimeMillis() & 0x7fffffff);

                int flags =
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                        : PendingIntent.FLAG_UPDATE_CURRENT;
                PendingIntent contentIntent = PendingIntent.getActivity(ctx, notifId, tapIntent, flags);

                NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ID)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setColor(Color.parseColor("#7C3AED"))
                    .setLargeIcon(circularAvatar)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_SOCIAL)
                    .setAutoCancel(true)
                    .setGroup(groupKey)
                    .setContentIntent(contentIntent)
                    .setWhen(System.currentTimeMillis())
                    .setShowWhen(true);

                if (coverBitmap != null) {
                    builder.setStyle(
                        new NotificationCompat.BigPictureStyle()
                            .bigPicture(coverBitmap)
                            .bigLargeIcon(circularAvatar)
                            .setSummaryText(body)
                    );
                } else {
                    builder.setStyle(new NotificationCompat.BigTextStyle().bigText(body));
                }

                NotificationManagerCompat.from(ctx).notify(notifId, builder.build());

                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception ex) {
                JSObject res = new JSObject();
                res.put("ok", false);
                call.resolve(res);
            }
        });
    }

    private static Bitmap downloadBitmapSafe(String rawUrl, int maxSizePx) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return null;
        HttpURLConnection conn = null;
        try {
            URL parsed = new URL(rawUrl.trim());
            String proto = parsed.getProtocol();
            String host = parsed.getHost();
            if (!"https".equalsIgnoreCase(proto) && !"http".equalsIgnoreCase(proto)) {
                return null;
            }
            if (
                host == null ||
                host.isEmpty() ||
                "localhost".equalsIgnoreCase(host) ||
                host.startsWith("127.")
            ) {
                return null;
            }

            conn = (HttpURLConnection) parsed.openConnection();
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(3000);
            conn.setInstanceFollowRedirects(true);
            conn.connect();
            if (conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                return null;
            }

            byte[] bytes;
            try (InputStream in = conn.getInputStream()) {
                java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int read;
                int total = 0;
                while ((read = in.read(buf)) != -1) {
                    total += read;
                    if (total > 2 * 1024 * 1024) return null;
                    baos.write(buf, 0, read);
                }
                bytes = baos.toByteArray();
            }

            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
            int sample = 1;
            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            while (maxDim / sample > maxSizePx * 2) {
                sample *= 2;
            }

            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = Math.max(1, sample);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, decodeOpts);
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static Bitmap toCircularBitmap(Bitmap source, int targetPx) {
        int minSide = Math.max(1, Math.min(source.getWidth(), source.getHeight()));
        int xOffset = (source.getWidth() - minSide) / 2;
        int yOffset = (source.getHeight() - minSide) / 2;
        Bitmap square = Bitmap.createBitmap(source, xOffset, yOffset, minSide, minSide);
        Bitmap scaled = Bitmap.createScaledBitmap(square, targetPx, targetPx, true);
        if (square != source && square != scaled) square.recycle();

        Bitmap output = Bitmap.createBitmap(targetPx, targetPx, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(output);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        Rect rect = new Rect(0, 0, targetPx, targetPx);
        float radius = targetPx / 2f;

        canvas.drawARGB(0, 0, 0, 0);
        paint.setColor(Color.WHITE);
        canvas.drawCircle(radius, radius, radius, paint);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        canvas.drawBitmap(scaled, rect, rect, paint);
        if (scaled != source) scaled.recycle();
        return output;
    }

    private static Bitmap createInitialAvatarBitmap(String title, int sizePx) {
        Bitmap output = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(output);

        Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgPaint.setColor(Color.parseColor("#06B6D4"));
        canvas.drawCircle(sizePx / 2f, sizePx / 2f, sizePx / 2f, bgPaint);

        String clean = title != null ? title.replaceAll("^[^A-Za-z0-9]+", "").trim() : "";
        String letter = !clean.isEmpty() ? clean.substring(0, 1).toUpperCase() : "S";

        Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        textPaint.setColor(Color.WHITE);
        textPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        textPaint.setTextSize(sizePx * 0.48f);
        textPaint.setTextAlign(Paint.Align.CENTER);

        Paint.FontMetrics fm = textPaint.getFontMetrics();
        float y = sizePx / 2f - (fm.ascent + fm.descent) / 2f;
        canvas.drawText(letter, sizePx / 2f, y, textPaint);
        return output;
    }
}
