package com.truespend.app.notification;

import android.app.Notification;
import android.app.Person;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.text.TextUtils;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

public class BankNotificationListenerService extends NotificationListenerService {
    public static final String PREFS_NAME = "truespend_notification_capture";
    public static final String ENABLED_PACKAGES = "enabled_packages";
    public static final String QUEUE = "captured_notifications";
    private static volatile boolean connected;

    public static boolean isConnected() {
        return connected;
    }

    public static void requestRebindCompat(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        try {
            requestRebind(new ComponentName(context.getApplicationContext(), BankNotificationListenerService.class));
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        BankCaptureNotifier.ensureChannel(this);
    }

    @Override
    public void onListenerConnected() {
        connected = true;
        BankCaptureNotifier.ensureChannel(this);
        NotificationCaptureDatabase.getInstance(this).claimStaleProcessingEvents(60_000L);
        NotificationCaptureQueueWorker.enqueueDrain(this);
    }

    @Override
    public void onListenerDisconnected() {
        connected = false;
        requestRebindCompat(this);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String packageName = sbn.getPackageName();
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (!prefs.getBoolean("automation_enabled", true)) return;
        if (TextUtils.isEmpty(packageName) || packageName.equals(getPackageName())) return;

        Notification notification = sbn.getNotification();
        if (notification == null) return;
        int flags = notification.flags;
        if ((flags & Notification.FLAG_ONGOING_EVENT) != 0) {
            return;
        }

        NotificationCaptureDatabase db = NotificationCaptureDatabase.getInstance(this);
        List<NotificationCaptureDatabase.Rule> rules = db.getEnabledRulesForPackage(packageName);
        if (rules.isEmpty()) return;

        Bundle extras = notification.extras;
        if (extras == null && TextUtils.isEmpty(notification.tickerText)) return;

        if ((flags & Notification.FLAG_GROUP_SUMMARY) != 0) {
            CharSequence[] summaryLines = extras == null ? null : extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            Parcelable[] summaryMessages = extras == null ? null : extras.getParcelableArray(Notification.EXTRA_MESSAGES);
            if (((summaryLines != null && summaryLines.length > 1) || (summaryMessages != null && summaryMessages.length > 1))
                && hasActiveChildInSameGroup(sbn)) {
                return;
            }
        }

        String title = extractTitle(extras);
        String text = extractBodyText(extras, notification.tickerText);

        title = title.trim();
        text = text.trim();
        if (title.isEmpty() && text.isEmpty()) return;

        if ((flags & Notification.FLAG_GROUP_SUMMARY) != 0) {
            String combinedSummary = title + " " + text;
            if (!combinedSummary.matches(".*\\d.*")) {
                return;
            }
        }

        try {
            List<String> matchedRuleIds = new ArrayList<>();
            String appLabel = packageName;
            for (NotificationCaptureDatabase.Rule rule : rules) {
                if (rule.matches(title, text)) {
                    if (matchedRuleIds.isEmpty() && !TextUtils.isEmpty(rule.appLabel)) {
                        appLabel = rule.appLabel;
                    }
                    matchedRuleIds.add(rule.id);
                }
            }
            if (matchedRuleIds.isEmpty()) return;

            String ownerUserId = db.getActiveOwnerUserId();
            if (TextUtils.isEmpty(ownerUserId)) return;

            long timeBucket = Math.max(0L, sbn.getPostTime()) / 2_000L;
            String notificationKey = sha256(
                packageName.toLowerCase(Locale.ROOT) + "|" + timeBucket + "|" +
                title.toLowerCase(Locale.ROOT) + "|" + text.toLowerCase(Locale.ROOT)
            );
            String eventId = "notif-" + notificationKey;
            if (db.insertEventIfAbsent(eventId, ownerUserId, matchedRuleIds, packageName, appLabel, title, text, sbn.getPostTime())) {
                JSONObject savedEvent = db.getEvent(eventId);
                if (savedEvent != null) {
                    NotificationCapturePlugin.emitNotificationCaptured(savedEvent);
                }
                NotificationCaptureQueueWorker.enqueueEvent(this, eventId);
            }
        } catch (Exception ignored) {
        }
    }

    private boolean hasActiveChildInSameGroup(StatusBarNotification summarySbn) {
        String groupKey = summarySbn.getGroupKey();
        if (TextUtils.isEmpty(groupKey)) return false;
        try {
            StatusBarNotification[] active = getActiveNotifications();
            if (active == null) return false;
            for (StatusBarNotification item : active) {
                if (item == null || item.getKey().equals(summarySbn.getKey())) continue;
                if (!groupKey.equals(item.getGroupKey())) continue;
                Notification itemNotif = item.getNotification();
                if (itemNotif != null && (itemNotif.flags & Notification.FLAG_GROUP_SUMMARY) == 0) {
                    return true;
                }
            }
        } catch (Exception ignored) {
            // Fall back to processing if active notification query fails.
        }
        return false;
    }

    private static String extractTitle(Bundle extras) {
        if (extras == null) return "";
        String shortTitle = charSeqToString(extras.getCharSequence(Notification.EXTRA_TITLE)).trim();
        String bigTitle = charSeqToString(extras.getCharSequence(Notification.EXTRA_TITLE_BIG)).trim();
        String convTitle = charSeqToString(extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)).trim();

        String bestTitle = bigTitle.length() > shortTitle.length() ? bigTitle : shortTitle;
        if (!convTitle.isEmpty()) {
            if (bestTitle.isEmpty()) {
                bestTitle = convTitle;
            } else if (!bestTitle.toLowerCase(Locale.ROOT).contains(convTitle.toLowerCase(Locale.ROOT))
                && !convTitle.toLowerCase(Locale.ROOT).contains(bestTitle.toLowerCase(Locale.ROOT))) {
                bestTitle = convTitle + " · " + bestTitle;
            }
        }
        return bestTitle;
    }

