package com.truespend.app.notification;

import android.content.Context;
import android.content.SharedPreferences;
import android.text.TextUtils;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

public class NotificationCaptureQueueWorker extends Worker {
    public static final String UNIQUE_PREFIX = "truespend-notification-";
    private static final int MAX_ATTEMPTS = 8;
    private static final MediaType JSON = MediaType.parse("application/json; charset=utf-8");
    private static final String DEFAULT_API_BASE_URL = "https://true-spend-ggl.vercel.app";
    private static final String PRIMARY_INGEST_PATH = "/api/transactions/from-bank-notification";
    private static final String FALLBACK_INGEST_PATH = "/api/notifications/ingest";
    private static final Object TOKEN_REFRESH_LOCK = new Object();

    private static final class IngestResult {
        final int code;
        final String body;
        IngestResult(int code, String body) {
            this.code = code;
            this.body = body;
        }
    }

    public NotificationCaptureQueueWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    public static void enqueueEvent(Context context, String eventId) {
        enqueueEvent(context, eventId, false);
    }

    public static void enqueueEvent(Context context, String eventId, boolean replaceExisting) {
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(NotificationCaptureQueueWorker.class)
            .setConstraints(constraints)
            .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .setInputData(new Data.Builder().putString("eventId", eventId).build())
            .addTag(UNIQUE_PREFIX + "event")
            .build();
        WorkManager.getInstance(context).enqueueUniqueWork(
            UNIQUE_PREFIX + eventId,
            replaceExisting ? ExistingWorkPolicy.REPLACE : ExistingWorkPolicy.KEEP,
            request
        );
    }

    public static void enqueueDrain(Context context) {
        enqueueDrain(context, false);
    }

    public static void enqueueDrain(Context context, boolean replacePendingEvents) {
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(NotificationCaptureQueueWorker.class)
            .setConstraints(constraints)
            .setInputData(new Data.Builder()
                .putString("drain", "true")
                .putBoolean("replacePendingEvents", replacePendingEvents)
                .build())
            .addTag(UNIQUE_PREFIX + "drain")
            .build();
        WorkManager.getInstance(context).enqueueUniqueWork(UNIQUE_PREFIX + "drain",
            ExistingWorkPolicy.REPLACE, request);
    }

