import type { Line } from '../../../types';
import type { WordColorMatcher } from '../wordColoring';
import type { ZuowangChapterPlan } from './zuowangChapter';
import type { ZuowangGlyphMeasure } from './zuowangGlyphs';
import { resolveZuowangEmphasis, resolveZuowangKeywordColors } from './zuowangKeyword';
import { layoutZuowangLine, type ZuowangLayoutParams, type ZuowangPlacement } from './zuowangLayout';
import { buildZuowangGlyphs, getZuowangLineKey } from './zuowangLine';
import { resolveZuowangKeywordColor, type ZuowangPalette, type ZuowangRgb } from './zuowangPalette';
import { TILE_GAP } from './zuowangTiles';

// src/components/visualizer/zuowang/zuowangScene.ts
// 坐忘的画面怎么摆（纯函数，不碰 DOM）：文字区、两章各自的排版参数、暗章桌面上此刻留哪几行牌，
// 以及把一行歌词备成「排版结果 + 关键词色 + 重点字放大」的一份。绘制层（zuowangTiles / zuowangInk）只读这里的结果。
//
// 「已有牌不重排」靠行槽实现：一行牌落在第 `序号 mod 行数` 个槽里，槽位在它出现时就定了，之后不再动；
// 槽被后面的行占用时，前一行在自己的槽里淡出，而不是被挤走。

/** 文字区占画面的比例（逻辑像素）。 */
export const ZUOWANG_TEXT_WIDTH_RATIO = 0.84;
export const ZUOWANG_TEXT_HEIGHT_RATIO = 0.7;
/** 文字区中心在画面高度的这个位置：暗章的牌压在台面上半，亮章竖排的字跨过山脊。 */
export const ZUOWANG_TEXT_CENTRE_Y_RATIO = 0.46;

/** 牌块宽高比（实测 1 : 1.4）。 */
export const TILE_ASPECT = 1.4;
/** 亮章裸字的「字块」宽高比：竖排的字要挨得紧，收到 1.12 左右，否则字号被字高挤小。 */
export const PAPER_GLYPH_ASPECT = 1.12;
/** 暗章一行牌最多折几行、亮章最多换几列。 */
const TABLE_MAX_RUNS = 2;
const PAPER_MAX_RUNS = 4;
/** 整行不超过这么多字时放大成巨型单牌（暗章 4 个字、亮章 1 个字）。 */
const TABLE_HERO_MAX_GLYPHS = 4;
const PAPER_HERO_MAX_GLYPHS = 1;
const TABLE_HERO_MAX_SCALE = 2.4;
const PAPER_HERO_MAX_SCALE = 2.2;
/** 暗章牌高占槽高的比例（余下的是行与行之间的缝）。 */
const TILE_SLOT_FILL = 0.85;
/** 竖排一列排满整高约多少个字。 */
const PAPER_COLUMN_GLYPHS = 6.5;
/** 竖排列距 ≈ 字号 × 1.6–2.0（参考视频实测），牌宽 ≈ 字号，所以列距是牌宽的这个倍数。 */
const PAPER_LINE_PITCH = 1.7;

/** 暗章一行牌被后面的一行顶掉时，用多久淡出（秒）。 */
export const TABLE_LINE_FADE = 0.35;

export interface ZuowangTextRegion {
    width: number;
    height: number;
    /** 文字区中心在画面里的位置（逻辑像素）。 */
    centreX: number;
    centreY: number;
}

export const resolveZuowangTextRegion = (width: number, height: number): ZuowangTextRegion => ({
    width: width * ZUOWANG_TEXT_WIDTH_RATIO,
    height: height * ZUOWANG_TEXT_HEIGHT_RATIO,
    centreX: width / 2,
    centreY: height * ZUOWANG_TEXT_CENTRE_Y_RATIO,
});

/** 暗章「牌局」：横排，每行牌占文字区高度里的一份。 */
export const buildTableLayoutParams = (
    region: ZuowangTextRegion,
    tableLines: number,
    measure: ZuowangGlyphMeasure,
): ZuowangLayoutParams => {
    const slotHeight = region.height / Math.max(1, Math.floor(tableLines));
    return {
        arrangement: 'row',
        regionWidth: region.width,
        regionHeight: slotHeight,
        // 牌高 = 字号 × 牌宽高比（汉字与拉丁字母都占整块牌宽）。
        fontPx: (slotHeight * TILE_SLOT_FILL) / TILE_ASPECT,
        measure,
        gap: TILE_GAP,
        // 麻将牌等宽：拉丁字母也占整块。
        minAdvance: 1,
        tileAspect: TILE_ASPECT,
        linePitch: 1.12,
        maxRuns: TABLE_MAX_RUNS,
        heroMaxGlyphs: TABLE_HERO_MAX_GLYPHS,
        heroMaxScale: TABLE_HERO_MAX_SCALE,
    };
};

/** 亮章「宣纸」：竖排，从右往左换列，整块文字区。 */
export const buildPaperLayoutParams = (
    region: ZuowangTextRegion,
    measure: ZuowangGlyphMeasure,
): ZuowangLayoutParams => ({
    arrangement: 'column',
    regionWidth: region.width,
    regionHeight: region.height,
    fontPx: region.height / PAPER_COLUMN_GLYPHS,
    measure,
    gap: 0.08,
    minAdvance: 1,
    tileAspect: PAPER_GLYPH_ASPECT,
    linePitch: PAPER_LINE_PITCH,
    maxRuns: PAPER_MAX_RUNS,
    heroMaxGlyphs: PAPER_HERO_MAX_GLYPHS,
    heroMaxScale: PAPER_HERO_MAX_SCALE,
});

