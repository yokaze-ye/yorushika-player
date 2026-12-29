package com.yorushika.player;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/** Android 第一版的最小原生能力：系统文件选择器（复制到应用私有音乐目录）与受限制的外链打开。 */
@CapacitorPlugin(name = "YoruMobile")
public class YoruMobilePlugin extends Plugin {

    @PluginMethod
    public void pickAudioFiles(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("audio/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(call, intent, "pickAudioResult");
    }

    @ActivityCallback
    private void pickAudioResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        try {
            if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                JSObject ret = new JSObject();
                ret.put("paths", new JSArray());
                call.resolve(ret);
                return;
            }
            Intent data = result.getData();
            List<Uri> uris = new ArrayList<>();
            if (data.getClipData() != null) {
                for (int i = 0; i < data.getClipData().getItemCount(); i++) {
                    Uri uri = data.getClipData().getItemAt(i).getUri();
                    if (uri != null) uris.add(uri);
                }
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
            final Activity activity = getActivity();
            new Thread(() -> {
                JSArray paths = new JSArray();
                try {
                    File musicDir = new File(activity.getFilesDir(), "music");
                    if (!musicDir.exists()) musicDir.mkdirs();
                    for (Uri uri : uris) {
                        String name = queryDisplayName(activity, uri);
                        if (name == null || name.isEmpty()) name = "audio-" + System.currentTimeMillis();
                        String safe = name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1F]", "_");
                        if (safe.length() > 180) {
                            int dot = safe.lastIndexOf('.');
                            safe = dot > 0
                                ? safe.substring(0, Math.min(dot, 160)) + safe.substring(dot)
                                : safe.substring(0, 160);
                        }
                        File out = new File(musicDir, safe);
                        try (InputStream in = activity.getContentResolver().openInputStream(uri);
                             FileOutputStream fos = new FileOutputStream(out)) {
                            if (in == null) continue;
                            byte[] buf = new byte[64 * 1024];
                            int n;
                            while ((n = in.read(buf)) > 0) fos.write(buf, 0, n);
                        } catch (Exception e) {
                            continue;
                        }
                        paths.put(out.getAbsolutePath());
                    }
                } catch (Exception e) {
                    // 单个文件失败不影响其它已复制的文件
                } finally {
                    JSObject ret = new JSObject();
                    ret.put("paths", paths);
                    activity.runOnUiThread(() -> call.resolve(ret));
                }
            }).start();
        } catch (Exception e) {
            call.reject("pick failed: " + e.getMessage());
        }
    }

    private static String queryDisplayName(Activity activity, Uri uri) {
        try (Cursor c = activity.getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return c.getString(idx);
            }
        } catch (Exception e) {
            // fallback below
        }
        String last = uri.getLastPathSegment();
        if (last == null) return null;
        int slash = last.lastIndexOf('/');
        return slash >= 0 ? last.substring(slash + 1) : last;
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        try {
            Uri uri = Uri.parse(url);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            boolean https = "https".equalsIgnoreCase(scheme);
            boolean allowedHost = host != null && (
                host.equals("bilibili.com") || host.endsWith(".bilibili.com") ||
                host.equals("github.com") || host.endsWith(".github.com")
            );
            if (!https || !allowedHost) {
                call.reject("blocked url");
                return;
            }
            Intent view = new Intent(Intent.ACTION_VIEW, uri);
            view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(view);
            call.resolve();
        } catch (Exception e) {
            call.reject("open failed: " + e.getMessage());
        }
    }
}
