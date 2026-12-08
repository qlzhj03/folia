import { rotatesInVertical, type ZuowangGlyphMeasure } from './zuowangGlyphs';
import type { ZuowangGlyph } from './zuowangLine';

// src/components/visualizer/zuowang/zuowangLayout.ts
// 排版（纯函数）：把一行歌词的字形排进文字区，原点 = 文字区中心。
// 每个字一块牌，牌等宽（拉丁字母也占整块），行首不放标点，空白只占间隔不画牌，
// 同一个词里的拉丁字母与数字不拆开（汉字与假名可以任意断行）。
// 一次算完所有字的位置，运行时只按逐字时间揭示，不在每帧重排。

export type ZuowangArrangement = 'row' | 'column';

export interface ZuowangLayoutParams {
    arrangement: ZuowangArrangement;
    /** 文字区（像素），原点在它的中心。 */
    regionWidth: number;
    regionHeight: number;
    /** 主字号（像素）。 */
    fontPx: number;
    /** 量字宽（字号的倍数）；与渲染用同一个 `resolveThemeFontWeight` 结果。 */
    measure: ZuowangGlyphMeasure;
    /** 牌间缝隙（字号的倍数）。 */
    gap: number;
    /** 牌宽下限（字号的倍数）：麻将牌等宽，拉丁字母也占整块。 */
    minAdvance: number;
    /** 牌高 ÷ 牌宽。 */
    tileAspect: number;
    /** 行距 / 列距（牌厚的倍数）。 */
    linePitch: number;
    /** 最多折几行 / 换几列。 */
    maxRuns: number;
    /** 整行不超过这么多字时放大成巨型单牌；0 表示不放大。 */
    heroMaxGlyphs: number;
    /** 巨型单牌的放大倍率上限。 */
    heroMaxScale: number;
}

export interface ZuowangPlacedGlyph {
    char: string;
    /** 在 fullText 里的字素下标。 */
    index: number;
    /** 牌心，原点是文字区中心。 */
    x: number;
    y: number;
    /** 字号（像素，已含整体缩放）。 */
    size: number;
    /** 牌块尺寸（像素）。 */
    tileW: number;
    tileH: number;
    /** 字自身的转角：竖排时拉丁字母与长音等侧转 90°。 */
    rotation: number;
    /** 第几行（横排）或第几列（竖排，从右往左数）。 */
    run: number;
    startTime: number;
    endTime: number;
}

export interface ZuowangPlacement {
    /** 只含非空白字形：空白不画牌，只在排版时占间隔。 */
    glyphs: ZuowangPlacedGlyph[];
    /** 每行 / 每列包含的字下标（`glyphs` 的下标）。 */
    runs: number[][];
    /** 缩放后的主字号。 */
    fontPx: number;
    /** 为放进文字区整体缩放的倍率：普通排版 ≤ 1，巨型单牌可到 `heroMaxScale`。 */
    fit: number;
    /** 静止时的包围盒（含牌块）。 */
    bounds: { x: number; y: number; width: number; height: number };
    vertical: boolean;
    hero: boolean;
}

interface Unit {
    /** 字形下标（按顺序）。 */
    glyphs: number[];
    /** 全是空白。 */
    space: boolean;
}

interface MeasuredUnit extends Unit {
    /** 沿行方向的长度（字号的倍数）。 */
    step: number;
    /** 牌厚（字号的倍数）：横排是牌高，竖排是牌宽。 */
    thickness: number;
}

const EMPTY_PLACEMENT: ZuowangPlacement = {
    glyphs: [],
    runs: [],
    fontPx: 0,
    fit: 1,
    bounds: { x: 0, y: 0, width: 0, height: 0 },
    vertical: false,
    hero: false,
};

/**
 * 把字形切成不可拆分的块：
 * - 空白单独成块；
 * - 标点粘在前一块上（行首不放标点）；
 * - 同一个词里的拉丁字母与数字合成一块（词不能从中间拆开）；
 * - 汉字、假名等直立字各自成块（中文与日文可以任意断行）。
 * 行首的标点并进后一块。
 */