    @NonNull
    @Override
    public Result doWork() {
        NotificationCaptureDatabase db = NotificationCaptureDatabase.getInstance(getApplicationContext());
        if (getInputData().getBoolean("drain", false) || getInputData().getString("drain") != null) {
            boolean replaceEvents = getInputData().getBoolean("replacePendingEvents", false);
            db.claimStaleProcessingEvents(60_000L);
            JSONArray history = db.getEventHistory(200, 0);
            for (int i = 0; i < history.length(); i++) {
                JSONObject event = history.optJSONObject(i);
                String status = event == null ? "" : event.optString("status");
                if ("PENDING".equals(status) || "RETRYABLE_FAILED".equals(status)) {
                    enqueueEvent(getApplicationContext(), event.optString("eventId"), replaceEvents);
                }
            }
            return Result.success();
        }

        String eventId = getInputData().getString("eventId");
        if (TextUtils.isEmpty(eventId) || !db.claimEvent(eventId)) return Result.success();
        JSONObject event = db.getEvent(eventId);
        if (event == null) return Result.success();

        String ownerId = event.optString("ownerUserId");
        String activeOwner = db.getActiveOwnerUserId();
        if (TextUtils.isEmpty(ownerId) || !ownerId.equals(activeOwner)) {
            finalizeAndNotify(db, event, "PERMANENT_FAILED", "ACCOUNT_MISMATCH", null, null);
            return Result.success();
        }

        try {
            SharedPreferences session = SecureSessionStore.open(getApplicationContext());
            String accessToken = session.getString("accessToken", "");
            String refreshToken = session.getString("refreshToken", "");
            String apiBaseUrl = session.getString("apiBaseUrl", "");
            if (TextUtils.isEmpty(apiBaseUrl)) apiBaseUrl = DEFAULT_API_BASE_URL;
            String normalizedBaseUrl = apiBaseUrl.replaceAll("/+$", "");

            if (TextUtils.isEmpty(accessToken) && TextUtils.isEmpty(refreshToken)) {
                finalizeAndNotify(db, event, "PERMANENT_FAILED", "SIGN_IN_REQUIRED", null, null);
                return Result.success();
            }

            OkHttpClient client = new OkHttpClient.Builder()
                .connectTimeout(20, TimeUnit.SECONDS)
                .readTimeout(45, TimeUnit.SECONDS)
                .build();

            if (TextUtils.isEmpty(accessToken)) {
                accessToken = refreshAccessTokenLocked(client, normalizedBaseUrl, "", session);
            }
            if (TextUtils.isEmpty(accessToken)) {
                finalizeAndNotify(db, event, "PERMANENT_FAILED", "AUTH_REQUIRED", null, null);
                return Result.success();
            }

            JSONObject payload = new JSONObject();
            payload.put("eventId", eventId);
            payload.put("sourcePackage", event.optString("packageName"));
            payload.put("sourceAppLabel", event.optString("appLabel"));
            payload.put("ruleIds", event.optJSONArray("ruleIds"));
            payload.put("title", event.optString("title"));
            payload.put("text", event.optString("text"));
            payload.put("receivedAt", event.optString("receivedAt"));
            payload.put("idempotencyKey", eventId);
            payload.put("packageName", event.optString("packageName"));
            payload.put("postedAt", System.currentTimeMillis());

            String activeAccessToken = accessToken;
            IngestResult result = postIngestWithFallback(client, normalizedBaseUrl, activeAccessToken, eventId, payload);

            // Lazy single-retry token refresh on 401 behind TOKEN_REFRESH_LOCK.
            if (result.code == 401 && !TextUtils.isEmpty(session.getString("refreshToken", ""))) {
                String refreshedAccess = refreshAccessTokenLocked(client, normalizedBaseUrl, activeAccessToken, session);
                if (!TextUtils.isEmpty(refreshedAccess)) {
                    activeAccessToken = refreshedAccess;
                    result = postIngestWithFallback(client, normalizedBaseUrl, activeAccessToken, eventId, payload);
                }
            }

            int code = result.code;
            JSONObject data = new JSONObject();
            try {
                if (!TextUtils.isEmpty(result.body)) data = new JSONObject(result.body);
            } catch (Exception ignored) {}
            String transactionId = data.optString("transactionId");
            String serverStatus = data.optString("status");

            if (code >= 200 && code < 300) {
                if ("ignored".equalsIgnoreCase(serverStatus)) {
                    finalizeAndNotify(db, event, "PERMANENT_FAILED", "IGNORED", transactionId, data);
                } else {
                    if (!TextUtils.isEmpty(transactionId) && !data.optBoolean("cleanNotes", false)) {
                        polishLegacyServerNotes(
                            client,
                            normalizedBaseUrl,
                            activeAccessToken,
                            transactionId,
                            data.optJSONObject("proposal")
                        );
                    }
                    finalizeAndNotify(db, event, "SUCCEEDED", null, transactionId, data);
                }
                return Result.success();
            }
            if (code == 401 || code == 403) {
                finalizeAndNotify(db, event, "PERMANENT_FAILED", "AUTH_REQUIRED", null, data);
                return Result.success();
            }
            if (code == 422) {
                finalizeAndNotify(db, event, "PERMANENT_FAILED", "NO_AMOUNT_DETECTED", null, data);
                return Result.success();
            }
            if (code == 429) {
                return handleRetryableFailure(db, event, "RATE_LIMITED");
            }
            if (code >= 400 && code < 500) {
                finalizeAndNotify(db, event, "PERMANENT_FAILED", "HTTP_" + code, null, data);
                return Result.success();
            }
            return handleRetryableFailure(db, event, "HTTP_" + code);
        } catch (IOException error) {
            return handleRetryableFailure(db, event, "NETWORK_ERROR");
        } catch (Exception error) {
            return handleRetryableFailure(db, event, "WORKER_ERROR");
        }
    }

