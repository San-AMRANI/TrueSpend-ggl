package com.truespend.app.live;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.View;

import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;

import com.truespend.app.R;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native Android replica of the in-app LiveVoiceSessionModal center stage:
 * 60fps reactive dual-ring acoustic halo + 36-bar radial waveform + animated 8x11 SPEX pet sprite.
 */
public class SpexLiveStageView extends View {
    private static final ExecutorService LOADER_EXEC = Executors.newSingleThreadExecutor();
    private static final int WAVE_BAR_COUNT = 36;

    private final Paint auraPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint wavePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint medallionFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint medallionBorderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint bitmapPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);

    private final Rect srcRect = new Rect();
    private final RectF dstRect = new RectF();

    private volatile Bitmap spriteSheet;
    private volatile Bitmap fallbackStill;

    private String callStatus = "listening";
    private float targetMicEnergy = 0f;
    private float smoothedEnergy = 0f;

    private long transientJumpUntilMs = 0L;
    private boolean animating = false;
    private int currentFrame = 0;
    private int lastAnimRow = -1;
    private long lastSpriteStepMs = 0L;

    private final Runnable frameTicker = new Runnable() {
        @Override
        public void run() {
            if (!animating) return;
            invalidate();
            postOnAnimation(this);
        }
    };

    public SpexLiveStageView(Context context) {
        super(context);
        init(context);
    }

    public SpexLiveStageView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        init(context);
    }

    public SpexLiveStageView(Context context, @Nullable AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init(context);
    }

    private void init(Context context) {
        ringPaint.setStyle(Paint.Style.STROKE);
        medallionFillPaint.setStyle(Paint.Style.FILL);
        medallionBorderPaint.setStyle(Paint.Style.STROKE);
        wavePaint.setStyle(Paint.Style.STROKE);
        wavePaint.setStrokeCap(Paint.Cap.ROUND);

        fallbackStill = SpexSpriteLoader.getStillFallback(context);
        setClickable(true);
        setOnClickListener(v -> triggerCelebrationJump(1100L));
    }

    public void setCallStatus(@Nullable String status) {
        this.callStatus = status != null ? status : "listening";
    }

    public void setMicLevelPercent(int levelPercent) {
        int clamped = Math.max(0, Math.min(100, levelPercent));
        this.targetMicEnergy = clamped / 100f;
    }

    public void triggerCelebrationJump(long durationMs) {
        this.transientJumpUntilMs = SystemClock.uptimeMillis() + Math.max(600L, durationMs);
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (spriteSheet == null || spriteSheet.isRecycled()) {
            final Context appContext = getContext().getApplicationContext();
            LOADER_EXEC.execute(() -> {
                Bitmap loaded = SpexSpriteLoader.getSpritesheet(appContext);
                if (loaded != null && !loaded.isRecycled()) {
                    spriteSheet = loaded;
                    postInvalidate();
                }
            });
        }
        animating = true;
        removeCallbacks(frameTicker);
        postOnAnimation(frameTicker);
    }

    @Override
    protected void onDetachedFromWindow() {
        animating = false;
        removeCallbacks(frameTicker);
        super.onDetachedFromWindow();
    }

    private int resolveAccentColor() {
        if ("speaking".equals(callStatus)) {
            return Color.parseColor("#6366F1"); // Indigo
        }
        if ("thinking".equals(callStatus)) {
            return Color.parseColor("#F59E0B"); // Amber
        }
        if ("error".equals(callStatus)) {
            return Color.parseColor("#F43F5E"); // Rose
        }
        if ("muted".equals(callStatus)) {
            return Color.parseColor("#64748B"); // Slate
        }
        return Color.parseColor("#10B981"); // Emerald (listening / hearing)
    }

    private int resolveAnimationRow(long nowMs) {
        if (nowMs < transientJumpUntilMs) {
            return SpexSpriteLoader.ROW_JUMPING;
        }
        if ("thinking".equals(callStatus)) {
            return SpexSpriteLoader.ROW_RUNNING;
        }
        if ("speaking".equals(callStatus)) {
            return SpexSpriteLoader.ROW_WAVING;
        }
        if ("hearing".equals(callStatus)) {
            return SpexSpriteLoader.ROW_WAITING;
        }
        if ("error".equals(callStatus)) {
            return SpexSpriteLoader.ROW_FAILED;
        }
        return SpexSpriteLoader.ROW_IDLE;
    }

    private static int framesForRow(int row) {
        switch (row) {
            case SpexSpriteLoader.ROW_WAVING:
                return 4;
            case SpexSpriteLoader.ROW_JUMPING:
                return 5;
            case SpexSpriteLoader.ROW_FAILED:
                return 8;
            case SpexSpriteLoader.ROW_WAITING:
            case SpexSpriteLoader.ROW_RUNNING:
            case SpexSpriteLoader.ROW_IDLE:
            default:
                return 6;
        }
    }

    private static int fpsForRow(int row) {
        switch (row) {
            case SpexSpriteLoader.ROW_JUMPING:
            case SpexSpriteLoader.ROW_RUNNING:
                return 8;
            case SpexSpriteLoader.ROW_WAVING:
            case SpexSpriteLoader.ROW_WAITING:
            case SpexSpriteLoader.ROW_FAILED:
                return 7;
            case SpexSpriteLoader.ROW_IDLE:
            default:
                return 6;
        }
    }

    private static int withAlpha(int rgbColor, int alpha) {
        return Color.argb(
            Math.max(0, Math.min(255, alpha)),
            Color.red(rgbColor),
            Color.green(rgbColor),
            Color.blue(rgbColor)
        );
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int width = getWidth();
        int height = getHeight();
        if (width <= 0 || height <= 0) return;

        long now = SystemClock.uptimeMillis();
        float tSec = now / 1000f;
        float cx = width * 0.5f;
        float cy = height * 0.5f;
        float minDim = Math.min(width, height);
        float density = getResources().getDisplayMetrics().density;

        // Compute reactive energy smoothly
        float desiredEnergy;
        if ("speaking".equals(callStatus)) {
            desiredEnergy = 0.45f
                + 0.25f * (float) Math.sin(tSec * 7.2)
                + 0.15f * (float) Math.sin(tSec * 12.6);
        } else if ("thinking".equals(callStatus)) {
            desiredEnergy = 0.28f + 0.14f * (float) Math.sin(tSec * 4.5);
        } else if ("hearing".equals(callStatus)) {
            desiredEnergy = Math.max(0.32f, targetMicEnergy);
        } else if ("muted".equals(callStatus) || "error".equals(callStatus)) {
            desiredEnergy = 0.06f;
        } else {
            desiredEnergy = Math.max(0.10f + 0.04f * (float) Math.sin(tSec * 2.2), targetMicEnergy * 0.85f);
        }
        smoothedEnergy += (desiredEnergy - smoothedEnergy) * 0.18f;

        int accent = resolveAccentColor();
        boolean isJumping = now < transientJumpUntilMs;
        float medallionRadius = minDim * 0.30f;
        float scalePop = isJumping ? 1.05f : ("speaking".equals(callStatus) ? 1.03f : ("hearing".equals(callStatus) ? 1.02f : 1.0f));
        float activeRadius = medallionRadius * scalePop;

        // 1. Soft outer ambient breathing aura
        float outerAuraR = activeRadius + minDim * (0.11f + smoothedEnergy * 0.08f);
        auraPaint.setColor(withAlpha(accent, (int) (26 + smoothedEnergy * 38)));
        canvas.drawCircle(cx, cy, outerAuraR, auraPaint);

        // 2. Dual concentric acoustic halo rings
        ringPaint.setStrokeWidth(1.5f * density);
        ringPaint.setColor(withAlpha(accent, (int) (55 + smoothedEnergy * 75)));
        canvas.drawCircle(cx, cy, activeRadius + minDim * (0.065f + smoothedEnergy * 0.045f), ringPaint);

        ringPaint.setStrokeWidth(1.0f * density);
        ringPaint.setColor(withAlpha(accent, (int) (32 + smoothedEnergy * 45)));
        canvas.drawCircle(cx, cy, activeRadius + minDim * (0.135f + smoothedEnergy * 0.05f), ringPaint);

        // 3. 36-bar circular radial acoustic waveform around the medallion
        wavePaint.setStrokeWidth(2.2f * density);
        float barBaseR = activeRadius + 6f * density;
        float maxBarLen = minDim * 0.11f;
        for (int i = 0; i < WAVE_BAR_COUNT; i++) {
            double angle = (i * 2.0 * Math.PI / WAVE_BAR_COUNT) - Math.PI / 2.0;
            float waveMod = 0.5f
                + 0.32f * (float) Math.sin(tSec * 5.8 + i * 0.55)
                + 0.18f * (float) Math.cos(tSec * 8.4 - i * 0.85);
            float barLen = (2.5f * density) + (maxBarLen * smoothedEnergy * Math.max(0.15f, waveMod));
            float cos = (float) Math.cos(angle);
            float sin = (float) Math.sin(angle);
            int barAlpha = (int) (80 + Math.min(1f, smoothedEnergy + 0.15f) * 150);
            wavePaint.setColor(withAlpha(accent, barAlpha));
            canvas.drawLine(
                cx + cos * barBaseR,
                cy + sin * barBaseR,
                cx + cos * (barBaseR + barLen),
                cy + sin * (barBaseR + barLen),
                wavePaint
            );
        }

        // 4. Center medallion circle
        medallionFillPaint.setColor(ContextCompat.getColor(getContext(), R.color.widget_surface));
        canvas.drawCircle(cx, cy, activeRadius, medallionFillPaint);

        medallionBorderPaint.setStrokeWidth(2.2f * density);
        medallionBorderPaint.setColor(withAlpha(accent, 195));
        canvas.drawCircle(cx, cy, activeRadius, medallionBorderPaint);

        // 5. Animated 8x11 Spex Pet Sprite (or fallback idle still while sheet decodes)
        int animRow = resolveAnimationRow(now);
        int totalFrames = framesForRow(animRow);
        int fps = fpsForRow(animRow);
        long frameIntervalMs = Math.max(45L, Math.round(1000.0 / fps));

        if (animRow != lastAnimRow) {
            lastAnimRow = animRow;
            currentFrame = 0;
            lastSpriteStepMs = now;
        } else if ((now - lastSpriteStepMs) >= frameIntervalMs) {
            currentFrame = (currentFrame + 1) % totalFrames;
            lastSpriteStepMs = now;
        }

        float spriteH = activeRadius * 1.54f;
        float spriteW = spriteH * (192f / 208f);
        dstRect.set(
            cx - spriteW * 0.5f,
            cy - spriteH * 0.5f,
            cx + spriteW * 0.5f,
            cy + spriteH * 0.5f
        );

        Bitmap sheet = spriteSheet;
        if (sheet != null && !sheet.isRecycled()) {
            int cellW = sheet.getWidth() / SpexSpriteLoader.COLS;
            int cellH = sheet.getHeight() / SpexSpriteLoader.ROWS;
            if (cellW > 0 && cellH > 0) {
                int col = currentFrame % SpexSpriteLoader.COLS;
                srcRect.set(col * cellW, animRow * cellH, (col + 1) * cellW, (animRow + 1) * cellH);
                canvas.drawBitmap(sheet, srcRect, dstRect, bitmapPaint);
                return;
            }
        }

        Bitmap still = fallbackStill;
        if (still != null && !still.isRecycled()) {
            srcRect.set(0, 0, still.getWidth(), still.getHeight());
            canvas.drawBitmap(still, srcRect, dstRect, bitmapPaint);
        }
    }
}