const buildUnits = (glyphs: readonly ZuowangGlyph[]): Unit[] => {
    const units: Unit[] = [];

    glyphs.forEach((glyph, index) => {
        const last = units.length > 0 ? units[units.length - 1] : null;
        if (glyph.blank) {
            if (last && last.space) last.glyphs.push(index);
            else units.push({ glyphs: [index], space: true });
            return;
        }
        // 标点粘前一块；拉丁字母、数字与长音符只在同一个词里跟着前一个字
        // （否则会把两个词粘成一块；汉字与假名各自成块，中文与日文可以任意断行）。
        const sticky = !glyph.wordLike
            || (rotatesInVertical(glyph.char) && last !== null && !last.space
                && glyphs[last.glyphs[last.glyphs.length - 1]].segment === glyph.segment);
        if (sticky && last && !last.space) {
            last.glyphs.push(index);
            return;
        }
        units.push({ glyphs: [index], space: false });
    });

    if (units.length > 1 && !units[0].space && units[0].glyphs.every(index => !glyphs[index].wordLike)) {
        const [first, ...rest] = units;
        rest[0].glyphs.unshift(...first.glyphs);
        rest[0].space = false;
        return rest;
    }

    return units;
};

/**
 * 把块按顺序分成 `k` 段，使最长的一段最短（动态规划）。段首段尾的空白块不计长度。
 * 返回每段包含的块下标。
 */
export const partitionUnits = (units: readonly { step: number; space: boolean }[], k: number): number[][] => {
    const n = units.length;
    if (n === 0) return [];

    const usable = units.filter(unit => !unit.space).length;
    const requested = Number.isFinite(k) ? Math.floor(k) : 1;
    const parts = Math.max(1, Math.min(requested, usable || 1));
    if (parts === 1) return [units.map((_, index) => index)];

    const lengthOf = (from: number, to: number) => {
        let a = from;
        let b = to - 1;
        while (a < to && units[a].space) a += 1;
        while (b >= a && units[b].space) b -= 1;
        let total = 0;
        for (let index = a; index <= b; index += 1) total += units[index].step;
        return total;
    };

    const INFINITY = Number.POSITIVE_INFINITY;
    const best: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(parts + 1).fill(INFINITY));
    const cut: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(parts + 1).fill(0));
    best[0][0] = 0;

    for (let end = 1; end <= n; end += 1) {
        for (let count = 1; count <= parts; count += 1) {
            for (let start = count - 1; start < end; start += 1) {
                const previous = best[start][count - 1];
                if (previous === INFINITY) continue;
                const candidate = Math.max(previous, lengthOf(start, end));
                if (candidate < best[end][count]) {
                    best[end][count] = candidate;
                    cut[end][count] = start;
                }
            }
        }
    }

    const runs: number[][] = [];
    let end = n;
    for (let count = parts; count >= 1; count -= 1) {
        const start = cut[end][count];
        runs.unshift(Array.from({ length: end - start }, (_, offset) => start + offset));
        end = start;
    }
    return runs;
};

