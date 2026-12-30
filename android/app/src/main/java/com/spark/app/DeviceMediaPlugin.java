package com.spark.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Size;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "DeviceMedia",
    permissions = {
        @Permission(
            strings = {
                "android.permission.READ_MEDIA_VIDEO",
                "android.permission.READ_MEDIA_IMAGES"
            },
            alias = "media33"
        ),
        @Permission(
            strings = { Manifest.permission.READ_EXTERNAL_STORAGE },
            alias = "mediaLegacy"
        )
    }
)
public class DeviceMediaPlugin extends Plugin {

    private static final String PERM_READ_MEDIA_VIDEO = "android.permission.READ_MEDIA_VIDEO";
    private static final String PERM_READ_MEDIA_IMAGES = "android.permission.READ_MEDIA_IMAGES";
    private static final String PERM_VISUAL_USER_SELECTED =
        "android.permission.READ_MEDIA_VISUAL_USER_SELECTED";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private boolean isGranted(String permission) {
        return (
            ContextCompat.checkSelfPermission(getContext(), permission) ==
            PackageManager.PERMISSION_GRANTED
        );
    }

    private boolean hasMediaAccess() {
        if (Build.VERSION.SDK_INT >= 34) {
            return (
                isGranted(PERM_READ_MEDIA_VIDEO) ||
                isGranted(PERM_READ_MEDIA_IMAGES) ||
                isGranted(PERM_VISUAL_USER_SELECTED)
            );
        }
        if (Build.VERSION.SDK_INT >= 33) {
            return isGranted(PERM_READ_MEDIA_VIDEO) || isGranted(PERM_READ_MEDIA_IMAGES);
        }
        return isGranted(Manifest.permission.READ_EXTERNAL_STORAGE);
    }

