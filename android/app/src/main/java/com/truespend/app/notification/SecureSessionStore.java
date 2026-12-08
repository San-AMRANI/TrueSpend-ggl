package com.truespend.app.notification;

import android.content.Context;
import android.content.SharedPreferences;
import android.text.TextUtils;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import java.security.GeneralSecurityException;

import org.json.JSONObject;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

public final class SecureSessionStore {
    public static final String SECURE_PREFS_NAME = "truespend_notification_secure";
    public static final Object TOKEN_REFRESH_LOCK = new Object();
    private static final MediaType JSON_MEDIA = MediaType.parse("application/json; charset=utf-8");

    private SecureSessionStore() {}

    private static boolean isKeystoreCorruption(Throwable error) {
        Throwable cursor = error;
        int depth = 0;
        while (cursor != null && depth < 8) {
            if (cursor instanceof GeneralSecurityException) return true;
            String name = cursor.getClass().getName();
            if (name.contains("KeyStore") || name.contains("AEADBadTag")) return true;
            cursor = cursor.getCause();
            depth++;
        }
        return false;
    }

    public static synchronized SharedPreferences open(Context context) throws Exception {
        Context appContext = context.getApplicationContext();
        try {
            return createEncryptedPrefs(appContext);
        } catch (Exception firstError) {
            if (!isKeystoreCorruption(firstError)) {
                throw firstError;
            }
            try {
                appContext.deleteSharedPreferences(SECURE_PREFS_NAME);
            } catch (Exception ignored) {
                try {
                    appContext.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
                        .edit().clear().commit();
                } catch (Exception ignoredInner) {}
            }
            return createEncryptedPrefs(appContext);
        }
    }

    public static String readOwnerUserIdSafely(Context context) {
        try {
            SharedPreferences prefs = open(context);
            String owner = prefs.getString("ownerUserId", "");
            return owner == null ? "" : owner.trim();
        } catch (Exception ignored) {
            return "";
        }
    }

    public static String refreshAccessTokenLocked(
        OkHttpClient client,
        String baseUrl,
        String failedAccessToken,
        SharedPreferences secureSession
    ) {
        synchronized (TOKEN_REFRESH_LOCK) {
            String latestAccess = secureSession.getString("accessToken", "");
            if (!TextUtils.isEmpty(latestAccess) && !latestAccess.equals(failedAccessToken)) {
                return latestAccess;
            }
            String currentRefresh = secureSession.getString("refreshToken", "");
            if (TextUtils.isEmpty(currentRefresh)) {
                return "";
            }
            JSONObject body = new JSONObject();
            try { body.put("refreshToken", currentRefresh); } catch (Exception ignored) {}
            Request request = new Request.Builder()
                .url(baseUrl.replaceAll("/+$", "") + "/api/auth/refresh")
                .post(RequestBody.create(body.toString(), JSON_MEDIA))
                .header("X-Client-Platform", "capacitor")
                .build();
            try (Response response = client.newCall(request).execute()) {
                if (!response.isSuccessful() || response.body() == null) return "";
                JSONObject data = new JSONObject(response.body().string());
                String access = data.optString("accessToken");
                if (TextUtils.isEmpty(access)) access = data.optString("token");
                String rotatedRefresh = data.optString("refreshToken");
                SharedPreferences.Editor editor = secureSession.edit();
                if (!TextUtils.isEmpty(access)) editor.putString("accessToken", access);
                if (!TextUtils.isEmpty(rotatedRefresh)) editor.putString("refreshToken", rotatedRefresh);
                editor.commit();
                if (!TextUtils.isEmpty(access)) {
                    NotificationCapturePlugin.emitSessionRefreshed(access, rotatedRefresh);
                }
                return access;
            } catch (Exception error) {
                return "";
            }
        }
    }

    private static SharedPreferences createEncryptedPrefs(Context appContext) throws Exception {
        MasterKey masterKey = new MasterKey.Builder(appContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build();

        return EncryptedSharedPreferences.create(
            appContext,
            SECURE_PREFS_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
    }
}
