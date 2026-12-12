import { glyphFont } from './zuowangGlyphs';
import type { ZuowangPlacedGlyph, ZuowangPlacement } from './zuowangLayout';
import { cssOf, type ZuowangPalette, type ZuowangRgb } from './zuowangPalette';
import { resolveZuowangTileState, type ZuowangTileMotionParams, type ZuowangTileState } from './zuowangTileMotion';

// src/components/visualizer/zuowang/zuowangTiles.ts
// 牌块绘制（Canvas 2D）：投影、牌背厚度边、牌面渐变、牌面字，以及入场时的残影与烟尘。
//
// 几何与材质照参考视频 2560×1440 原始分辨率实测：
// - 宽高比 1 : 1.4，圆角约牌宽的 9%；
// - 牌面象牙色纵向渐变（上亮下暗）+ 左右内阴影（边缘略暗、中间亮，模拟弧面高光）；
// - 顶部一条墨绿厚度边，高度约牌高的 7%，向下带投影；
// - 牌面无纹理、无描边；牌面字墨绿，字号约牌宽的 65%，垂直方向略偏上；
// - 关键词字用朱砂红（配色模块保证它和牌面拉得开）。
//
// 牌是「实体」：牌面与牌上的字不跟主题变色，只有背景、纹线与关键词色跟主题走。

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** 圆角：牌宽的 9%（实测 8–10%）。 */
const CORNER = 0.09;
/** 顶部厚度边：牌高的 7%（实测 6–8%）。 */
const RIM = 0.07;
/** 牌面字字号：牌宽的 65%（实测 62–68%）。 */
const GLYPH_SIZE = 0.65;
/** 牌面字往上偏一点（占牌高的比例）。 */
const GLYPH_LIFT = 0.02;
/** 牌间缝隙：牌宽的 5%（实测 4–6%）。 */
export const TILE_GAP = 0.05;
/** 投影偏移：牌高的比例。 */
const SHADOW_OFFSET = 0.045;

const roundRect = (context: Context2D, x: number, y: number, width: number, height: number, radius: number) => {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.lineTo(x + width - r, y);
    context.quadraticCurveTo(x + width, y, x + width, y + r);
    context.lineTo(x + width, y + height - r);
    context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    context.lineTo(x + r, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - r);
    context.lineTo(x, y + r);
    context.quadraticCurveTo(x, y, x + r, y);
    context.closePath();
};

export interface ZuowangTilePaintOptions {
    palette: ZuowangPalette;
    /** 字体栈（`resolveThemeFontStack` 或 `getBuiltinThemeFontStack('serif')` 的结果）。 */
    font: string;
    /** 字重：`resolveThemeFontWeight` 的结果，测量与渲染必须是同一个值。 */
    weight: number;
    /** 关键词字的颜色；读不出来时由配色模块退到朱砂红。 */
    keywordColor: ZuowangRgb;
    /** 这个字形是不是关键词（按字素下标查）。 */
    isKeyword: (glyph: ZuowangPlacedGlyph) => boolean;
}

/** 一块牌：投影 + 牌背 + 牌面 + 字。已按状态摆好位置、倾角与翻转。 */
const paintTile = (
    context: Context2D,
    glyph: ZuowangPlacedGlyph,
    state: ZuowangTileState,
    options: ZuowangTilePaintOptions,
) => {
    const { palette } = options;
    const width = glyph.tileW;
    const height = glyph.tileH;
    const radius = width * CORNER;
    const rim = height * RIM;

    context.save();
    context.translate(state.x, state.y);
    context.rotate(state.tilt);
    context.scale(state.scale, state.scale);
    // 绕竖轴翻转：水平缩放取 cos；牌面朝前时才画字。
    context.scale(Math.max(state.flip, 0.02), 1);
    context.globalAlpha = state.alpha;

    // 投影：向下偏一点，颜色取墨（暗章台面与亮章纸上都压得住）。
    context.save();
    context.globalAlpha = state.alpha * 0.32;
    context.fillStyle = cssOf(palette.ink);
    roundRect(context, -width / 2, -height / 2 + height * SHADOW_OFFSET, width, height, radius);
    context.fill();
    context.restore();

    // 牌背（翻到背面时整块都是它；正面时露出顶部那条厚度边）。
    context.fillStyle = cssOf(palette.tileBack);
    roundRect(context, -width / 2, -height / 2, width, height, radius);
    context.fill();

    if (!state.faceUp) {
        context.restore();
        return;
    }

    // 牌面：纵向渐变（象牙色，上亮下暗）。
    const faceTop = -height / 2 + rim;
    const faceHeight = height - rim;
    const face = context.createLinearGradient(0, faceTop, 0, faceTop + faceHeight);
    face.addColorStop(0, cssOf(palette.tileFace));
    face.addColorStop(1, cssOf(palette.tileFaceLow));
    context.fillStyle = face;
    roundRect(context, -width / 2, faceTop, width, faceHeight, radius * 0.85);
    context.fill();

    // 左右内阴影：边缘略暗、中间亮（弧面高光）。
    const side = context.createLinearGradient(-width / 2, 0, width / 2, 0);
    side.addColorStop(0, cssOf(palette.tileBack, 0.22));
    side.addColorStop(0.16, cssOf(palette.tileBack, 0));
    side.addColorStop(0.84, cssOf(palette.tileBack, 0));
    side.addColorStop(1, cssOf(palette.tileBack, 0.22));
    context.fillStyle = side;
    roundRect(context, -width / 2, faceTop, width, faceHeight, radius * 0.85);
    context.fill();

    // 牌面字：无描边，略偏上。
    context.fillStyle = cssOf(options.isKeyword(glyph) ? options.keywordColor : palette.tileInk);
    context.font = glyphFont(options.weight, width * GLYPH_SIZE, options.font);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.translate(0, faceTop + faceHeight / 2 - height * GLYPH_LIFT);
    context.rotate(glyph.rotation);
    context.fillText(glyph.char, 0, 0);

    context.restore();
};