    private Result handleRetryableFailure(NotificationCaptureDatabase db, JSONObject event, String baseErrorCode) {
        String eventId = event.optString("eventId");
        int attempts = db.getAttemptCount(eventId);
        if (attempts >= MAX_ATTEMPTS) {
            finalizeAndNotify(db, event, "PERMANENT_FAILED", baseErrorCode + "_MAX_RETRIES", null, null);
            return Result.success();
        }
        updateAndEmit(db, eventId, "RETRYABLE_FAILED", baseErrorCode, null);
        return Result.retry();
    }

    private void finalizeAndNotify(
        NotificationCaptureDatabase db,
        JSONObject event,
        String status,
        String errorCode,
        String transactionId,
        JSONObject serverResponse
    ) {
        String eventId = event.optString("eventId");
        updateAndEmit(db, eventId, status, errorCode, transactionId);

        if ("SUCCEEDED".equals(status)) {
            if (db.markEventNotifiedIfNeeded(eventId)) {
                BankCaptureNotifier.notifySuccess(
                    getApplicationContext(),
                    eventId,
                    event.optString("appLabel"),
                    event.optString("title"),
                    event.optString("text"),
                    serverResponse
                );
            }
        } else if ("PERMANENT_FAILED".equals(status)) {
            if (db.markEventNotifiedIfNeeded(eventId)) {
                BankCaptureNotifier.notifyFailure(
                    getApplicationContext(),
                    eventId,
                    event.optString("appLabel"),
                    event.optString("title"),
                    event.optString("text"),
                    errorCode
                );
            }
        }
    }

    private void polishLegacyServerNotes(OkHttpClient client, String baseUrl, String accessToken,
                                         String transactionId, JSONObject proposal) {
        if (proposal == null || TextUtils.isEmpty(transactionId) || TextUtils.isEmpty(accessToken)) return;
        try {
            double amount = proposal.optDouble("amount", -1);
            String currency = proposal.optString("currency", "MAD");
            if (amount <= 0 || (!TextUtils.isEmpty(currency) && !"MAD".equalsIgnoreCase(currency))) {
                return;
            }
            String cleanNote = buildCleanNoteFromProposal(proposal);
            if (TextUtils.isEmpty(cleanNote)) return;

            JSONObject updatePayload = new JSONObject();
            updatePayload.put("amount", amount);
            String category = proposal.optString("category");
            if (!TextUtils.isEmpty(category)) {
                updatePayload.put("category", category);
            }
            updatePayload.put("notes", cleanNote);

            Request updateRequest = new Request.Builder()
                .url(baseUrl + "/api/transactions/" + transactionId)
                .put(RequestBody.create(updatePayload.toString(), JSON))
                .header("Authorization", "Bearer " + accessToken)
                .header("X-Client-Platform", "capacitor")
                .build();
            try (Response ignoredResponse = client.newCall(updateRequest).execute()) {
                // Best-effort cleanup only; never fail ingestion if update is unavailable.
            }
        } catch (Exception ignored) {}
    }

    private static String buildCleanNoteFromProposal(JSONObject proposal) {
        String merchant = proposal.optString("merchant", "").trim();
        if (!TextUtils.isEmpty(merchant) && !"null".equalsIgnoreCase(merchant)) {
            return cleanNoteString(merchant);
        }
        String rawNotes = proposal.optString("notes", "").trim();
        if (!TextUtils.isEmpty(rawNotes) && !"null".equalsIgnoreCase(rawNotes)) {
            return cleanNoteString(rawNotes);
        }
        return "";
    }