    private static String extractBodyText(Bundle extras, CharSequence tickerText) {
        Set<String> segments = new LinkedHashSet<>();

        if (extras != null) {
            String bigText = charSeqToString(extras.getCharSequence(Notification.EXTRA_BIG_TEXT)).trim();
            String shortText = charSeqToString(extras.getCharSequence(Notification.EXTRA_TEXT)).trim();

            if (bigText.length() >= shortText.length()) {
                addDistinctSegment(segments, bigText);
                addDistinctSegment(segments, shortText);
            } else {
                addDistinctSegment(segments, shortText);
                addDistinctSegment(segments, bigText);
            }

            CharSequence[] textLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            if (textLines != null) {
                for (CharSequence line : textLines) {
                    addDistinctSegment(segments, charSeqToString(line).trim());
                }
            }

            Parcelable[] messages = extras.getParcelableArray(Notification.EXTRA_MESSAGES);
            if (messages != null) {
                for (Parcelable item : messages) {
                    if (!(item instanceof Bundle)) continue;
                    Bundle msgBundle = (Bundle) item;
                    String msgText = charSeqToString(msgBundle.getCharSequence("text")).trim();
                    if (msgText.isEmpty()) continue;
                    String sender = extractMessageSender(msgBundle);
                    if (!sender.isEmpty() && !msgText.toLowerCase(Locale.ROOT).contains(sender.toLowerCase(Locale.ROOT))) {
                        addDistinctSegment(segments, sender + ": " + msgText);
                    } else {
                        addDistinctSegment(segments, msgText);
                    }
                }
            }

            addDistinctSegment(segments, charSeqToString(extras.getCharSequence(Notification.EXTRA_SUB_TEXT)).trim());
            addDistinctSegment(segments, charSeqToString(extras.getCharSequence(Notification.EXTRA_SUMMARY_TEXT)).trim());
            addDistinctSegment(segments, charSeqToString(extras.getCharSequence(Notification.EXTRA_INFO_TEXT)).trim());
        }

        addDistinctSegment(segments, charSeqToString(tickerText).trim());

        StringBuilder joined = new StringBuilder();
        for (String segment : segments) {
            if (joined.length() > 0) joined.append('\n');
            joined.append(segment);
        }
        return joined.toString();
    }

    private static String extractMessageSender(Bundle msgBundle) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            Object personObj = msgBundle.get("sender_person");
            if (personObj instanceof Person) {
                CharSequence name = ((Person) personObj).getName();
                if (name != null) return name.toString().trim();
            }
        }
        return charSeqToString(msgBundle.getCharSequence("sender")).trim();
    }

    private static void addDistinctSegment(Set<String> segments, String candidate) {
        if (TextUtils.isEmpty(candidate)) return;
        String lowerCandidate = candidate.toLowerCase(Locale.ROOT);
        for (String existing : segments) {
            String lowerExisting = existing.toLowerCase(Locale.ROOT);
            if (lowerExisting.contains(lowerCandidate)) {
                return;
            }
        }
        segments.add(candidate);
    }

    private static String charSeqToString(CharSequence value) {
        return value == null ? "" : value.toString();
    }

    private String sha256(String value) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(value.getBytes(StandardCharsets.UTF_8));
        StringBuilder result = new StringBuilder();
        for (byte b : hash) result.append(String.format(Locale.US, "%02x", b));
        return result.toString();
    }
}
