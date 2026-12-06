package com.truespend.app.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

import org.json.JSONObject;

public abstract class BaseTrueSpendWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        WidgetUpdater.updateAllWidgets(context);
        WidgetRefreshWorker.syncPeriodicSchedule(context);
        JSONObject snap = WidgetSnapshotStore.loadSnapshot(context);
        long updatedAt = snap != null ? snap.optLong("updatedAtMs", 0) : 0;
        if (updatedAt == 0 || (System.currentTimeMillis() - updatedAt) > 10 * 60_000L) {
            WidgetRefreshWorker.enqueueImmediateRefresh(context);
        }
    }

    @Override
    public void onEnabled(Context context) {
        super.onEnabled(context);
        WidgetRefreshWorker.syncPeriodicSchedule(context);
        WidgetRefreshWorker.enqueueImmediateRefresh(context);
    }

    @Override
    public void onDisabled(Context context) {
        super.onDisabled(context);
        WidgetRefreshWorker.syncPeriodicSchedule(context);
    }
}