export const layoutZuowangLine = (
    glyphs: readonly ZuowangGlyph[],
    params: ZuowangLayoutParams,
): ZuowangPlacement => {
    const vertical = params.arrangement === 'column';
    if (glyphs.length === 0) return EMPTY_PLACEMENT;

    // ── 每个字的尺寸（字号的倍数）──
    const tileWEm = glyphs.map(glyph => (glyph.blank ? 0 : Math.max(params.measure(glyph.char), params.minAdvance)));
    const tileHEm = tileWEm.map(width => width * params.tileAspect);
    const tileAlongEm = vertical ? tileHEm : tileWEm;
    const tileCrossEm = vertical ? tileWEm : tileHEm;
    const stepEm = glyphs.map((glyph, index) => (
        glyph.blank ? params.minAdvance * 0.5 : tileAlongEm[index] + params.gap
    ));

    // ── 块 ──
    const units: MeasuredUnit[] = buildUnits(glyphs).map(unit => ({
        ...unit,
        step: unit.glyphs.reduce((sum, index) => sum + stepEm[index], 0),
        thickness: unit.space
            ? 0
            : Math.max(...unit.glyphs.map(index => tileCrossEm[index])),
    }));

    const regionAlong = vertical ? params.regionHeight : params.regionWidth;
    const regionCross = vertical ? params.regionWidth : params.regionHeight;

    /** 一段排下来要占多少（字号的倍数）：沿行方向的长度，以及各段牌厚乘行距之和。 */
    const measureRuns = (runs: number[][]) => {
        const members = runs.map(run => {
            let a = 0;
            let b = run.length - 1;
            while (a < run.length && units[run[a]].space) a += 1;
            while (b >= a && units[run[b]].space) b -= 1;
            return a > b ? [] : run.slice(a, b + 1);
        });
        const along = members.map(run => (
            Math.max(0, run.reduce((sum, unitIndex) => sum + units[unitIndex].step, 0) - params.gap)
        ));
        const cross = members.map(run => (
            run.reduce((max, unitIndex) => Math.max(max, units[unitIndex].thickness), 0) * params.linePitch
        ));
        return { members, along, cross };
    };

    const fitOf = (along: number[], cross: number[]) => {
        const needAlong = Math.max(...along, 0) * params.fontPx;
        const needCross = cross.reduce((sum, value) => sum + value, 0) * params.fontPx;
        return Math.min(
            needAlong > 0 ? regionAlong / needAlong : Number.POSITIVE_INFINITY,
            needCross > 0 ? regionCross / needCross : Number.POSITIVE_INFINITY,
        );
    };

    const nonBlankCount = glyphs.filter(glyph => !glyph.blank).length;
    const hero = params.heroMaxGlyphs > 0 && nonBlankCount > 0 && nonBlankCount <= params.heroMaxGlyphs;

    let chosen = measureRuns(partitionUnits(units, 1));
    let fit = Math.min(1, fitOf(chosen.along, chosen.cross));
    if (hero) {
        fit = Math.min(params.heroMaxScale, fitOf(chosen.along, chosen.cross));
    } else {
        for (let count = 2; count <= params.maxRuns; count += 1) {
            const candidate = measureRuns(partitionUnits(units, count));
            const candidateFit = Math.min(1, fitOf(candidate.along, candidate.cross));
            // 放得下就少折几行：只有明显更放得下才换。
            if (candidateFit > fit + 1e-6) {
                chosen = candidate;
                fit = candidateFit;
            }
        }
    }

    if (!Number.isFinite(fit) || fit <= 0) fit = 1;
    const size = params.fontPx * fit;
    const totalCross = chosen.cross.reduce((sum, value) => sum + value, 0) * size;

    // ── 摆位 ──
    const placed: ZuowangPlacedGlyph[] = [];
    const runs: number[][] = [];
    let crossCursor = 0;

    chosen.members.forEach((run, runIndex) => {
        const members: number[] = [];
        run.forEach(unitIndex => units[unitIndex].glyphs.forEach(index => members.push(index)));
        if (members.length === 0) return;

        const runAlong = chosen.along[runIndex] * size;
        const slotCross = chosen.cross[runIndex] * size;
        // 横排从上到下，竖排从右往左；每一段在自己的槽里居中。
        const crossCentre = vertical
            ? totalCross / 2 - crossCursor - slotCross / 2
            : -totalCross / 2 + crossCursor + slotCross / 2;
        crossCursor += slotCross;

        let s = -runAlong / 2;
        const runIndices: number[] = [];
        members.forEach(index => {
            const glyph = glyphs[index];
            if (glyph.blank) {
                s += stepEm[index] * size;
                return;
            }
            const alongCentre = s + tileAlongEm[index] * size / 2;
            runIndices.push(placed.length);
            placed.push({
                char: glyph.char,
                index: glyph.index,
                x: vertical ? crossCentre : alongCentre,
                y: vertical ? alongCentre : crossCentre,
                size,
                tileW: tileWEm[index] * size,
                tileH: tileHEm[index] * size,
                rotation: vertical && rotatesInVertical(glyph.char) ? Math.PI / 2 : 0,
                run: runIndex,
                startTime: glyph.startTime,
                endTime: glyph.endTime,
            });
            s += stepEm[index] * size;
        });
        runs.push(runIndices);
    });

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    placed.forEach(glyph => {
        minX = Math.min(minX, glyph.x - glyph.tileW / 2);
        maxX = Math.max(maxX, glyph.x + glyph.tileW / 2);
        minY = Math.min(minY, glyph.y - glyph.tileH / 2);
        maxY = Math.max(maxY, glyph.y + glyph.tileH / 2);
    });

    return {
        glyphs: placed,
        runs,
        fontPx: size,
        fit,
        bounds: placed.length > 0
            ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
            : { x: 0, y: 0, width: 0, height: 0 },
        vertical,
        hero,
    };
};