    private static String cleanNoteString(String value) {
        if (value == null) return "";
        String cleaned = value.replaceFirst("(?i)^\\[Bank notification:[^\\]]*\\]\\s*", "").trim();
        int pipeIdx = cleaned.lastIndexOf('|');
        if (pipeIdx != -1) {
            String trailing = cleaned.substring(pipeIdx + 1).trim();
            if (trailing.length() >= 2) {
                cleaned = trailing;
            } else {
                cleaned = cleaned.substring(0, pipeIdx).trim();
            }
        }
        cleaned = cleaned.replaceAll(
            "(?i)(?:\\b(?:de|d'|of|for|montant|amount|pour)\\s+)?(?:(?:MAD|DH|Dhs|EUR|€|USD|\\$|GBP|£)\\s*[0-9]+(?:[\\s.,][0-9]+)*|[0-9]+(?:[\\s.,][0-9]+)*\\s*(?:MAD|DH|Dhs|EUR|€|USD|\\$|GBP|£))",
            " "
        );
        cleaned = cleaned.replaceAll("\\s+", " ").replaceAll("^[\\s\\-:|.,;]+|[\\s\\-:|.,;]+$", "").trim();
        String withoutPrefix = cleaned.replaceFirst(
            "(?i)^(?:(?:paiement|achat|payment|purchase|card\\s+payment|debit|d[eé]bit|transaction|op[eé]ration|retrait)\\s*(?:par\\s+carte|bancaire|carte|tpe|en\\s+ligne|online|contactless|sans\\s+contact)?\\s*(?:de|d'|of|for)?\\s*)?(?:chez(?:\\s+le)?|at|to|vers|aupr[eè]s\\s+de)\\s+",
            ""
        ).trim();
        if (withoutPrefix.length() >= 2) {
            cleaned = withoutPrefix;
        }
        cleaned = cleaned.replaceAll("\\s+", " ").replaceAll("^[\\s\\-:|.,;]+|[\\s\\-:|.,;]+$", "").trim();
        return cleaned.length() > 120 ? cleaned.substring(0, 120).trim() : cleaned;
    }

    private IngestResult postIngestWithFallback(OkHttpClient client, String baseUrl, String accessToken,
                                                String eventId, JSONObject payload) throws IOException {
        IngestResult primary = executeIngestPost(client, baseUrl + PRIMARY_INGEST_PATH, accessToken, eventId, payload);
        if (primary.code == 404) {
            return executeIngestPost(client, baseUrl + FALLBACK_INGEST_PATH, accessToken, eventId, payload);
        }
        return primary;
    }

    private IngestResult executeIngestPost(OkHttpClient client, String url, String accessToken,
                                           String eventId, JSONObject payload) throws IOException {
        Request request = new Request.Builder()
            .url(url)
            .post(RequestBody.create(payload.toString(), JSON))
            .header("Authorization", "Bearer " + accessToken)
            .header("X-Client-Platform", "capacitor")
            .header("Idempotency-Key", eventId)
            .build();
        try (Response response = client.newCall(request).execute()) {
            String body = response.body() == null ? "" : response.body().string();
            return new IngestResult(response.code(), body);
        }
    }

    private void updateAndEmit(NotificationCaptureDatabase db, String eventId, String status,
                                 String errorCode, String transactionId) {
        db.updateEventStatus(eventId, status, errorCode, transactionId);
        JSONObject updated = db.getEvent(eventId);
        if (updated != null) {
            NotificationCapturePlugin.emitNotificationCaptured(updated);
        }
    }

    private String refreshAccessTokenLocked(OkHttpClient client, String baseUrl, String failedAccessToken,
                                            SharedPreferences secureSession) throws IOException {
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
                .url(baseUrl + "/api/auth/refresh")
                .post(RequestBody.create(body.toString(), JSON))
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
}
