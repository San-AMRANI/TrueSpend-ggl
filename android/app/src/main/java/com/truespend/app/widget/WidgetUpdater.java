package com.truespend.app.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.text.TextUtils;
import android.view.View;
import android.widget.RemoteViews;

import androidx.core.content.ContextCompat;

import android.graphics.Bitmap;
import com.truespend.app.MainActivity;
import com.truespend.app.R;
import com.truespend.app.live.LiveVoiceOverlayActivity;
import com.truespend.app.live.SpexLiveCallService;
import com.truespend.app.live.SpexSpriteLoader;

import org.json.JSONArray;
import org.json.JSONObject;

public final class WidgetUpdater {
    public static final String EXTRA_WIDGET_ACTION = "truespend_widget_action";

    public static final String ACTION_OPEN_OVERVIEW = "open_overview";
    public static final String ACTION_OPEN_ACCOUNTS = "open_accounts";
    public static final String ACTION_OPEN_TRANSACTIONS = "open_transactions";
    public static final String ACTION_OPEN_BUDGETS = "open_budgets";
    public static final String ACTION_OPEN_INVESTMENTS = "open_investments";
    public static final String ACTION_OPEN_AI = "open_chat";
    public static final String ACTION_OPEN_LIVE_CALL = "open_live_call";
    public static final String ACTION_OPEN_QUICK_LOG = "open_quick_log";
    public static final String ACTION_QUICK_EXPENSE = "quick_expense";
    public static final String ACTION_QUICK_INCOME = "quick_income";

    private WidgetUpdater() {}

    public static void updateAllWidgets(Context context) {
        Context appContext = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(appContext);
        JSONObject snapshot = WidgetSnapshotStore.loadSnapshot(appContext);

        int[] pulseIds = manager.getAppWidgetIds(new ComponentName(appContext, DailyPulseWidgetProvider.class));
        if (pulseIds != null && pulseIds.length > 0) {
            updateDailyPulse(appContext, manager, pulseIds, snapshot);
        }

        int[] wealthIds = manager.getAppWidgetIds(new ComponentName(appContext, WealthCashflowWidgetProvider.class));
        if (wealthIds != null && wealthIds.length > 0) {
            updateWealthCashflow(appContext, manager, wealthIds, snapshot);
        }

        int[] spendIds = manager.getAppWidgetIds(new ComponentName(appContext, SpendInsightsWidgetProvider.class));
        if (spendIds != null && spendIds.length > 0) {
            updateSpendInsights(appContext, manager, spendIds, snapshot);
        }

        int[] glanceIds = manager.getAppWidgetIds(new ComponentName(appContext, QuickGlanceWidgetProvider.class));
        if (glanceIds != null && glanceIds.length > 0) {
            updateQuickGlance(appContext, manager, glanceIds, snapshot);
        }

        int[] spexLiveIds = manager.getAppWidgetIds(new ComponentName(appContext, SpexLiveCallWidgetProvider.class));
        if (spexLiveIds != null && spexLiveIds.length > 0) {
            updateSpexLive(appContext, manager, spexLiveIds, snapshot);
        }
    }

    public static boolean hasAnyActiveWidgets(Context context) {
        Context appContext = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(appContext);
        Class<?>[] providers = new Class<?>[] {
            DailyPulseWidgetProvider.class,
            WealthCashflowWidgetProvider.class,
            SpendInsightsWidgetProvider.class,
            QuickGlanceWidgetProvider.class,
            SpexLiveCallWidgetProvider.class
        };
        for (Class<?> cls : providers) {
            int[] ids = manager.getAppWidgetIds(new ComponentName(appContext, cls));
            if (ids != null && ids.length > 0) return true;
        }
        return false;
    }

