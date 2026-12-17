package com.truespend.app.notification;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.text.TextUtils;

import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Handles inline notification action taps (Confirm / Ignore) on Bank Auto-Logging
 * alerts without requiring the user to unlock and open the full app first.
 */
public class BankCaptureActionReceiver extends BroadcastReceiver {
    public static final String ACTION_CONFIRM = "com.truespend.app.BANK_CAPTURE_CONFIRM";
    public static final String ACTION_IGNORE_TRANSFER = "com.truespend.app.BANK_CAPTURE_IGNORE";

    public static final String EXTRA_EVENT_ID = "truespend_bank_event_id";
    public static final String EXTRA_NOTIFICATION_ID = "truespend_notification_id";

    private static final String PREFS_TRIAGE = "truespend_bank_capture_triage";
    private static final String KEY_DECISIONS = "decisions_json";
    private static final int MAX_STORED_DECISIONS = 60;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        String eventId = intent.getStringExtra(EXTRA_EVENT_ID);
        int notificationId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, -1);

        if (notificationId >= 0) {
            try {
                NotificationManagerCompat.from(context).cancel(notificationId);
            } catch (Exception ignored) {}
        }

        if (TextUtils.isEmpty(eventId)) return;

        String decision;
        if (ACTION_CONFIRM.equals(action)) {
            decision = "confirmed";
        } else if (ACTION_IGNORE_TRANSFER.equals(action)) {
            decision = "ignored_or_transfer";
        } else {
            return;
        }

        recordDecision(context.getApplicationContext(), eventId, decision);
    }

    private static void recordDecision(Context context, String eventId, String decision) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_TRIAGE, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_DECISIONS, "[]"));
            JSONArray next = new JSONArray();

            JSONObject entry = new JSONObject();
            entry.put("eventId", eventId);
            entry.put("decision", decision);
            entry.put("decidedAtMs", System.currentTimeMillis());
            next.put(entry);

            for (int i = 0; i < arr.length() && next.length() < MAX_STORED_DECISIONS; i++) {
                JSONObject existing = arr.optJSONObject(i);
                if (existing != null && !eventId.equals(existing.optString("eventId", ""))) {
                    next.put(existing);
                }
            }

            prefs.edit().putString(KEY_DECISIONS, next.toString()).apply();
        } catch (Exception ignored) {}
    }
}
