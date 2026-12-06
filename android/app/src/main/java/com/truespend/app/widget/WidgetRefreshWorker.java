package com.truespend.app.widget;

import android.content.Context;
import android.content.SharedPreferences;
import android.text.TextUtils;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import com.truespend.app.notification.SecureSessionStore;

import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

public class WidgetRefreshWorker extends Worker {
    private static final String PERIODIC_WORK_NAME = "truespend-widget-periodic-refresh";
    private static final String IMMEDIATE_WORK_NAME = "truespend-widget-immediate-refresh";
    private static final String DEFAULT_API_BASE_URL = "https://true-spend-ggl.vercel.app";

    public WidgetRefreshWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    public static void enqueueImmediateRefresh(Context context) {
        if (!WidgetUpdater.hasAnyActiveWidgets(context)) return;
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(WidgetRefreshWorker.class)
            .setConstraints(constraints)
            .build();
        WorkManager.getInstance(context.getApplicationContext()).enqueueUniqueWork(
            IMMEDIATE_WORK_NAME,
            ExistingWorkPolicy.REPLACE,
            req
        );
    }

    public static void syncPeriodicSchedule(Context context) {
        Context appContext = context.getApplicationContext();
        WorkManager wm = WorkManager.getInstance(appContext);
        if (!WidgetUpdater.hasAnyActiveWidgets(appContext)) {
            wm.cancelUniqueWork(PERIODIC_WORK_NAME);
            return;
        }
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        PeriodicWorkRequest periodic = new PeriodicWorkRequest.Builder(
            WidgetRefreshWorker.class,
            1, TimeUnit.HOURS
        )
            .setConstraints(constraints)
            .build();
        wm.enqueueUniquePeriodicWork(
            PERIODIC_WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            periodic
        );
    }

    @NonNull
    @Override
    public Result doWork() {
        Context appContext = getApplicationContext();
        if (!WidgetUpdater.hasAnyActiveWidgets(appContext)) {
            return Result.success();
        }
        try {
            SharedPreferences session = SecureSessionStore.open(appContext);
            String ownerUserId = session.getString("ownerUserId", "");
            String accessToken = session.getString("accessToken", "");
            String refreshToken = session.getString("refreshToken", "");
            String apiBaseUrl = session.getString("apiBaseUrl", "");
            if (TextUtils.isEmpty(apiBaseUrl)) apiBaseUrl = DEFAULT_API_BASE_URL;
            String normalizedBase = apiBaseUrl.replaceAll("/+$", "");

            if (TextUtils.isEmpty(accessToken) && TextUtils.isEmpty(refreshToken)) {
                WidgetSnapshotStore.clearSnapshot(appContext);
                WidgetUpdater.updateAllWidgets(appContext);
                return Result.success();
            }

            OkHttpClient client = new OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                .build();

            if (TextUtils.isEmpty(accessToken)) {
                accessToken = SecureSessionStore.refreshAccessTokenLocked(client, normalizedBase, "", session);
            }
            if (TextUtils.isEmpty(accessToken)) {
                return Result.success();
            }

            int statusCode = 0;
            String responseBody = "";
            Request req = new Request.Builder()
                .url(normalizedBase + "/api/dashboard-bootstrap?scope=core")
                .get()
                .header("Authorization", "Bearer " + accessToken)
                .header("X-Client-Platform", "capacitor")
                .build();
            try (Response resp = client.newCall(req).execute()) {
                statusCode = resp.code();
                if (resp.body() != null) responseBody = resp.body().string();
            }

            if (statusCode == 401 && !TextUtils.isEmpty(refreshToken)) {
                String refreshed = SecureSessionStore.refreshAccessTokenLocked(client, normalizedBase, accessToken, session);
                if (!TextUtils.isEmpty(refreshed)) {
                    Request retryReq = new Request.Builder()
                        .url(normalizedBase + "/api/dashboard-bootstrap?scope=core")
                        .get()
                        .header("Authorization", "Bearer " + refreshed)
                        .header("X-Client-Platform", "capacitor")
                        .build();
                    try (Response resp = client.newCall(retryReq).execute()) {
                        statusCode = resp.code();
                        if (resp.body() != null) responseBody = resp.body().string();
                    }
                }
            }

            if (statusCode >= 200 && statusCode < 300 && !TextUtils.isEmpty(responseBody)) {
                JSONObject bootstrap = new JSONObject(responseBody);
                WidgetSnapshotStore.saveFromBootstrapJson(appContext, ownerUserId, bootstrap);
                WidgetUpdater.updateAllWidgets(appContext);
                return Result.success();
            }
            if (statusCode == 401 || statusCode == 403) {
                WidgetSnapshotStore.clearSnapshot(appContext);
                WidgetUpdater.updateAllWidgets(appContext);
                return Result.success();
            }
            return Result.retry();
        } catch (Exception e) {
            return Result.retry();
        }
    }
}