/** 暗章第 `slot` 个槽的中心相对文字区中心的纵向偏移（逻辑像素）。 */
export const tableSlotOffsetY = (region: ZuowangTextRegion, tableLines: number, slot: number): number => {
    const count = Math.max(1, Math.floor(tableLines));
    const slotHeight = region.height / count;
    return -region.height / 2 + (slot + 0.5) * slotHeight;
};

export interface ZuowangVisibleLine {
    lineIndex: number;
    /** 第几个槽（从上往下数）。 */
    slot: number;
    /** 这一行整体的不透明度：槽被后面的一行占用时淡出。 */
    alpha: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * 暗章此刻要画的行。`lineIndex` 是屏幕上的那一行（-1 收回第一行），`lookahead` 是牌比字早多久开始入场。
 * 只画本章（暗章）里已经开始入场的行；同一个槽里更早的那一行从新的一行入场前开始淡出，淡完就不再画。
 * 返回的顺序就是画的顺序：旧的先画，新的压在上面。
 */
export const resolveZuowangTableLines = (
    lines: readonly Line[],
    plan: ZuowangChapterPlan,
    lineIndex: number,
    time: number,
    tableLines: number,
    lookahead: number,
): ZuowangVisibleLine[] => {
    if (lines.length === 0) return [];
    const count = Math.max(1, Math.floor(tableLines));
    const current = Math.min(Math.max(lineIndex, 0), lines.length - 1);
    if (plan.chapters[current] !== 'table') return [];

    // 当前这一章（暗章）从哪一行开始：最后一次换到暗章的地方。
    let start = -1;
    for (let position = plan.switches.length - 1; position >= 0; position -= 1) {
        const item = plan.switches[position];
        if (item.lineIndex <= current) {
            start = item.chapter === 'table' ? item.lineIndex : -1;
            break;
        }
    }
    if (start < 0) return [];

    const visible: ZuowangVisibleLine[] = [];
    let ordinal = 0;
    for (let index = start; index <= current; index += 1) {
        if (plan.chapters[index] !== 'table') continue;
        const enterAt = lines[index].startTime - lookahead;
        const slot = ordinal % count;
        ordinal += 1;
        // 新行入场前 TABLE_LINE_FADE 秒，占同一槽的旧行就开始淡出；淡完才让位。
        if (time < enterAt - TABLE_LINE_FADE) continue;

        const previousIndex = visible.findIndex(item => item.slot === slot);
        if (previousIndex >= 0) {
            const fade = clamp01((time - (enterAt - TABLE_LINE_FADE)) / TABLE_LINE_FADE);
            if (fade >= 1) visible.splice(previousIndex, 1);
            else visible[previousIndex].alpha = 1 - fade;
        }
        if (time < enterAt) continue;
        visible.push({ lineIndex: index, slot, alpha: 1 });
    }

    return visible.sort((a, b) => a.slot - b.slot || a.lineIndex - b.lineIndex);
};

export interface ZuowangPreparedLine {
    /** 排版结果的缓存键（一行的内容、时序与分词写法）。 */
    key: string;
    placement: ZuowangPlacement;
    /** 命中关键字的字形（按 fullText 的字素下标）各是什么颜色。 */
    keywordColors: Map<number, ZuowangRgb>;
    /** 重点字的放大倍率（按字素下标）；不放大的是 1，不在表里。 */
    emphasis: Map<number, number>;
    /** 这一行关键词共用的颜色（取第一个命中的）；没有命中是 null。 */
    keywordColor: ZuowangRgb | null;
}

/**
 * 把一行歌词备成绘制要用的那份：字形 → 排版 → 关键词色 → 重点字放大。
 * 关键词范围来自共享的 wordColoring（读主题的 wordColors），坐忘自己不维护关键词表；
 * 一行里命中多个关键词时，牌面与裸字共用第一个命中的那个颜色（参考效果里关键词只有朱砂红一种）。
 */
export const prepareZuowangLine = (
    line: Line,
    params: ZuowangLayoutParams,
    matchers: readonly WordColorMatcher[],
    palette: ZuowangPalette,
    seed: number,
): ZuowangPreparedLine => {
    const glyphs = buildZuowangGlyphs(line);
    const placement = layoutZuowangLine(glyphs, params);
    const hits = resolveZuowangKeywordColors(line.fullText, glyphs, matchers);

    const keywordColors = new Map<number, ZuowangRgb>();
    let keywordColor: ZuowangRgb | null = null;
    hits.forEach((color, index) => {
        const rgb = resolveZuowangKeywordColor(color, palette);
        keywordColors.set(index, rgb);
        keywordColor ??= rgb;
    });

    const emphasis = new Map<number, number>();
    placement.glyphs.forEach(glyph => {
        const value = resolveZuowangEmphasis(glyph, keywordColors.has(glyph.index), seed);
        if (value.scale !== 1) emphasis.set(glyph.index, value.scale);
    });

    return { key: getZuowangLineKey(line), placement, keywordColors, emphasis, keywordColor };
};

/** 排版缓存的上下文键：换歌、换字体、换字重、换区域、换章节或换行数时整份清掉。 */
export const zuowangLayoutContextKey = (parts: {
    seed: string | number | undefined;
    font: string;
    weight: number;
    region: ZuowangTextRegion;
    chapter: 'table' | 'paper';
    tableLines: number;
}): string => [
    parts.seed ?? 'zuowang',
    parts.font,
    parts.weight,
    Math.round(parts.region.width),
    Math.round(parts.region.height),
    parts.chapter,
    Math.floor(parts.tableLines),
].join('|');
