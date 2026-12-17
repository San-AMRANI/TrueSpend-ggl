package com.truespend.app.notification;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.text.TextUtils;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.truespend.app.MainActivity;
import com.truespend.app.R;

import org.json.JSONObject;

import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.Locale;

public final class BankCaptureNotifier {
    public static final String CHANNEL_ID = "truespend_bank_capture";
    public static final String PREF_STATUS_NOTIFICATIONS_ENABLED = "post_status_notifications";

    private BankCaptureNotifier() {}

    public static void ensureChannel(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel existing = manager.getNotificationChannel(CHANNEL_ID);
        if (existing != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Bank Auto-Logging Alerts",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Instant status alerts when a configured bank notification is auto-logged or fails to log");
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);
    }

    public static boolean isEnabled(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getSharedPreferences(
            BankNotificationListenerService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        return prefs.getBoolean(PREF_STATUS_NOTIFICATIONS_ENABLED, true);
    }

    public static void setEnabled(Context context, boolean enabled) {
        if (context == null) return;
        context.getSharedPreferences(
            BankNotificationListenerService.PREFS_NAME,
            Context.MODE_PRIVATE
        ).edit().putBoolean(PREF_STATUS_NOTIFICATIONS_ENABLED, enabled).apply();
    }

    public static boolean canPostNotifications(Context context) {
        if (context == null) return false;
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    public static void notifySuccess(
        Context context,
        String eventId,
        String appLabel,
        String sourceTitle,
        String sourceText,
        JSONObject serverResponse
    ) {
        if (context == null || TextUtils.isEmpty(eventId)) return;
        if (!isEnabled(context) || !canPostNotifications(context)) return;

        ensureChannel(context);

        JSONObject proposal = serverResponse == null ? null : serverResponse.optJSONObject("proposal");
        double amount = proposal == null ? -1 : proposal.optDouble("amount", -1);
        String currency = proposal == null ? "MAD" : safeTrim(proposal.optString("currency", "MAD"));
        if (TextUtils.isEmpty(currency)) currency = "MAD";
        String type = proposal == null ? "Expense" : safeTrim(proposal.optString("type", "Expense"));
        String category = proposal == null ? "" : safeTrim(proposal.optString("category", ""));
        String merchantOrNote = "";
        if (serverResponse != null) {
            merchantOrNote = safeTrim(serverResponse.optString("notes", ""));
        }
        if (TextUtils.isEmpty(merchantOrNote) && proposal != null) {
            merchantOrNote = safeTrim(proposal.optString("merchant", ""));
            if (TextUtils.isEmpty(merchantOrNote)) {
                merchantOrNote = safeTrim(proposal.optString("notes", ""));
            }
        }
        String label = !TextUtils.isEmpty(appLabel) ? appLabel : "Bank Alert";
        String snippet = buildSnippet(sourceTitle, sourceText, 85);

        StringBuilder titleBuilder = new StringBuilder("Logged: ");
        if (amount > 0) {
            if ("Income".equalsIgnoreCase(type)) {
                titleBuilder.append("+");
            }
            titleBuilder.append(formatAmount(amount)).append(" ").append(currency);
            if (!TextUtils.isEmpty(merchantOrNote)) {
                titleBuilder.append(" · ").append(truncate(merchantOrNote, 36));
            }
        } else if (!TextUtils.isEmpty(merchantOrNote)) {
            titleBuilder.append(truncate(merchantOrNote, 48));
        } else {
            titleBuilder.append(truncate(label, 48));
        }

        JSONObject pairingSuggestion = serverResponse == null ? null : serverResponse.optJSONObject("pairingSuggestion");
        String pairingSummary = pairingSuggestion == null
            ? ""
            : safeTrim(pairingSuggestion.optString("reason", pairingSuggestion.optString("recommendedAction", "")));

        StringBuilder bodyBuilder = new StringBuilder();
        bodyBuilder.append("Auto-logged from ").append(label);
        if (!TextUtils.isEmpty(category)) {
            bodyBuilder.append(" · ").append(category);
        }
        if (!TextUtils.isEmpty(pairingSummary)) {
            bodyBuilder.append("\n⚠ ").append(truncate(pairingSummary, 96));
        }
        if (!TextUtils.isEmpty(snippet)) {
            bodyBuilder.append("\n\"").append(snippet).append("\"");
        }

        postNotification(
            context,
            eventId,
            titleBuilder.toString(),
            bodyBuilder.toString(),
            0xFF4F46E5,
            "transactions",
            true
        );
    }

    public static void notifyFailure(
        Context context,
        String eventId,
        String appLabel,
        String sourceTitle,
        String sourceText,
        String errorCode
    ) {
        if (context == null || TextUtils.isEmpty(eventId)) return;
        if (!isEnabled(context) || !canPostNotifications(context)) return;

        ensureChannel(context);

        String label = !TextUtils.isEmpty(appLabel) ? appLabel : "Bank Alert";
        String snippet = buildSnippet(sourceTitle, sourceText, 90);
        String code = errorCode == null ? "" : errorCode.trim().toUpperCase(Locale.ROOT);

        String title;
        String reason;
        if ("NO_AMOUNT_DETECTED".equals(code) || "IGNORED".equals(code)) {
            title = "Bank alert not logged · " + truncate(label, 32);
            reason = "No transaction amount was found in this alert.";
        } else if ("AUTH_REQUIRED".equals(code) || "SIGN_IN_REQUIRED".equals(code)) {
            title = "Auto-log paused · " + truncate(label, 32);
            reason = "Session expired. Open TrueSpend to sign in and retry.";
        } else if ("ACCOUNT_MISMATCH".equals(code)) {
            title = "Alert not logged · " + truncate(label, 32);
            reason = "This alert belongs to a different signed-in account.";
        } else if (code.startsWith("RATE_LIMITED")) {
            title = "Failed to log · " + truncate(label, 32);
            reason = "Server rate limit reached after retries. Tap to retry.";
        } else if (code.startsWith("NETWORK_ERROR")) {
            title = "Failed to log · " + truncate(label, 32);
            reason = "Network error after multiple retries. Tap to retry.";
        } else if (code.startsWith("HTTP_")) {
            title = "Failed to log · " + truncate(label, 32);
            reason = "Server rejected alert (" + code.replace("_MAX_RETRIES", "") + "). Tap to review.";
        } else {
            title = "Failed to log · " + truncate(label, 32);
            reason = "Could not process this bank alert. Tap to inspect.";
        }

        StringBuilder bodyBuilder = new StringBuilder(reason);
        if (!TextUtils.isEmpty(snippet)) {
            bodyBuilder.append("\n\"").append(snippet).append("\"");
        }

        postNotification(
            context,
            eventId,
            title,
            bodyBuilder.toString(),
            0xFFE11D48,
            "settings",
            false
        );
    }

    private static void postNotification(
        Context context,
        String eventId,
        String title,
        String body,
        int accentColor,
        String targetTab,
        boolean attachInteractiveTriageActions
    ) {
        try {
            int notificationId = 10_000 + Math.abs(eventId.hashCode() % 900_000);
            Intent intent = new Intent(context, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            intent.putExtra("truespend_tab", targetTab);
            intent.putExtra("truespend_bank_event_id", eventId);
            intent.putExtra("truespend_widget_action", "open_" + targetTab);

            PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                notificationId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_truespend)
                .setColor(accentColor)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent);

            if (attachInteractiveTriageActions) {
                Intent confirmIntent = new Intent(context, BankCaptureActionReceiver.class);
                confirmIntent.setAction(BankCaptureActionReceiver.ACTION_CONFIRM);
                confirmIntent.putExtra(BankCaptureActionReceiver.EXTRA_EVENT_ID, eventId);
                confirmIntent.putExtra(BankCaptureActionReceiver.EXTRA_NOTIFICATION_ID, notificationId);
                PendingIntent confirmPi = PendingIntent.getBroadcast(
                    context,
                    notificationId + 1,
                    confirmIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );

                Intent categorizeIntent = new Intent(context, MainActivity.class);
                categorizeIntent.setAction("com.truespend.app.BANK_CATEGORIZE." + notificationId);
                categorizeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                categorizeIntent.putExtra("truespend_tab", "transactions");
                categorizeIntent.putExtra("truespend_widget_action", "open_transactions");
                categorizeIntent.putExtra("truespend_bank_event_id", eventId);
                PendingIntent categorizePi = PendingIntent.getActivity(
                    context,
                    notificationId + 2,
                    categorizeIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );

                Intent ignoreIntent = new Intent(context, BankCaptureActionReceiver.class);
                ignoreIntent.setAction(BankCaptureActionReceiver.ACTION_IGNORE_TRANSFER);
                ignoreIntent.putExtra(BankCaptureActionReceiver.EXTRA_EVENT_ID, eventId);
                ignoreIntent.putExtra(BankCaptureActionReceiver.EXTRA_NOTIFICATION_ID, notificationId);
                PendingIntent ignorePi = PendingIntent.getBroadcast(
                    context,
                    notificationId + 3,
                    ignoreIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );

                builder.addAction(0, "Confirm", confirmPi);
                builder.addAction(0, "Categorize", categorizePi);
                builder.addAction(0, "Ignore", ignorePi);
            }

            NotificationManagerCompat.from(context).notify(notificationId, builder.build());
        } catch (SecurityException ignored) {
            // Permission may have been revoked between check and notify call.
        } catch (Exception ignored) {
        }
    }

    private static String formatAmount(double amount) {
        DecimalFormatSymbols symbols = new DecimalFormatSymbols(Locale.US);
        DecimalFormat df = (amount % 1.0 == 0.0)
            ? new DecimalFormat("#,##0", symbols)
            : new DecimalFormat("#,##0.00", symbols);
        return df.format(amount);
    }

    private static String buildSnippet(String title, String text, int maxLen) {
        String cleanTitle = safeTrim(title);
        String cleanText = safeTrim(text).replace('\n', ' ');
        String combined;
        if (!TextUtils.isEmpty(cleanTitle) && !TextUtils.isEmpty(cleanText)) {
            combined = cleanText.toLowerCase(Locale.ROOT).contains(cleanTitle.toLowerCase(Locale.ROOT))
                ? cleanText
                : cleanTitle + ": " + cleanText;
        } else {
            combined = !TextUtils.isEmpty(cleanText) ? cleanText : cleanTitle;
        }
        return truncate(combined.replaceAll("\\s+", " ").trim(), maxLen);
    }

    private static String truncate(String value, int maxLen) {
        if (value == null) return "";
        if (value.length() <= maxLen) return value;
        return value.substring(0, Math.max(0, maxLen - 1)).trim() + "…";
    }

    private static String safeTrim(String value) {
        if (value == null) return "";
        String trimmed = value.trim();
        return "null".equalsIgnoreCase(trimmed) ? "" : trimmed;
    }
}
