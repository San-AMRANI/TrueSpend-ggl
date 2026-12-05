package com.truespend.app.updater;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.text.TextUtils;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final String UPDATES_DIR = "updates";
    private static final String APK_FILENAME = "TrueSpend-update.apk";
    private static final ExecutorService DOWNLOAD_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean DOWNLOAD_IN_PROGRESS = new AtomicBoolean(false);

    private static final OkHttpClient HTTP_CLIENT = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build();

    @PluginMethod
    public void getInstalledAppInfo(PluginCall call) {
        try {
            Context context = getContext();
            PackageInfo info = getCurrentPackageInfo(context);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;

            JSObject result = new JSObject();
            result.put("packageName", context.getPackageName());
            result.put("versionName", info.versionName != null ? info.versionName : "1.0.0");
            result.put("versionCode", versionCode);
            result.put("canInstallPackages", canInstallPackagesInternal(context));
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Unable to read installed app version: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void canInstallPackages(PluginCall call) {
        JSObject result = new JSObject();
        result.put("allowed", canInstallPackagesInternal(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        try {
            Context context = getContext();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Unable to open install permission settings: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        String apkUrl = call.getString("apkUrl", "").trim();
        if (TextUtils.isEmpty(apkUrl) || !apkUrl.startsWith("https://")) {
            call.reject("A valid HTTPS APK download URL is required.");
            return;
        }

        Context context = getContext().getApplicationContext();
        if (!canInstallPackagesInternal(context)) {
            JSObject permResult = new JSObject();
            permResult.put("status", "PERMISSION_REQUIRED");
            call.resolve(permResult);
            return;
        }

        if (!DOWNLOAD_IN_PROGRESS.compareAndSet(false, true)) {
            call.reject("An update download is already in progress.");
            return;
        }

        DOWNLOAD_EXECUTOR.execute(() -> {
            File partFile = null;
            try {
                emitProgress("starting", 0, 0, -1);

                File updatesDir = new File(context.getCacheDir(), UPDATES_DIR);
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    throw new IllegalStateException("Could not create local updates cache folder.");
                }

                File finalApk = new File(updatesDir, APK_FILENAME);
                partFile = new File(updatesDir, APK_FILENAME + ".part");
                if (partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }

                Request request = new Request.Builder()
                    .url(apkUrl)
                    .header("Accept", "application/vnd.android.package-archive, application/octet-stream, */*")
                    .header("User-Agent", "TrueSpend-Android-Updater")
                    .build();

                try (Response response = HTTP_CLIENT.newCall(request).execute()) {
                    if (!response.isSuccessful()) {
                        throw new IllegalStateException("Download failed with HTTP " + response.code());
                    }
                    ResponseBody body = response.body();
                    if (body == null) {
                        throw new IllegalStateException("Empty APK download response.");
                    }

                    long totalBytes = body.contentLength();
                    long downloadedBytes = 0;
                    int lastPercent = -1;
                    long lastEmitMs = 0;

                    try (InputStream in = body.byteStream();
                         FileOutputStream out = new FileOutputStream(partFile)) {
                        byte[] buffer = new byte[16 * 1024];
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            out.write(buffer, 0, read);
                            downloadedBytes += read;

                            long now = System.currentTimeMillis();
                            int percent = totalBytes > 0
                                ? (int) Math.min(99, Math.round((downloadedBytes * 100.0) / totalBytes))
                                : -1;

                            if (now - lastEmitMs >= 150 || (percent >= 0 && percent - lastPercent >= 2)) {
                                lastEmitMs = now;
                                lastPercent = percent;
                                emitProgress("downloading", percent, downloadedBytes, totalBytes);
                            }
                        }
                        out.flush();
                    }

                    if (downloadedBytes < 100_000) {
                        throw new IllegalStateException("Downloaded file is too small to be a valid APK.");
                    }
                }

                emitProgress("verifying", 99, partFile.length(), partFile.length());

                PackageInfo archiveInfo = getArchivePackageInfo(context, partFile.getAbsolutePath());
                if (archiveInfo == null || !context.getPackageName().equals(archiveInfo.packageName)) {
                    throw new IllegalStateException("Downloaded APK does not match TrueSpend package ID.");
                }

                if (finalApk.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalApk.delete();
                }
                if (!partFile.renameTo(finalApk)) {
                    throw new IllegalStateException("Failed to finalize downloaded update APK.");
                }

                long apkVersionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? archiveInfo.getLongVersionCode()
                    : archiveInfo.versionCode;
                String apkVersionName = archiveInfo.versionName != null ? archiveInfo.versionName : "";

                emitProgress("installing", 100, finalApk.length(), finalApk.length());

                Uri contentUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    finalApk
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(installIntent);

                JSObject result = new JSObject();
                result.put("status", "INSTALL_LAUNCHED");
                result.put("apkVersionCode", apkVersionCode);
                result.put("apkVersionName", apkVersionName);
                call.resolve(result);
            } catch (Exception e) {
                if (partFile != null && partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }
                emitProgress("error", 0, 0, -1);
                call.reject("Update failed: " + (e.getMessage() != null ? e.getMessage() : "Unknown error"), e);
            } finally {
                DOWNLOAD_IN_PROGRESS.set(false);
            }
        });
    }

    private void emitProgress(String stage, int percent, long downloadedBytes, long totalBytes) {
        JSObject data = new JSObject();
        data.put("stage", stage);
        data.put("percent", percent);
        data.put("downloadedBytes", downloadedBytes);
        data.put("totalBytes", totalBytes);
        notifyListeners("updateDownloadProgress", data);
    }

    private static boolean canInstallPackagesInternal(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return context.getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    @SuppressWarnings("deprecation")
    private static PackageInfo getCurrentPackageInfo(Context context) throws PackageManager.NameNotFoundException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return context.getPackageManager().getPackageInfo(
                context.getPackageName(),
                PackageManager.PackageInfoFlags.of(0)
            );
        }
        return context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
    }

    @SuppressWarnings("deprecation")
    private static PackageInfo getArchivePackageInfo(Context context, String apkPath) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return context.getPackageManager().getPackageArchiveInfo(
                apkPath,
                PackageManager.PackageInfoFlags.of(0)
            );
        }
        return context.getPackageManager().getPackageArchiveInfo(apkPath, 0);
    }
}
