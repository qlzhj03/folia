import { glyphFont } from './zuowangGlyphs';
import type { ZuowangPlacedGlyph, ZuowangPlacement } from './zuowangLayout';
import { cssOf, type ZuowangPalette, type ZuowangRgb } from './zuowangPalette';

// src/components/visualizer/zuowang/zuowangInk.ts
// 亮章「宣纸」的歌词（Canvas 2D）：墨色裸字直接印在纸上，不画牌。
//
// 照参考视频实测：
// - 竖排大字，墨黑（实测笔画最暗处 rgb(6,3,1)）；关键词朱砂红；
// - 进度靠灰度层级表达：已唱的字是墨色，未唱的字是纸与墨之间的灰；
// - 字压在墨区（山脊线以下）时反色成纸色，否则黑字压在墨上读不出来；
// - 整行在开始之前一起淡入，不逐字飞入（飞入、翻转与残影是暗章「牌局」的语言）。

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** 未唱的字：纸与墨之间混多少墨。参考视频里未唱的字约为纸色的六成灰。 */
const UNSUNG_INK = 0.4;
/** 压在墨区上的未唱字：墨与纸之间混多少纸。压墨的灰要比压纸的灰亮，否则读不出来；
 * 但不能太亮，否则和已唱的纸色分不开（实测 0.52 时两者几乎一样）。 */
const UNSUNG_ON_INK = 0.45;
/** 整行淡入的时长（秒）。 */
const FADE_DURATION = 0.35;
/** 整行比第一句开始早多少秒淡入。 */
const FADE_LEAD = 0.25;
/** 跨山脊边界的字按山脊剪成两半：纸区一半用墨色，墨区一半用纸色。 */

