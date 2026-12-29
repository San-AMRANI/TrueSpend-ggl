package com.truespend.app.live;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;

import androidx.annotation.Nullable;

import com.truespend.app.R;

import java.io.InputStream;
import java.lang.ref.SoftReference;

/**
 * Loads and slices TrueSpend's 8x11 SPEX pet spritesheet bundled by Capacitor
 * (`public/assets/aistudio/SPEX-spritesheet-v2_e340fd32.webp`), falling back
 * cleanly to the bundled idle drawable if assets are unavailable.
 */
public final class SpexSpriteLoader {
    public static final int COLS = 8;
    public static final int ROWS = 11;

    // Exact row definitions matching src/components/common/SpexSprite.tsx
    public static final int ROW_IDLE = 0;       // 6 frames @ 6 fps
    public static final int ROW_WAVING = 3;     // 4 frames @ 7 fps (speaking)
    public static final int ROW_JUMPING = 4;    // 5 frames @ 8 fps (celebration / tap)
    public static final int ROW_FAILED = 5;     // 8 frames @ 7 fps (error)
    public static final int ROW_WAITING = 6;    // 6 frames @ 7 fps (hearing user)
    public static final int ROW_RUNNING = 7;    // 6 frames @ 8 fps (thinking / processing)

    private static final String[] SPRITESHEET_ASSET_PATHS = new String[] {
        "public/assets/aistudio/SPEX-spritesheet-v2_e340fd32.webp",
        "public/assets/aistudio/SPEX-spritesheet-v2_cbf6b027.png"
    };

    private static SoftReference<Bitmap> cachedSheet;
    private static SoftReference<Bitmap> cachedStill;

    private SpexSpriteLoader() {}

    @Nullable
    public static synchronized Bitmap getSpritesheet(Context context) {
        Bitmap existing = cachedSheet != null ? cachedSheet.get() : null;
        if (existing != null && !existing.isRecycled()) {
            return existing;
        }
        Context app = context.getApplicationContext();
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inScaled = false;
        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;

        for (String assetPath : SPRITESHEET_ASSET_PATHS) {
            try (InputStream is = app.getAssets().open(assetPath)) {
                Bitmap decoded = BitmapFactory.decodeStream(is, null, opts);
                if (decoded != null && decoded.getWidth() >= COLS && decoded.getHeight() >= ROWS) {
                    cachedSheet = new SoftReference<>(decoded);
                    return decoded;
                }
            } catch (Exception ignored) {}
        }
        return null;
    }

    @Nullable
    public static synchronized Bitmap getStillFallback(Context context) {
        Bitmap existing = cachedStill != null ? cachedStill.get() : null;
        if (existing != null && !existing.isRecycled()) {
            return existing;
        }
        try {
            Bitmap decoded = BitmapFactory.decodeResource(
                context.getApplicationContext().getResources(),
                R.drawable.spex_pet_still
            );
            if (decoded != null) {
                cachedStill = new SoftReference<>(decoded);
                return decoded;
            }
        } catch (Exception ignored) {}
        return null;
    }

    /**
     * Crops a single Spex pet pose frame scaled cleanly for RemoteViews (home-screen widget).
     */
    @Nullable
    public static Bitmap cropWidgetPose(Context context, int row, int col, int targetSizePx) {
        Bitmap sheet = getSpritesheet(context);
        if (sheet == null || sheet.isRecycled()) {
            return getStillFallback(context);
        }
        int safeRow = Math.max(0, Math.min(ROWS - 1, row));
        int safeCol = Math.max(0, Math.min(COLS - 1, col));
        int cellW = sheet.getWidth() / COLS;
        int cellH = sheet.getHeight() / ROWS;
        if (cellW <= 0 || cellH <= 0) return getStillFallback(context);

        int outSize = Math.max(48, Math.min(192, targetSizePx));
        Bitmap out = Bitmap.createBitmap(outSize, outSize, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);

        Rect src = new Rect(
            safeCol * cellW,
            safeRow * cellH,
            (safeCol + 1) * cellW,
            (safeRow + 1) * cellH
        );
        // Preserve 192:208 portrait aspect ratio centered inside square target
        float aspect = (float) cellW / (float) cellH;
        int dstH = outSize;
        int dstW = Math.round(dstH * aspect);
        int left = (outSize - dstW) / 2;
        Rect dst = new Rect(left, 0, left + dstW, dstH);
        canvas.drawBitmap(sheet, src, dst, paint);
        return out;
    }
}
