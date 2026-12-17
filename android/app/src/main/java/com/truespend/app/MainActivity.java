package com.truespend.app;

import android.content.Intent;
import android.os.Bundle;

import androidx.core.view.WindowCompat;

import com.getcapacitor.BridgeActivity;
import com.truespend.app.notification.NotificationCapturePlugin;
import com.truespend.app.security.SecurityBridgePlugin;
import com.truespend.app.updater.AppUpdaterPlugin;
import com.truespend.app.widget.WidgetBridgePlugin;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        initialPlugins.add(NotificationCapturePlugin.class);
        initialPlugins.add(AppUpdaterPlugin.class);
        initialPlugins.add(WidgetBridgePlugin.class);
        initialPlugins.add(SecurityBridgePlugin.class);
        super.onCreate(savedInstanceState);
        SecurityBridgePlugin.applySavedWindowSecurity(this);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        WidgetBridgePlugin.handleLaunchIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        WidgetBridgePlugin.handleLaunchIntent(intent);
    }
}