const mixRgb = (from: ZuowangRgb, to: ZuowangRgb, amount: number): ZuowangRgb => [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * 山脊线在 `x` 处的高度：线性插值相邻两个采样点。
 * `points` 是背景绘制器这一帧返回的山脊点（空数组表示还没划入或这一章没有山脊）。
 */
export const ridgeHeightAt = (points: ReadonlyArray<{ x: number; y: number }>, x: number): number | null => {
    if (points.length === 0) return null;
    if (x <= points[0].x) return points[0].y;
    const last = points[points.length - 1];
    if (x >= last.x) return last.y;

    for (let index = 1; index < points.length; index += 1) {
        const next = points[index];
        if (x <= next.x) {
            const previous = points[index - 1];
            const span = next.x - previous.x;
            const ratio = span > 0 ? (x - previous.x) / span : 0;
            return previous.y + (next.y - previous.y) * ratio;
        }
    }
    return last.y;
};

/** 这个字（按它的中心，画布像素坐标）是不是压在墨区上。 */
export const isOverInk = (
    points: ReadonlyArray<{ x: number; y: number }>,
    canvasX: number,
    canvasY: number,
): boolean => {
    const ridge = ridgeHeightAt(points, canvasX);
    return ridge !== null && canvasY > ridge;
};

/**
 * 这个字是不是横跨山脊边界（字的上半在纸区、下半在墨区，或反过来）。
 * 跨边界的字只按字心取一种颜色会让另一半读不出来，所以要勾一圈边。
 */
export const crossesRidge = (
    points: ReadonlyArray<{ x: number; y: number }>,
    canvasX: number,
    canvasY: number,
    halfHeight: number,
): boolean => {
    const ridge = ridgeHeightAt(points, canvasX);
    return ridge !== null && Math.abs(canvasY - ridge) < halfHeight;
};

/** 山脊点从画布像素换到文字层的局部坐标（逻辑像素，原点是文字区中心）。 */
export const ridgeToLocal = (
    ridge: ReadonlyArray<{ x: number; y: number }>,
    scale: number,
    centreX: number,
    centreY: number,
): Array<{ x: number; y: number }> => {
    // centreX / centreY 是画布像素，局部坐标是逻辑像素：先把中心除以像素密度再相减。
    const centreLocalX = centreX / scale;
    const centreLocalY = centreY / scale;
    return ridge.map(point => ({
        x: point.x / scale - centreLocalX,
        y: point.y / scale - centreLocalY,
    }));
};

/**
 * 把画布裁到山脊的一侧。调用方的变换已经是「像素密度 × 平移（centreX, centreY）」，
 * 所以山脊点要先换回这个局部坐标；山脊只划到 `last.x` 时，右边仍是纸区。
 */
const clipRidgeSide = (
    context: Context2D,
    ridge: ReadonlyArray<{ x: number; y: number }>,
    scale: number,
    centreX: number,
    centreY: number,
    side: 'paper' | 'ink',
) => {
    if (ridge.length === 0) return;
    const local = ridgeToLocal(ridge, scale, centreX, centreY);
    const centreLocalX = centreX / scale;
    const centreLocalY = centreY / scale;
    const width = context.canvas.width / scale;
    const height = context.canvas.height / scale;
    const left = -centreLocalX;
    const top = -centreLocalY;
    const right = width - centreLocalX;
    const bottom = height - centreLocalY;
    const first = local[0];
    const last = local[local.length - 1];

    context.beginPath();
    if (side === 'paper') {
        context.moveTo(left, top);
        context.lineTo(right, top);
        // 山脊还没划到的部分全是纸。
        context.lineTo(last.x, top);
        context.lineTo(last.x, last.y);
        for (let index = local.length - 1; index >= 0; index -= 1) {
            context.lineTo(local[index].x, local[index].y);
        }
    } else {
        context.moveTo(first.x, first.y);
        for (let index = 1; index < local.length; index += 1) {
            context.lineTo(local[index].x, local[index].y);
        }
        context.lineTo(last.x, bottom);
        context.lineTo(left, bottom);
    }
    context.closePath();
    context.clip();
};

export interface ZuowangInkPaintOptions {
    palette: ZuowangPalette;
    font: string;
    /** 字重：`resolveThemeFontWeight` 的结果，测量与渲染必须是同一个值。 */
    weight: number;
    /** 关键词字的颜色（已唱）。 */
    keywordColor: ZuowangRgb;
    isKeyword: (glyph: ZuowangPlacedGlyph) => boolean;
}

export interface ZuowangInkPaintInput {
    placement: ZuowangPlacement;
    /** 播放时间（秒）。 */
    time: number;
    /** 这一行的开始时间（整行淡入用）。 */
    lineStartTime: number;
    /** 背景绘制器这一帧返回的山脊点（画布像素坐标）。 */
    ridge: ReadonlyArray<{ x: number; y: number }>;
    /** 文字区中心在画布上的位置（画布像素）。 */
    centreX: number;
    centreY: number;
    /** 像素密度：字形坐标是逻辑像素，乘它才到画布像素。 */
    scale: number;
    staticMode: boolean;
}

/**
 * 画一整行裸字。坐标原点是文字区中心（调用方先 translate 到那里并按像素密度缩放）。
 * 每帧只读 `time`：整行一起淡入，唱到哪个字哪个字由灰转黑。
 */
export const paintZuowangInk = (
    context: Context2D,
    input: ZuowangInkPaintInput,
    options: ZuowangInkPaintOptions,
) => {
    const { placement, time, lineStartTime, ridge, centreX, centreY, scale, staticMode } = input;
    if (placement.glyphs.length === 0) return;

    const { palette } = options;
    const fade = staticMode
        ? 1
        : clamp01((time - (lineStartTime - FADE_LEAD)) / FADE_DURATION);
    if (fade <= 0) return;

    context.save();
    context.textAlign = 'center';
    context.textBaseline = 'middle';

    placement.glyphs.forEach(glyph => {
        const canvasX = centreX + glyph.x * scale;
        const canvasY = centreY + glyph.y * scale;
        const onInk = isOverInk(ridge, canvasX, canvasY);
        const sung = time >= glyph.startTime;
        const keyword = options.isKeyword(glyph);

        // 纸区、墨区各自的颜色：已唱是墨/纸，未唱是两种灰。
        const paperColor = sung
            ? (keyword ? options.keywordColor : palette.ink)
            : mixRgb(palette.paper, palette.ink, UNSUNG_INK);
        const inkColor = sung
            ? (keyword ? options.keywordColor : palette.paper)
            : mixRgb(palette.ink, palette.paper, UNSUNG_ON_INK);

        const paint = (color: ZuowangRgb) => {
            context.save();
            context.translate(glyph.x, glyph.y);
            context.rotate(glyph.rotation);
            context.fillStyle = cssOf(color);
            context.fillText(glyph.char, 0, 0);
            context.restore();
        };

        if (crossesRidge(ridge, canvasX, canvasY, glyph.size * scale * 0.5)) {
            // 跨边界的字按山脊剪成两半：上半留在纸上用墨色，下半落进墨区用纸色。
            (['paper', 'ink'] as const).forEach(side => {
                context.save();
                context.globalAlpha = fade;
                context.font = glyphFont(options.weight, glyph.size, options.font);
                clipRidgeSide(context, ridge, scale, centreX, centreY, side);
                paint(side === 'paper' ? paperColor : inkColor);
                context.restore();
            });
            return;
        }

        context.save();
        context.globalAlpha = fade;
        context.font = glyphFont(options.weight, glyph.size, options.font);
        paint(onInk ? inkColor : paperColor);
        context.restore();
    });

    context.restore();
};
