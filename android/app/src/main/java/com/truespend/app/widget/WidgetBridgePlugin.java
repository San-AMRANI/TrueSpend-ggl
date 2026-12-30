package com.truespend.app.widget;

import android.content.Intent;
import android.text.TextUtils;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {
    private static volatile WidgetBridgePlugin instance;
    private static volatile String pendingAction;

    @Override
    public void load() {
        instance = this;
        WidgetRefreshWorker.syncPeriodicSchedule(getContext());
    }

    public static void handleLaunchIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra(WidgetUpdater.EXTRA_WIDGET_ACTION);
        if (TextUtils.isEmpty(action)) {
            String tab = intent.getStringExtra("truespend_tab");
            if (!TextUtils.isEmpty(tab)) {
                action = "open_" + tab.trim();
                intent.removeExtra("truespend_tab");
            }
        }
        if (TextUtils.isEmpty(action)) return;
        intent.removeExtra(WidgetUpdater.EXTRA_WIDGET_ACTION);
        WidgetBridgePlugin plugin = instance;
        if (plugin != null && plugin.hasListeners("widgetAction")) {
            pendingAction = null;
            try {
                JSObject payload = new JSObject();
                payload.put("action", action);
                plugin.notifyListeners("widgetAction", payload, true);
            } catch (Exception ignored) {}
        } else {
            pendingAction = action;
        }
    }

    @PluginMethod
    public void updateSnapshot(PluginCall call) {
        JSObject data = call.getObject("snapshot");
        if (data != null) {
            try {
                JSONObject json = new JSONObject(data.toString());
                WidgetSnapshotStore.saveSnapshot(getContext(), json);
                WidgetUpdater.updateAllWidgets(getContext());
            } catch (Exception e) {
                call.reject("Failed to store widget snapshot", e);
                return;
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void setSpexEdition(PluginCall call) {
        String editionKey = call.getString("editionKey", "vintage");
        if (!TextUtils.isEmpty(editionKey)) {
            WidgetSnapshotStore.saveSpexEdition(getContext(), editionKey);
            com.truespend.app.live.SpexSpriteLoader.invalidateCache();
            WidgetUpdater.updateAllWidgets(getContext());
        }
        call.resolve();
    }

    @PluginMethod
    public void clearSnapshot(PluginCall call) {
        WidgetSnapshotStore.clearSnapshot(getContext());
        WidgetUpdater.updateAllWidgets(getContext());
        call.resolve();
    }

    @PluginMethod
    public void refreshWidgets(PluginCall call) {
        WidgetRefreshWorker.enqueueImmediateRefresh(getContext());
        WidgetUpdater.updateAllWidgets(getContext());
        JSObject res = new JSObject();
        res.put("queued", true);
        call.resolve(res);
    }

    @PluginMethod
    public void getWidgetStatus(PluginCall call) {
        try {
            JSONObject status = WidgetUpdater.getWidgetStatusJson(getContext());
            call.resolve(JSObject.fromJSONObject(status));
        } catch (Exception e) {
            call.reject("Failed to read widget status", e);
        }
    }

    @PluginMethod
    public void pinWidget(PluginCall call) {
        String widgetType = call.getString("widgetType", "daily_pulse");
        boolean requested = WidgetUpdater.requestPinWidget(getContext(), widgetType);
        JSObject res = new JSObject();
        res.put("requested", requested);
        call.resolve(res);
    }

    @PluginMethod
    public void consumePendingAction(PluginCall call) {
        String action = pendingAction;
        pendingAction = null;
        JSObject res = new JSObject();
        res.put("action", action == null ? "" : action);
        call.resolve(res);
    }
}