    private boolean canAskMediaPermissionAgain() {
        if (getActivity() == null) return true;
        if (Build.VERSION.SDK_INT >= 33) {
            return (
                ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), PERM_READ_MEDIA_VIDEO) ||
                ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), PERM_READ_MEDIA_IMAGES)
            );
        }
        return ActivityCompat.shouldShowRequestPermissionRationale(
            getActivity(),
            Manifest.permission.READ_EXTERNAL_STORAGE
        );
    }

    @PluginMethod
    public void checkMediaPermission(PluginCall call) {
        JSObject ret = new JSObject();
        boolean granted = hasMediaAccess();
        ret.put("granted", granted);
        ret.put("state", granted ? "granted" : "prompt");
        call.resolve(ret);
    }

    @PluginMethod
    public void requestMediaPermission(PluginCall call) {
        if (hasMediaAccess()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            ret.put("canAskAgain", true);
            ret.put("state", "granted");
            call.resolve(ret);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissionForAlias("media33", call, "mediaPermissionCallback");
        } else {
            requestPermissionForAlias("mediaLegacy", call, "mediaPermissionCallback");
        }
    }

    @PermissionCallback
    private void mediaPermissionCallback(PluginCall call) {
        boolean granted = hasMediaAccess();
        boolean canAskAgain = !granted && canAskMediaPermissionAgain();
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("canAskAgain", canAskAgain);
        ret.put("state", granted ? "granted" : "denied");
        call.resolve(ret);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", getContext().getPackageName(), null)
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
            // Keep UI free of technical errors if settings screen is unavailable
        }
        call.resolve();
    }

    private static final class RawMediaEntry {
        long mediaId;
        String mediaType;
        String contentUri;
        String fileName;
        String mimeType;
        long sizeBytes;
        long durationMs;
        int width;
        int height;
        long dateModified;
    }

    @PluginMethod
    public void listMedia(PluginCall call) {
        if (!hasMediaAccess()) {
            JSObject denied = new JSObject();
            denied.put("granted", false);
            denied.put("items", new JSArray());
            call.resolve(denied);
            return;
        }

        final String filter = call.getString("filter", "all");
        final String search = (call.getString("search", "")).trim().toLowerCase(Locale.US);
        final int limit = Math.max(1, Math.min(200, call.getInt("limit", 90)));
        final int offset = Math.max(0, call.getInt("offset", 0));

        executor.execute(() -> {
            try {
                ContentResolver resolver = getContext().getContentResolver();
                List<RawMediaEntry> collected = new ArrayList<>();

                boolean includeVideos =
                    !"photos".equalsIgnoreCase(filter) &&
                    (Build.VERSION.SDK_INT < 33 ||
                        isGranted(PERM_READ_MEDIA_VIDEO) ||
                        isGranted(PERM_VISUAL_USER_SELECTED));
                boolean includePhotos =
                    !"videos".equalsIgnoreCase(filter) &&
                    (Build.VERSION.SDK_INT < 33 ||
                        isGranted(PERM_READ_MEDIA_IMAGES) ||
                        isGranted(PERM_VISUAL_USER_SELECTED));

                if (includeVideos) {
                    queryMediaCollection(resolver, true, search, collected);
                }
                if (includePhotos) {
                    queryMediaCollection(resolver, false, search, collected);
                }

                Collections.sort(
                    collected,
                    new Comparator<RawMediaEntry>() {
                        @Override
                        public int compare(RawMediaEntry a, RawMediaEntry b) {
                            return Long.compare(b.dateModified, a.dateModified);
                        }
                    }
                );

                int total = collected.size();
                int end = Math.min(total, offset + limit);
                File thumbDir = new File(getContext().getCacheDir(), "spark_thumbs");
                if (!thumbDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    thumbDir.mkdirs();
                }

                JSArray items = new JSArray();
                for (int i = offset; i < end; i++) {
                    RawMediaEntry entry = collected.get(i);
                    String thumbPath = ensureThumbnailFile(resolver, thumbDir, entry);

                    JSObject obj = new JSObject();
                    obj.put("id", (entry.mediaType.equals("video") ? "vid-" : "img-") + entry.mediaId);
                    obj.put("mediaType", entry.mediaType);
                    obj.put("contentUri", entry.contentUri);
                    obj.put("fileName", entry.fileName);
                    obj.put("mimeType", entry.mimeType);
                    obj.put("sizeBytes", entry.sizeBytes);
                    obj.put("durationMs", entry.durationMs);
                    obj.put("width", entry.width);
                    obj.put("height", entry.height);
                    obj.put("dateModified", entry.dateModified);
                    if (thumbPath != null) {
                        obj.put("thumbPath", thumbPath);
                    }
                    items.put(obj);
                }

                JSObject res = new JSObject();
                res.put("granted", true);
                res.put("total", total);
                res.put("hasMore", end < total);
                res.put("items", items);
                call.resolve(res);
            } catch (Exception ex) {
                JSObject res = new JSObject();
                res.put("granted", true);
                res.put("total", 0);
                res.put("hasMore", false);
                res.put("items", new JSArray());
                call.resolve(res);
            }
        });
    }

    private void queryMediaCollection(
        ContentResolver resolver,
        boolean isVideo,
        String search,
        List<RawMediaEntry> out
    ) {
        Uri collection = isVideo
            ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;

        List<String> cols = new ArrayList<>();
        cols.add(MediaStore.MediaColumns._ID);
        cols.add(MediaStore.MediaColumns.DISPLAY_NAME);
        cols.add(MediaStore.MediaColumns.MIME_TYPE);
        cols.add(MediaStore.MediaColumns.SIZE);
        cols.add(MediaStore.MediaColumns.DATE_MODIFIED);
        cols.add(MediaStore.MediaColumns.DATE_ADDED);
        cols.add(MediaStore.MediaColumns.WIDTH);
        cols.add(MediaStore.MediaColumns.HEIGHT);
        if (isVideo) {
            cols.add(MediaStore.Video.VideoColumns.DURATION);
        }

        String sortOrder = MediaStore.MediaColumns.DATE_MODIFIED + " DESC";
        try (
            Cursor cursor = resolver.query(
                collection,
                cols.toArray(new String[0]),
                null,
                null,
                sortOrder
            )
        ) {
            if (cursor == null) return;
            int idCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID);
            int nameCol = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
            int mimeCol = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
            int sizeCol = cursor.getColumnIndex(MediaStore.MediaColumns.SIZE);
            int modCol = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED);
            int addCol = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_ADDED);
            int wCol = cursor.getColumnIndex(MediaStore.MediaColumns.WIDTH);
            int hCol = cursor.getColumnIndex(MediaStore.MediaColumns.HEIGHT);
            int durCol = isVideo ? cursor.getColumnIndex(MediaStore.Video.VideoColumns.DURATION) : -1;

            int scanned = 0;
            while (cursor.moveToNext() && scanned < 450) {
                scanned++;
                long id = cursor.getLong(idCol);
                String name = nameCol >= 0 ? cursor.getString(nameCol) : null;
                if (name == null || name.trim().isEmpty()) {
                    name = (isVideo ? "video_" : "photo_") + id + (isVideo ? ".mp4" : ".jpg");
                }
                if (!search.isEmpty() && !name.toLowerCase(Locale.US).contains(search)) {
                    continue;
                }
                long size = sizeCol >= 0 ? Math.max(0L, cursor.getLong(sizeCol)) : 0L;
                long mod = modCol >= 0 ? cursor.getLong(modCol) : 0L;
                if (mod <= 0 && addCol >= 0) {
                    mod = cursor.getLong(addCol);
                }
                String mime = mimeCol >= 0 ? cursor.getString(mimeCol) : null;
                if (mime == null || mime.trim().isEmpty()) {
                    mime = isVideo ? "video/mp4" : "image/jpeg";
                }

                RawMediaEntry entry = new RawMediaEntry();
                entry.mediaId = id;
                entry.mediaType = isVideo ? "video" : "photo";
                entry.contentUri = ContentUris.withAppendedId(collection, id).toString();
                entry.fileName = name;
                entry.mimeType = mime;
                entry.sizeBytes = size;
                entry.durationMs = durCol >= 0 ? Math.max(0L, cursor.getLong(durCol)) : 0L;
                entry.width = wCol >= 0 ? cursor.getInt(wCol) : 0;
                entry.height = hCol >= 0 ? cursor.getInt(hCol) : 0;
                entry.dateModified = mod;
                out.add(entry);
            }
        } catch (Exception ignored) {
            // Skip inaccessible bucket cleanly
        }
    }

    @SuppressWarnings("deprecation")
    private String ensureThumbnailFile(
        ContentResolver resolver,
        File thumbDir,
        RawMediaEntry entry
    ) {
        String key = (entry.mediaType.equals("video") ? "v_" : "i_") + entry.mediaId + ".jpg";
        File outFile = new File(thumbDir, key);
        if (outFile.exists() && outFile.length() > 100) {
            return outFile.getAbsolutePath();
        }

        Bitmap bmp = null;
        try {
            Uri uri = Uri.parse(entry.contentUri);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                bmp = resolver.loadThumbnail(uri, new Size(320, 420), null);
            } else if ("video".equals(entry.mediaType)) {
                bmp = MediaStore.Video.Thumbnails.getThumbnail(
                    resolver,
                    entry.mediaId,
                    MediaStore.Video.Thumbnails.MINI_KIND,
                    null
                );
            } else {
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = 4;
                bmp = MediaStore.Images.Thumbnails.getThumbnail(
                    resolver,
                    entry.mediaId,
                    MediaStore.Images.Thumbnails.MINI_KIND,
                    opts
                );
            }
        } catch (Exception ignored) {
            bmp = null;
        }

        if (bmp == null) {
            return null;
        }

        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            bmp.compress(Bitmap.CompressFormat.JPEG, 78, fos);
            fos.flush();
            return outFile.getAbsolutePath();
        } catch (Exception ignored) {
            return null;
        } finally {
            bmp.recycle();
        }
    }

    @PluginMethod
    public void resolveMediaFile(PluginCall call) {
        final String contentUriStr = call.getString("contentUri", "");
        final String rawFileName = call.getString("fileName", "spark-media.mp4");
        final String mimeType = call.getString("mimeType", "video/mp4");

        if (contentUriStr == null || contentUriStr.isEmpty()) {
            call.reject("Missing media uri");
            return;
        }

        executor.execute(() -> {
            try {
                File pickDir = new File(getContext().getCacheDir(), "spark_picked");
                if (!pickDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    pickDir.mkdirs();
                }

                // Prune older temp files if cache grows beyond 15 files
                File[] existing = pickDir.listFiles();
                if (existing != null && existing.length > 15) {
                    for (File oldFile : existing) {
                        if (System.currentTimeMillis() - oldFile.lastModified() > 1000L * 60L * 30L) {
                            //noinspection ResultOfMethodCallIgnored
                            oldFile.delete();
                        }
                    }
                }

                String safeName = rawFileName.replaceAll("[^a-zA-Z0-9._-]", "_");
                if (safeName.isEmpty()) {
                    safeName = "media_" + System.currentTimeMillis();
                }
                File destFile = new File(pickDir, System.currentTimeMillis() + "_" + safeName);

                Uri uri = Uri.parse(contentUriStr);
                try (
                    InputStream in = getContext().getContentResolver().openInputStream(uri);
                    FileOutputStream out = new FileOutputStream(destFile)
                ) {
                    if (in == null) {
                        call.reject("Could not read selected file");
                        return;
                    }
                    byte[] buffer = new byte[64 * 1024];
                    int len;
                    while ((len = in.read(buffer)) != -1) {
                        out.write(buffer, 0, len);
                    }
                    out.flush();
                }

                JSObject ret = new JSObject();
                ret.put("filePath", destFile.getAbsolutePath());
                ret.put("sizeBytes", destFile.length());
                ret.put("fileName", rawFileName);
                ret.put("mimeType", mimeType);
                call.resolve(ret);
            } catch (Exception ex) {
                call.reject("Could not read selected file");
            }
        });
    }
}
