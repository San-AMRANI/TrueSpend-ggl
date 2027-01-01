package com.truespend.app.security;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.provider.Settings;
import android.view.WindowManager;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Native Android security bridge providing:
 * 1. Discreet Mode (WindowManager.LayoutParams.FLAG_SECURE) to block screenshots and
 *    hide balances in the Android Recents / app-switcher thumbnail.
 * 2. Platform Biometric / Device Credential unlock via android.hardware.biometrics.BiometricPrompt.
 */
@CapacitorPlugin(name = "TrueSpendSecurity")
public class SecurityBridgePlugin extends Plugin {
    private static final String PREFS_NAME = "truespend_security_prefs";
    private static final String KEY_SCREEN_PRIVACY = "screen_privacy_flag_secure";
    private static final String KEY_BIOMETRIC_LOCK = "biometric_lock_on_resume";

    public static boolean isScreenPrivacyEnabled(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_SCREEN_PRIVACY, false);
    }

    public static boolean isBiometricLockEnabled(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_BIOMETRIC_LOCK, false);
    }

    public static void applySavedWindowSecurity(Activity activity) {
        if (activity == null) return;
        boolean enabled = isScreenPrivacyEnabled(activity);
        activity.runOnUiThread(() -> {
            try {
                if (enabled) {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                } else {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                }
            } catch (Exception ignored) {}
        });
    }

    @PluginMethod
    public void getSecurityStatus(PluginCall call) {
        Context context = getContext();
        KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        boolean deviceSecure = km != null && km.isDeviceSecure();

        JSObject res = new JSObject();
        res.put("screenPrivacyEnabled", isScreenPrivacyEnabled(context));
        res.put("biometricLockEnabled", isBiometricLockEnabled(context));
        res.put("deviceSecure", deviceSecure);
        res.put("apiLevel", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    @PluginMethod
    public void setScreenPrivacy(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Context context = getContext();
        context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_SCREEN_PRIVACY, enabled)
            .apply();

        Activity activity = getActivity();
        if (activity != null) {
            applySavedWindowSecurity(activity);
        }

        JSObject res = new JSObject();
        res.put("enabled", enabled);
        call.resolve(res);
    }

    @PluginMethod
    public void setBiometricLockEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Context context = getContext();
        context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_BIOMETRIC_LOCK, enabled)
            .apply();

        JSObject res = new JSObject();
        res.put("enabled", enabled);
        call.resolve(res);
    }

    @PluginMethod
    public void authenticateBiometric(PluginCall call) {
        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null || context == null) {
            call.reject("Activity unavailable");
            return;
        }

        KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        if (km == null || !km.isDeviceSecure()) {
            JSObject res = new JSObject();
            res.put("authenticated", false);
            res.put("reason", "DEVICE_NOT_SECURE");
            call.resolve(res);
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            JSObject res = new JSObject();
            res.put("authenticated", false);
            res.put("reason", "UNSUPPORTED_API_LEVEL");
            call.resolve(res);
            return;
        }

        String title = call.getString("title", "Unlock TrueSpend");
        String subtitle = call.getString("subtitle", "Verify your identity to view your finances");

        activity.runOnUiThread(() -> {
            try {
                BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity)
                    .setTitle(title)
                    .setSubtitle(subtitle);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    builder.setAllowedAuthenticators(
                        BiometricManager.Authenticators.BIOMETRIC_WEAK
                            | BiometricManager.Authenticators.DEVICE_CREDENTIAL
                    );
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    builder.setDeviceCredentialAllowed(true);
                } else {
                    builder.setNegativeButton(
                        "Cancel",
                        ContextCompat.getMainExecutor(activity),
                        (dialog, which) -> {
                            JSObject res = new JSObject();
                            res.put("authenticated", false);
                            res.put("reason", "CANCELLED");
                            call.resolve(res);
                        }
                    );
                }

                BiometricPrompt prompt = builder.build();
                CancellationSignal cancellationSignal = new CancellationSignal();
                prompt.authenticate(
                    cancellationSignal,
                    ContextCompat.getMainExecutor(activity),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                            JSObject res = new JSObject();
                            res.put("authenticated", true);
                            call.resolve(res);
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, CharSequence errString) {
                            JSObject res = new JSObject();
                            res.put("authenticated", false);
                            res.put("reason", errString != null ? errString.toString() : "AUTH_ERROR");
                            call.resolve(res);
                        }
                    }
                );
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("authenticated", false);
                res.put("reason", e.getMessage() != null ? e.getMessage() : "PROMPT_FAILED");
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Activity activity = getActivity();
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            Uri uri = Uri.fromParts("package", context.getPackageName(), null);
            intent.setData(uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (activity != null) {
                activity.startActivity(intent);
            } else {
                context.startActivity(intent);
            }
            JSObject res = new JSObject();
            res.put("opened", true);
            call.resolve(res);
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("opened", false);
            res.put("reason", e.getMessage() != null ? e.getMessage() : "OPEN_SETTINGS_FAILED");
            call.resolve(res);
        }
    }
}
