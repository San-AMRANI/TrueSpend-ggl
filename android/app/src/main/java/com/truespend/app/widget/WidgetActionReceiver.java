package com.truespend.app.widget;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.widget.Toast;

public class WidgetActionReceiver extends BroadcastReceiver {
    public static final String ACTION_REFRESH = "com.truespend.app.widget.ACTION_REFRESH";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        if (ACTION_REFRESH.equals(intent.getAction())) {
            Toast.makeText(context.getApplicationContext(), "Refreshing TrueSpend…", Toast.LENGTH_SHORT).show();
            WidgetRefreshWorker.enqueueImmediateRefresh(context);
            WidgetUpdater.updateAllWidgets(context);
        }
    }
}