/** 残影：只画牌背的暗色副本，朝来向拖尾。 */
const paintEcho = (context: Context2D, glyph: ZuowangPlacedGlyph, state: ZuowangTileState, palette: ZuowangPalette) => {
    state.echoes.forEach(echo => {
        context.save();
        context.translate(echo.x, echo.y);
        context.rotate(echo.tilt);
        context.scale(Math.max(echo.flip, 0.02), 1);
        context.globalAlpha = echo.alpha;
        context.fillStyle = cssOf(palette.tileBack);
        roundRect(context, -glyph.tileW / 2, -glyph.tileH / 2, glyph.tileW, glyph.tileH, glyph.tileW * CORNER);
        context.fill();
        context.restore();
    });
};

/** 烟尘：落定瞬间的一团灰白，贴着牌底向两侧散开。 */
const paintDust = (context: Context2D, glyph: ZuowangPlacedGlyph, state: ZuowangTileState, palette: ZuowangPalette) => {
    if (state.dust <= 0) return;
    const spread = glyph.tileW * (0.55 + (1 - state.dust) * 0.45);
    context.save();
    context.translate(state.x, state.y + glyph.tileH * 0.42);
    context.fillStyle = cssOf(palette.mist);
    context.globalAlpha = state.dust * 0.55;
    [-1, 1].forEach(side => {
        context.beginPath();
        context.arc(side * glyph.tileW * 0.38, 0, spread * 0.32, 0, Math.PI * 2);
        context.fill();
    });
    context.globalAlpha = state.dust * 0.35;
    context.beginPath();
    context.ellipse(0, 0, spread, spread * 0.22, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();
};

export interface ZuowangTilesPaintInput {
    placement: ZuowangPlacement;
    /** 播放时间（秒）。 */
    time: number;
    /** 文字区的对角线长（像素）：飞入距离按它算。 */
    diagonal: number;
    motion: ZuowangTileMotionParams;
    seed: number;
    /** 重点字的放大倍率（按字形给）。 */
    emphasisOf: (glyph: ZuowangPlacedGlyph) => number;
    /** 这一行整体的不透明度：槽位被后面的一行占用时，这一行在自己的槽里淡出。1 是原样。 */
    alpha?: number;
}

/**
 * 画一整行牌。坐标原点是这一行文字区的中心（调用方先 translate 到那里）。
 * 每帧只读 `time`，不持有任何跨帧状态：排版一次算完，这里只按逐字时间揭示。
 */
export const paintZuowangTiles = (
    context: Context2D,
    input: ZuowangTilesPaintInput,
    options: ZuowangTilePaintOptions,
) => {
    const { placement, time, diagonal, motion, seed, emphasisOf } = input;
    if (placement.glyphs.length === 0) return;
    const lineAlpha = input.alpha ?? 1;

    const states = placement.glyphs.map(glyph => {
        const state = resolveZuowangTileState(glyph, time, motion, seed, diagonal, emphasisOf(glyph));
        if (lineAlpha < 1) {
            state.alpha *= lineAlpha;
            state.echoes.forEach(echo => { echo.alpha *= lineAlpha; });
        }
        return state;
    });

    // 先画残影与烟尘，再画牌：牌压在残影上面。
    placement.glyphs.forEach((glyph, index) => {
        const state = states[index];
        if (state.waiting) return;
        paintEcho(context, glyph, state, options.palette);
        paintDust(context, glyph, state, options.palette);
    });
    placement.glyphs.forEach((glyph, index) => {
        const state = states[index];
        if (state.waiting) return;
        paintTile(context, glyph, state, options);
    });
};