    public static JSONObject getWidgetStatusJson(Context context) {
        Context appContext = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(appContext);
        JSONObject out = new JSONObject();
        try {
            boolean pinSupported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && manager.isRequestPinAppWidgetSupported();
            out.put("pinSupported", pinSupported);

            JSONObject counts = new JSONObject();
            counts.put("daily_pulse", manager.getAppWidgetIds(new ComponentName(appContext, DailyPulseWidgetProvider.class)).length);
            counts.put("wealth_cashflow", manager.getAppWidgetIds(new ComponentName(appContext, WealthCashflowWidgetProvider.class)).length);
            counts.put("spend_insights", manager.getAppWidgetIds(new ComponentName(appContext, SpendInsightsWidgetProvider.class)).length);
            counts.put("quick_glance", manager.getAppWidgetIds(new ComponentName(appContext, QuickGlanceWidgetProvider.class)).length);
            counts.put("spex_live", manager.getAppWidgetIds(new ComponentName(appContext, SpexLiveCallWidgetProvider.class)).length);
            out.put("pinnedCounts", counts);

            JSONObject snap = WidgetSnapshotStore.loadSnapshot(appContext);
            out.put("hasSnapshot", snap != null && snap.optBoolean("signedIn", false));
            out.put("updatedAtMs", snap != null ? snap.optLong("updatedAtMs", 0) : 0);
        } catch (Exception ignored) {}
        return out;
    }

    public static boolean requestPinWidget(Context context, String widgetType) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        Context appContext = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(appContext);
        if (!manager.isRequestPinAppWidgetSupported()) return false;

