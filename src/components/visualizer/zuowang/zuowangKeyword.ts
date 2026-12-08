import {
    buildWordColorRangesFromMatchers,
    type WordColorMatcher,
} from '../wordColoring';
import { visualizerHash01 } from '../visualizerSeedHash';
import type { ZuowangGlyph } from './zuowangLine';
import type { ZuowangPlacedGlyph } from './zuowangLayout';

// src/components/visualizer/zuowang/zuowangKeyword.ts
// 关键词着色与重点字（纯函数）。关键词范围来自共享的 wordColoring（读主题的 wordColors），
// 这里只把它的 code unit 范围映射到排版字形上；坐忘自己不维护关键词表。

export interface ZuowangTileEmphasis {
    /** 牌面字是不是关键词色。 */
    keyword: boolean;
    /** 牌块放大倍率：参考视频里重点字放大 1.0–1.35×。 */
    scale: number;
}

const NO_EMPHASIS: ZuowangTileEmphasis = { keyword: false, scale: 1 };

/**
 * 一行里哪些字形命中关键词、命中的是哪个颜色（键是字形在 fullText 里的字素下标）。
 * `matchers` 用 `prepareWordColorMatchers` 从主题的 wordColors 备好；空数组时返回空表。
 */
export const resolveZuowangKeywordColors = (
    lineText: string,
    glyphs: readonly ZuowangGlyph[],
    matchers: readonly WordColorMatcher[],
): Map<number, string> => {
    const colors = new Map<number, string>();
    const ranges = matchers.length === 0 ? [] : buildWordColorRangesFromMatchers(lineText, [...matchers]);
    if (ranges.length === 0) return colors;

    let cursor = 0;
    glyphs.forEach(glyph => {
        const start = cursor;
        const end = cursor + glyph.char.length;
        cursor = end;
        // 一个字形跨多个 code unit（组合字、表情）：只要和范围有交集就算命中。
        const range = ranges.find(item => item.startOffset < end && start < item.endOffset);
        if (range) colors.set(glyph.index, range.color);
    });

    return colors;
};

/**
 * 重点字的放大量。关键词牌放大，非关键词不放大。
 * 多字行里放大太多会压住邻牌（牌间缝隙只有牌宽的 4–6%），所以这里取 1.08–1.18；
 * 单张巨型牌的放大由排版自己算（`heroMaxScale`），不走这里。
 */
export const resolveZuowangEmphasis = (
    glyph: ZuowangPlacedGlyph,
    keyword: boolean,
    seed: number,
): ZuowangTileEmphasis => {
    if (!keyword) return NO_EMPHASIS;
    return {
        keyword: true,
        scale: 1.08 + visualizerHash01(seed, glyph.index, 0x2f6b1a3d) * 0.1,
    };
};
