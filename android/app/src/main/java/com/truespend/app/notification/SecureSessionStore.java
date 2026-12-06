package com.truespend.app.notification;

import android.content.Context;
import android.content.SharedPreferences;
import android.text.TextUtils;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

public final class SecureSessionStore {
    public static final String SECURE_PREFS_NAME = "truespend_notification_secure";

    private SecureSessionStore() {}

    public static synchronized SharedPreferences open(Context context) throws Exception {
        Context appContext = context.getApplicationContext();
        try {
            return createEncryptedPrefs(appContext);
        } catch (Exception firstError) {
            // Self-heal Keystore / backup-restore AEADBadTagException corruption by clearing stale file once.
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
