package com.truespend.app.widget;

import android.content.Context;
import android.content.SharedPreferences;
import android.text.TextUtils;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public final class WidgetSnapshotStore {
    private static final String PREFS_NAME = "truespend_widget_snapshot";
    private static final String KEY_SNAPSHOT_JSON = "snapshot_json";
    private static final String KEY_SPEX_EDITION = "spex_edition";

    private WidgetSnapshotStore() {}

    public static void saveSpexEdition(Context context, String editionKey) {
        if (TextUtils.isEmpty(editionKey)) return;
        String clean = editionKey.trim().toLowerCase(Locale.US);
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_SPEX_EDITION, clean).apply();
    }

    public static String loadSpexEdition(Context context) {
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String val = prefs.getString(KEY_SPEX_EDITION, "vintage");
        return TextUtils.isEmpty(val) ? "vintage" : val.trim().toLowerCase(Locale.US);
    }

    public static void saveSnapshot(Context context, JSONObject snapshot) {
        if (snapshot == null) return;
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_SNAPSHOT_JSON, snapshot.toString()).apply();
        String edition = snapshot.optString("spexEditionKey", "");
        if (!TextUtils.isEmpty(edition)) {
            saveSpexEdition(context, edition);
        }
    }

    public static JSONObject loadSnapshot(Context context) {
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_SNAPSHOT_JSON, "");
        if (TextUtils.isEmpty(raw)) return null;
        try {
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return null;
        }
    }

    public static void clearSnapshot(Context context) {
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(KEY_SNAPSHOT_JSON).apply();
    }

    public static void saveFromBootstrapJson(Context context, String ownerUserId, JSONObject bootstrap) {
        if (bootstrap == null) return;
        JSONObject kpis = bootstrap.optJSONObject("kpis");
        if (kpis == null) return;

        JSONObject settings = bootstrap.optJSONObject("settings");
        String currency = settings != null ? settings.optString("baseCurrency", "MAD") : "MAD";
        if (TextUtils.isEmpty(currency)) currency = "MAD";

        JSONObject snapshot = new JSONObject();
        try {
            snapshot.put("signedIn", true);
            snapshot.put("ownerUserId", ownerUserId == null ? "" : ownerUserId);
            snapshot.put("currency", currency);
            snapshot.put("updatedAtMs", System.currentTimeMillis());

            snapshot.put("dailyRemaining", kpis.optDouble("dailyRemaining", 0));
            snapshot.put("dailyAllowance", kpis.optDouble("dailyAllowance", 0));
            snapshot.put("dailySpent", kpis.optDouble("dailySpent", 0));
            snapshot.put("dailyUsagePercent", kpis.optDouble("dailyUsagePercent", 0));
            snapshot.put("dailyStatus", kpis.optString("dailyStatus", "on_track"));
            snapshot.put("safeToSpend", kpis.optDouble("safeToSpend", 0));
            snapshot.put("daysUntilPayday", kpis.optInt("daysUntilPayday", 0));
            snapshot.put("runwayDays", kpis.optInt("runwayDays", 0));
            snapshot.put("healthScore", kpis.optInt("healthScore", 0));

            snapshot.put("totalLiquidity", kpis.optDouble("totalLiquidity", 0));
            snapshot.put("bankBalance", kpis.optDouble("bankBalance", 0));
            snapshot.put("cashOnHand", kpis.optDouble("cashOnHand", 0));
            JSONObject wb = kpis.optJSONObject("walletBalances");
            double savingsBal = wb != null ? wb.optDouble("Savings", 0) : 0;
            double investBal = wb != null ? wb.optDouble("Investment", 0) : 0;
            snapshot.put("savingsBalance", savingsBal);
            snapshot.put("investmentBalance", investBal);
            snapshot.put("monthlyIncome", kpis.optDouble("monthlyIncome", 0));
            snapshot.put("monthlyExpenses", kpis.optDouble("monthlyExpenses", 0));
            snapshot.put("netCashflow", kpis.optDouble("monthlyIncome", 0) - kpis.optDouble("monthlyExpenses", 0));
            snapshot.put("avgDailySpend", kpis.optDouble("avgDailySpend", 0));
            snapshot.put("pendingReceivables", kpis.optDouble("pendingReceivables", 0));
            snapshot.put("pendingPayables", kpis.optDouble("pendingPayables", 0));

            String periodStart = kpis.optString("financialPeriodStart", "");
            String periodEnd = kpis.optString("financialPeriodEnd", "");

            // Group cycle expenses by category for insights & budgets
            JSONArray txArr = bootstrap.optJSONArray("transactions");
            Map<String, Double> catSpend = new HashMap<>();
            double cycleExpenseSum = 0;
            List<JSONObject> recentTx = new ArrayList<>();

            if (txArr != null) {
                for (int i = 0; i < txArr.length(); i++) {
                    JSONObject tx = txArr.optJSONObject(i);
                    if (tx == null) continue;
                    String type = tx.optString("type", "Expense");
                    String created = tx.optString("createdAt", "");
                    String day = created.length() >= 10 ? created.substring(0, 10) : "";
                    double gross = parseDoubleSafe(tx.opt("amount"));
                    double reimb = parseDoubleSafe(tx.opt("reimbursableAmount"));
                    double net = "Expense".equalsIgnoreCase(type) ? Math.max(0, gross - Math.max(0, reimb)) : gross;

                    if (i < 4) {
                        JSONObject item = new JSONObject();
                        String title = tx.optString("notes", "").trim();
                        String cat = tx.optString("category", type).trim();
                        if (TextUtils.isEmpty(title)) title = cat;
                        item.put("title", title);
                        item.put("category", cat);
                        item.put("type", type);
                        item.put("amount", net);
                        recentTx.add(item);
                    }

                    boolean inPeriod = true;
                    if (!TextUtils.isEmpty(periodStart) && !TextUtils.isEmpty(day) && day.compareTo(periodStart.substring(0, Math.min(10, periodStart.length()))) < 0) {
                        inPeriod = false;
                    }
                    if (!TextUtils.isEmpty(periodEnd) && !TextUtils.isEmpty(day) && day.compareTo(periodEnd.substring(0, Math.min(10, periodEnd.length()))) > 0) {
                        inPeriod = false;
                    }
                    if (inPeriod && "Expense".equalsIgnoreCase(type) && net > 0) {
                        String cat = tx.optString("category", "Other");
                        if (TextUtils.isEmpty(cat)) cat = "Other";
                        catSpend.put(cat, (catSpend.containsKey(cat) ? catSpend.get(cat) : 0.0) + net);
                        cycleExpenseSum += net;
                    }
                }
            }

            // Top category insight
            String topCat = "";
            double topCatVal = 0;
            for (Map.Entry<String, Double> e : catSpend.entrySet()) {
                if (e.getValue() > topCatVal) {
                    topCatVal = e.getValue();
                    topCat = e.getKey();
                }
            }
            snapshot.put("topCategoryName", topCat);
            snapshot.put("topCategorySpent", topCatVal);
            double denom = cycleExpenseSum > 0 ? cycleExpenseSum : kpis.optDouble("monthlyExpenses", 0);
            int topPct = denom > 0 ? (int) Math.round((topCatVal / denom) * 100.0) : 0;
            snapshot.put("topCategoryPercent", Math.min(100, Math.max(0, topPct)));

            // Top budgets (from current month / latest year-month budgets)
            JSONArray budgetsArr = bootstrap.optJSONArray("budgets");
            List<JSONObject> budgetCards = new ArrayList<>();
            if (budgetsArr != null) {
                int maxYm = -1;
                for (int i = 0; i < budgetsArr.length(); i++) {
                    JSONObject b = budgetsArr.optJSONObject(i);
                    if (b == null) continue;
                    int ym = b.optInt("year", 0) * 100 + b.optInt("month", 0);
                    if (ym > maxYm) maxYm = ym;
                }
                for (int i = 0; i < budgetsArr.length(); i++) {
                    JSONObject b = budgetsArr.optJSONObject(i);
                    if (b == null) continue;
                    int ym = b.optInt("year", 0) * 100 + b.optInt("month", 0);
                    if (ym != maxYm) continue;
                    double limit = parseDoubleSafe(b.opt("amount")) + parseDoubleSafe(b.opt("rolloverAmount"));
                    if (limit <= 0) continue;
                    String cat = b.optString("category", "Category");
                    double spent = catSpend.containsKey(cat) ? catSpend.get(cat) : 0.0;
                    int pct = (int) Math.round((spent / limit) * 100.0);
                    JSONObject card = new JSONObject();
                    card.put("category", cat);
                    card.put("spent", spent);
                    card.put("limit", limit);
                    card.put("percent", pct);
                    budgetCards.add(card);
                }
                Collections.sort(budgetCards, new Comparator<JSONObject>() {
                    @Override
                    public int compare(JSONObject a, JSONObject b) {
                        int cmp = Integer.compare(b.optInt("percent", 0), a.optInt("percent", 0));
                        if (cmp != 0) return cmp;
                        return Double.compare(b.optDouble("spent", 0), a.optDouble("spent", 0));
                    }
                });
            }
            JSONArray topBudgetsJson = new JSONArray();
            for (int i = 0; i < Math.min(2, budgetCards.size()); i++) {
                topBudgetsJson.put(budgetCards.get(i));
            }
            snapshot.put("topBudgets", topBudgetsJson);

            JSONArray recentJson = new JSONArray();
            for (int i = 0; i < Math.min(3, recentTx.size()); i++) {
                recentJson.put(recentTx.get(i));
            }
            snapshot.put("recentTransactions", recentJson);

            saveSnapshot(context, snapshot);
        } catch (Exception ignored) {}
    }

    private static double parseDoubleSafe(Object val) {
        if (val == null) return 0;
        if (val instanceof Number) return ((Number) val).doubleValue();
        try {
            return Double.parseDouble(String.valueOf(val).trim());
        } catch (Exception e) {
            return 0;
        }
    }

    public static String formatWhole(double val) {
        DecimalFormatSymbols sym = new DecimalFormatSymbols(Locale.US);
        DecimalFormat df = new DecimalFormat("#,##0", sym);
        return df.format(Math.round(val));
    }

    public static String formatMoney(double val, String currency) {
        String c = TextUtils.isEmpty(currency) ? "MAD" : currency;
        return formatWhole(val) + " " + c;
    }

    public static String formatCompact(double val) {
        double abs = Math.abs(val);
        String sign = val < 0 ? "-" : "";
        if (abs >= 1_000_000) {
            return String.format(Locale.US, "%s%.1fm", sign, abs / 1_000_000.0);
        }
        if (abs >= 10_000) {
            return String.format(Locale.US, "%s%.1fk", sign, abs / 1_000.0);
        }
        return formatWhole(val);
    }

    public static String formatUpdatedLabel(long updatedAtMs) {
        if (updatedAtMs <= 0) return "Not synced yet";
        long diffMin = Math.max(0, (System.currentTimeMillis() - updatedAtMs) / 60_000L);
        if (diffMin < 1) return "Updated just now";
        if (diffMin < 60) return "Updated " + diffMin + "m ago";
        SimpleDateFormat sdf = new SimpleDateFormat("HH:mm", Locale.getDefault());
        return "Updated " + sdf.format(new Date(updatedAtMs));
    }
}