        Class<?> cls;
        switch (widgetType) {
            case "wealth_cashflow":
                cls = WealthCashflowWidgetProvider.class;
                break;
            case "spend_insights":
                cls = SpendInsightsWidgetProvider.class;
                break;
            case "quick_glance":
                cls = QuickGlanceWidgetProvider.class;
                break;
            case "spex_live":
                cls = SpexLiveCallWidgetProvider.class;
                break;
            case "daily_pulse":
            default:
                cls = DailyPulseWidgetProvider.class;
                break;
        }
        return manager.requestPinAppWidget(new ComponentName(appContext, cls), null, null);
    }

    private static PendingIntent launchPendingIntent(Context context, String action, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction("com.truespend.app.WIDGET_ACTION." + action);
        intent.putExtra(EXTRA_WIDGET_ACTION, action);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static PendingIntent refreshPendingIntent(Context context, int requestCode) {
        Intent intent = new Intent(context, WidgetActionReceiver.class);
        intent.setAction(WidgetActionReceiver.ACTION_REFRESH);
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static void applySignedOutToggle(RemoteViews views, boolean signedIn) {
        views.setViewVisibility(R.id.content_container, signedIn ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.signed_out_container, signedIn ? View.GONE : View.VISIBLE);
    }

    private static void setTriProgress(
        RemoteViews views,
        int emeraldId,
        int amberId,
        int roseId,
        int pct,
        String tone
    ) {
        int clamped = Math.max(0, Math.min(100, pct));
        views.setViewVisibility(emeraldId, "emerald".equals(tone) ? View.VISIBLE : View.GONE);
        views.setViewVisibility(amberId, "amber".equals(tone) ? View.VISIBLE : View.GONE);
        views.setViewVisibility(roseId, "rose".equals(tone) ? View.VISIBLE : View.GONE);
        if ("rose".equals(tone)) {
            views.setProgressBar(roseId, 100, clamped, false);
        } else if ("amber".equals(tone)) {
            views.setProgressBar(amberId, 100, clamped, false);
        } else {
            views.setProgressBar(emeraldId, 100, clamped, false);
        }
    }

    private static void updateDailyPulse(Context context, AppWidgetManager manager, int[] ids, JSONObject snap) {
        boolean signedIn = snap != null && snap.optBoolean("signedIn", false);
        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_daily_pulse);
            views.setOnClickPendingIntent(R.id.widget_root, launchPendingIntent(context, ACTION_OPEN_OVERVIEW, 101));
            views.setOnClickPendingIntent(R.id.btn_refresh, refreshPendingIntent(context, 102));
            applySignedOutToggle(views, signedIn);

            if (signedIn) {
                String currency = snap.optString("currency", "MAD");
                double remaining = snap.optDouble("dailyRemaining", 0);
                double allowance = snap.optDouble("dailyAllowance", 0);
                double spent = snap.optDouble("dailySpent", 0);
                int pct = (int) Math.round(snap.optDouble("dailyUsagePercent", 0));
                String status = snap.optString("dailyStatus", "on_track");
                int health = snap.optInt("healthScore", 0);
                int daysPayday = snap.optInt("daysUntilPayday", 0);

                views.setTextViewText(R.id.dp_health_pill, "Score " + health);
                views.setTextViewText(
                    R.id.dp_hero_amount,
                    remaining >= 0
                        ? WidgetSnapshotStore.formatMoney(remaining, currency) + " left"
                        : "-" + WidgetSnapshotStore.formatMoney(Math.abs(remaining), currency) + " over"
                );

                String tone = "emerald";
                String badgeText = "ON TRACK";
                int badgeBg = R.drawable.widget_pill_emerald;
                int badgeColor = ContextCompat.getColor(context, R.color.widget_emerald);

                if ("critical".equalsIgnoreCase(status) || pct >= 100 || remaining < 0) {
                    tone = "rose";
                    badgeText = "OVER DAILY";
                    badgeBg = R.drawable.widget_pill_rose;
                    badgeColor = ContextCompat.getColor(context, R.color.widget_rose);
                } else if ("warning".equalsIgnoreCase(status) || pct >= 75) {
                    tone = "amber";
                    badgeText = "CAUTION";
                    badgeBg = R.drawable.widget_pill_amber;
                    badgeColor = ContextCompat.getColor(context, R.color.widget_amber);
                }

                views.setTextViewText(R.id.dp_status_pill, badgeText);
                views.setInt(R.id.dp_status_pill, "setBackgroundResource", badgeBg);
                views.setTextColor(R.id.dp_status_pill, badgeColor);
                setTriProgress(views, R.id.dp_progress_emerald, R.id.dp_progress_amber, R.id.dp_progress_rose, pct, tone);

                long updatedAtMs = snap.optLong("updatedAtMs", 0);
                boolean isStale = updatedAtMs > 0 && (System.currentTimeMillis() - updatedAtMs) > 30L * 60_000L;
                String sub = "Spent " + WidgetSnapshotStore.formatWhole(spent)
                    + " / " + WidgetSnapshotStore.formatWhole(allowance) + " " + currency
                    + (daysPayday > 0 ? " · " + daysPayday + "d payday" : " · Payday soon")
                    + (isStale ? " · " + WidgetSnapshotStore.formatUpdatedLabel(updatedAtMs) : "");
                views.setTextViewText(R.id.dp_subline, sub);

                views.setOnClickPendingIntent(R.id.btn_quick_expense, launchPendingIntent(context, ACTION_QUICK_EXPENSE, 103));
                views.setOnClickPendingIntent(R.id.btn_quick_income, launchPendingIntent(context, ACTION_QUICK_INCOME, 104));
                views.setOnClickPendingIntent(R.id.btn_open_ai, launchPendingIntent(context, ACTION_OPEN_AI, 105));
            }
            manager.updateAppWidget(id, views);
        }
    }

    private static void updateWealthCashflow(Context context, AppWidgetManager manager, int[] ids, JSONObject snap) {
        boolean signedIn = snap != null && snap.optBoolean("signedIn", false);
        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_wealth_cashflow);
            views.setOnClickPendingIntent(R.id.widget_root, launchPendingIntent(context, ACTION_OPEN_ACCOUNTS, 201));
            views.setOnClickPendingIntent(R.id.btn_refresh, refreshPendingIntent(context, 202));
            applySignedOutToggle(views, signedIn);

            if (signedIn) {
                String currency = snap.optString("currency", "MAD");
                double liquidity = snap.optDouble("totalLiquidity", 0);
                double safePool = snap.optDouble("safeToSpend", 0);
                double bank = snap.optDouble("bankBalance", 0);
                double cash = snap.optDouble("cashOnHand", 0);
                double savings = snap.optDouble("savingsBalance", 0);
                double income = snap.optDouble("monthlyIncome", 0);
                double expense = snap.optDouble("monthlyExpenses", 0);
                double net = income - expense;
                int runway = snap.optInt("runwayDays", 0);

                views.setTextViewText(R.id.wc_runway_pill, runway > 0 ? (runway + "d runway") : "Cycle live");
                views.setTextViewText(R.id.wc_liquidity_hero, WidgetSnapshotStore.formatMoney(liquidity, currency));
                views.setTextViewText(R.id.wc_safe_pool, "Safe: " + WidgetSnapshotStore.formatCompact(safePool));

                views.setTextViewText(R.id.wc_bank_val, WidgetSnapshotStore.formatCompact(bank));
                views.setTextViewText(R.id.wc_cash_val, WidgetSnapshotStore.formatCompact(cash));
                views.setTextViewText(R.id.wc_savings_val, WidgetSnapshotStore.formatCompact(savings));

                views.setTextViewText(R.id.wc_flow_in, "In +" + WidgetSnapshotStore.formatCompact(income));
                views.setTextViewText(R.id.wc_flow_out, "Out -" + WidgetSnapshotStore.formatCompact(expense));
                views.setTextViewText(R.id.wc_flow_net, "Net " + (net >= 0 ? "+" : "") + WidgetSnapshotStore.formatCompact(net));
                views.setTextColor(
                    R.id.wc_flow_net,
                    ContextCompat.getColor(context, net >= 0 ? R.color.widget_emerald : R.color.widget_rose)
                );

                views.setOnClickPendingIntent(R.id.wc_tile_bank, launchPendingIntent(context, ACTION_OPEN_ACCOUNTS, 203));
                views.setOnClickPendingIntent(R.id.wc_tile_cash, launchPendingIntent(context, ACTION_OPEN_ACCOUNTS, 204));
                views.setOnClickPendingIntent(R.id.wc_tile_savings, launchPendingIntent(context, ACTION_OPEN_ACCOUNTS, 205));
            }
            manager.updateAppWidget(id, views);
        }
    }

    private static void updateSpendInsights(Context context, AppWidgetManager manager, int[] ids, JSONObject snap) {
        boolean signedIn = snap != null && snap.optBoolean("signedIn", false);
        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_spend_insights);
            views.setOnClickPendingIntent(R.id.widget_root, launchPendingIntent(context, ACTION_OPEN_TRANSACTIONS, 301));
            views.setOnClickPendingIntent(R.id.btn_refresh, refreshPendingIntent(context, 302));
            applySignedOutToggle(views, signedIn);

            if (signedIn) {
                String currency = snap.optString("currency", "MAD");
                double cycleSpent = snap.optDouble("monthlyExpenses", 0);
                double avgDaily = snap.optDouble("avgDailySpend", 0);
                String topCat = snap.optString("topCategoryName", "");
                double topCatVal = snap.optDouble("topCategorySpent", 0);
                int topCatPct = snap.optInt("topCategoryPercent", 0);

                views.setTextViewText(R.id.si_avg_pill, "Avg " + WidgetSnapshotStore.formatWhole(avgDaily) + "/d");
                views.setTextViewText(R.id.si_cycle_spent, WidgetSnapshotStore.formatMoney(cycleSpent, currency));
                if (!TextUtils.isEmpty(topCat) && topCatVal > 0) {
                    views.setTextViewText(
                        R.id.si_insight_text,
                        "Top: " + topCat + " · " + WidgetSnapshotStore.formatWhole(topCatVal) + " (" + topCatPct + "%)"
                    );
                } else {
                    views.setTextViewText(R.id.si_insight_text, "No expenses logged in cycle yet");
                }

                JSONArray topBudgets = snap.optJSONArray("topBudgets");
                bindBudgetRow(
                    context, views, topBudgets, 0, currency,
                    R.id.si_budget_1, R.id.si_b1_name, R.id.si_b1_vals,
                    R.id.si_b1_prog_emerald, R.id.si_b1_prog_amber, R.id.si_b1_prog_rose
                );
                bindBudgetRow(
                    context, views, topBudgets, 1, currency,
                    R.id.si_budget_2, R.id.si_b2_name, R.id.si_b2_vals,
                    R.id.si_b2_prog_emerald, R.id.si_b2_prog_amber, R.id.si_b2_prog_rose
                );

                JSONArray recentTx = snap.optJSONArray("recentTransactions");
                bindTxRow(context, views, recentTx, 0, currency, R.id.si_tx_1, R.id.si_tx1_title, R.id.si_tx1_amount);
                bindTxRow(context, views, recentTx, 1, currency, R.id.si_tx_2, R.id.si_tx2_title, R.id.si_tx2_amount);
                bindTxRow(context, views, recentTx, 2, currency, R.id.si_tx_3, R.id.si_tx3_title, R.id.si_tx3_amount);

                views.setTextViewText(R.id.si_updated_at, WidgetSnapshotStore.formatUpdatedLabel(snap.optLong("updatedAtMs", 0)));
                views.setOnClickPendingIntent(R.id.btn_open_budgets, launchPendingIntent(context, ACTION_OPEN_BUDGETS, 303));
                views.setOnClickPendingIntent(R.id.btn_quick_expense, launchPendingIntent(context, ACTION_QUICK_EXPENSE, 304));
            }
            manager.updateAppWidget(id, views);
        }
    }

    private static void bindBudgetRow(
        Context context,
        RemoteViews views,
        JSONArray budgets,
        int index,
        String currency,
        int containerId,
        int nameId,
        int valsId,
        int progEmerald,
        int progAmber,
        int progRose
    ) {
        JSONObject item = (budgets != null && index < budgets.length()) ? budgets.optJSONObject(index) : null;
        if (item == null) {
            views.setViewVisibility(containerId, View.GONE);
            return;
        }
        views.setViewVisibility(containerId, View.VISIBLE);
        String name = item.optString("category", "Budget");
        double spent = item.optDouble("spent", 0);
        double limit = item.optDouble("limit", 0);
        int pct = item.optInt("percent", 0);
        views.setTextViewText(nameId, name);
        views.setTextViewText(valsId, WidgetSnapshotStore.formatWhole(spent) + " / " + WidgetSnapshotStore.formatWhole(limit) + " " + currency);
        String tone = pct >= 100 ? "rose" : (pct >= 80 ? "amber" : "emerald");
        setTriProgress(views, progEmerald, progAmber, progRose, pct, tone);
    }

    private static void bindTxRow(
        Context context,
        RemoteViews views,
        JSONArray txs,
        int index,
        String currency,
        int containerId,
        int titleId,
        int amountId
    ) {
        JSONObject tx = (txs != null && index < txs.length()) ? txs.optJSONObject(index) : null;
        if (tx == null) {
            views.setViewVisibility(containerId, View.GONE);
            return;
        }
        views.setViewVisibility(containerId, View.VISIBLE);
        String title = tx.optString("title", "Transaction");
        String category = tx.optString("category", "");
        String type = tx.optString("type", "Expense");
        double amount = tx.optDouble("amount", 0);

        String label = (!TextUtils.isEmpty(category) && !category.equalsIgnoreCase(title))
            ? title + " · " + category
            : title;
        views.setTextViewText(titleId, label);

        boolean isIncome = "Income".equalsIgnoreCase(type);
        boolean isTransfer = "Transfer".equalsIgnoreCase(type);
        String prefix = isIncome ? "+" : (isTransfer ? "" : "-");
        views.setTextViewText(amountId, prefix + WidgetSnapshotStore.formatMoney(amount, currency));
        int colorRes = isIncome ? R.color.widget_emerald : (isTransfer ? R.color.widget_indigo : R.color.widget_rose);
        views.setTextColor(amountId, ContextCompat.getColor(context, colorRes));
    }

    private static void updateQuickGlance(Context context, AppWidgetManager manager, int[] ids, JSONObject snap) {
        boolean signedIn = snap != null && snap.optBoolean("signedIn", false);
        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick_glance);
            views.setOnClickPendingIntent(R.id.widget_root, launchPendingIntent(context, ACTION_OPEN_OVERVIEW, 401));
            views.setOnClickPendingIntent(R.id.btn_quick_expense, launchPendingIntent(context, ACTION_QUICK_EXPENSE, 402));
            applySignedOutToggle(views, signedIn);

            if (signedIn) {
                String currency = snap.optString("currency", "MAD");
                double remaining = snap.optDouble("dailyRemaining", 0);
                int pct = (int) Math.round(snap.optDouble("dailyUsagePercent", 0));
                String status = snap.optString("dailyStatus", "on_track");
                int health = snap.optInt("healthScore", 0);
                int daysPayday = snap.optInt("daysUntilPayday", 0);

                views.setTextViewText(R.id.qg_amount, WidgetSnapshotStore.formatWhole(remaining));
                views.setTextViewText(R.id.qg_currency_label, currency + (remaining >= 0 ? " left today" : " over today"));

                String tone = "emerald";
                int footerColor = ContextCompat.getColor(context, R.color.widget_emerald);
                if ("critical".equalsIgnoreCase(status) || pct >= 100 || remaining < 0) {
                    tone = "rose";
                    footerColor = ContextCompat.getColor(context, R.color.widget_rose);
                } else if ("warning".equalsIgnoreCase(status) || pct >= 75) {
                    tone = "amber";
                    footerColor = ContextCompat.getColor(context, R.color.widget_amber);
                }
                setTriProgress(views, R.id.qg_progress_emerald, R.id.qg_progress_amber, R.id.qg_progress_rose, pct, tone);
                long qgUpdatedAtMs = snap.optLong("updatedAtMs", 0);
                boolean qgStale = qgUpdatedAtMs > 0 && (System.currentTimeMillis() - qgUpdatedAtMs) > 60L * 60_000L;
                String footerText = qgStale
                    ? WidgetSnapshotStore.formatUpdatedLabel(qgUpdatedAtMs)
                    : (health + " pts · " + (daysPayday > 0 ? daysPayday + "d payday" : "Payday"));
                views.setTextViewText(R.id.qg_footer, footerText);
                views.setTextColor(R.id.qg_footer, footerColor);
            }
            manager.updateAppWidget(id, views);
        }
    }

    private static PendingIntent liveOverlayPendingIntent(Context context, int requestCode) {
        Intent intent = new Intent(context, LiveVoiceOverlayActivity.class);
        intent.setAction("com.truespend.app.LIVE_OVERLAY");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static PendingIntent liveStopServicePendingIntent(Context context, int requestCode) {
        Intent intent = new Intent(context, SpexLiveCallService.class);
        intent.setAction(SpexLiveCallService.ACTION_STOP);
        return PendingIntent.getService(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static void updateSpexLive(Context context, AppWidgetManager manager, int[] ids, JSONObject snap) {
        boolean signedIn = snap != null && snap.optBoolean("signedIn", false);
        SpexLiveCallService.LiveCallState liveState = SpexLiveCallService.getCurrentState();
        boolean callActive = liveState != null && liveState.active;

        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_spex_live);
            PendingIntent openOverlayPi = liveOverlayPendingIntent(context, 501);
            PendingIntent stopCallPi = liveStopServicePendingIntent(context, 502);

            if (!signedIn && !callActive) {
                views.setOnClickPendingIntent(R.id.widget_root, launchPendingIntent(context, ACTION_OPEN_OVERVIEW, 503));
                applySignedOutToggle(views, false);
                views.setTextViewText(R.id.sl_status_pill, "OFFLINE");
                views.setInt(R.id.sl_status_pill, "setBackgroundResource", R.drawable.widget_pill_subtle);
                views.setTextColor(R.id.sl_status_pill, ContextCompat.getColor(context, R.color.widget_text_muted));
                manager.updateAppWidget(id, views);
                continue;
            }

            applySignedOutToggle(views, true);
            views.setOnClickPendingIntent(R.id.widget_root, openOverlayPi);
            views.setOnClickPendingIntent(R.id.btn_spex_talk, openOverlayPi);
            views.setOnClickPendingIntent(R.id.btn_spex_open, openOverlayPi);
            views.setOnClickPendingIntent(R.id.btn_spex_end, stopCallPi);

            if (callActive) {
                views.setViewVisibility(R.id.sl_idle_container, View.GONE);
                views.setViewVisibility(R.id.sl_active_container, View.VISIBLE);

                String badgeText = "LIVE";
                int badgeBg = R.drawable.widget_pill_emerald;
                int badgeColor = ContextCompat.getColor(context, R.color.widget_emerald);
                int poseRow = SpexSpriteLoader.ROW_IDLE;
                int poseCol = 0;

                if ("speaking".equals(liveState.status)) {
                    badgeText = "SPEAKING";
                    badgeBg = R.drawable.widget_pill_indigo;
                    badgeColor = ContextCompat.getColor(context, R.color.widget_indigo);
                    poseRow = SpexSpriteLoader.ROW_WAVING;
                    poseCol = 1;
                } else if ("thinking".equals(liveState.status)) {
                    badgeText = "THINKING";
                    badgeBg = R.drawable.widget_pill_amber;
                    badgeColor = ContextCompat.getColor(context, R.color.widget_amber);
                    poseRow = SpexSpriteLoader.ROW_RUNNING;
                    poseCol = 2;
                } else if ("hearing".equals(liveState.status) || liveState.manualRecording) {
                    badgeText = "HEARING";
                    badgeBg = R.drawable.widget_pill_emerald;
                    badgeColor = ContextCompat.getColor(context, R.color.widget_emerald);
                    poseRow = SpexSpriteLoader.ROW_WAITING;
                    poseCol = 2;
                } else if ("muted".equals(liveState.status) || liveState.muted) {
                    badgeText = "MUTED";
                    badgeBg = R.drawable.widget_pill_amber;
                    badgeColor = ContextCompat.getColor(context, R.color.widget_amber);
                    poseRow = SpexSpriteLoader.ROW_IDLE;
                    poseCol = 0;
                } else if ("error".equals(liveState.status)) {
                    badgeText = "NOTICE";
                    badgeBg = R.drawable.widget_pill_rose;
                    badgeColor = ContextCompat.getColor(context, R.color.widget_rose);
                    poseRow = SpexSpriteLoader.ROW_FAILED;
                    poseCol = 2;
                } else if (!TextUtils.isEmpty(liveState.lastActionSummary) && liveState.lastActionOk) {
                    poseRow = SpexSpriteLoader.ROW_JUMPING;
                    poseCol = 2;
                }

                Bitmap activePose = SpexSpriteLoader.cropWidgetPose(context, poseRow, poseCol, 128);
                if (activePose != null) {
                    views.setImageViewBitmap(R.id.sl_pet_avatar_active, activePose);
                }

                views.setTextViewText(R.id.sl_status_pill, badgeText);
                views.setInt(R.id.sl_status_pill, "setBackgroundResource", badgeBg);
                views.setTextColor(R.id.sl_status_pill, badgeColor);

                String caption = "Listening — speak to Spex";
                if (!TextUtils.isEmpty(liveState.lastActionSummary)) {
                    caption = (liveState.lastActionOk ? "✓ " : "✕ ") + liveState.lastActionSummary;
                } else if (!TextUtils.isEmpty(liveState.assistantCaption)) {
                    caption = liveState.assistantCaption;
                } else if (!TextUtils.isEmpty(liveState.userCaption)) {
                    caption = "You: " + liveState.userCaption;
                }
                views.setTextViewText(R.id.sl_active_caption, caption);
            } else {
                views.setViewVisibility(R.id.sl_idle_container, View.VISIBLE);
                views.setViewVisibility(R.id.sl_active_container, View.GONE);

                views.setImageViewResource(R.id.sl_pet_avatar, R.drawable.spex_pet_still);
                views.setTextViewText(R.id.sl_status_pill, "READY");
                views.setInt(R.id.sl_status_pill, "setBackgroundResource", R.drawable.widget_pill_indigo);
                views.setTextColor(R.id.sl_status_pill, ContextCompat.getColor(context, R.color.widget_indigo));

                if (snap != null) {
                    String currency = snap.optString("currency", "MAD");
                    double remaining = snap.optDouble("dailyRemaining", 0);
                    String footer = remaining >= 0
                        ? WidgetSnapshotStore.formatWhole(remaining) + " " + currency + " left today"
                        : "-" + WidgetSnapshotStore.formatWhole(Math.abs(remaining)) + " " + currency + " over today";
                    views.setTextViewText(R.id.sl_idle_footer, footer);
                    views.setTextColor(
                        R.id.sl_idle_footer,
                        ContextCompat.getColor(context, remaining >= 0 ? R.color.widget_emerald : R.color.widget_rose)
                    );
                }
            }
            manager.updateAppWidget(id, views);
        }
    }
}
