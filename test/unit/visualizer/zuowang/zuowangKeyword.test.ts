import { describe, expect, it } from 'vitest';
import { prepareWordColorMatchers } from '@/components/visualizer/wordColoring';
import { resolveZuowangEmphasis, resolveZuowangKeywordColors } from '@/components/visualizer/zuowang/zuowangKeyword';
import { isBlankGlyph } from '@/components/visualizer/zuowang/zuowangGlyphs';
import type { ZuowangGlyph } from '@/components/visualizer/zuowang/zuowangLine';
import type { ZuowangPlacedGlyph } from '@/components/visualizer/zuowang/zuowangLayout';

// test/unit/visualizer/zuowang/zuowangKeyword.test.ts
// 坐忘的关键词着色：范围来自共享的 wordColoring（读主题的 wordColors），这里只把它映射到字形上；
// 关键词牌放大，非关键词不放大。

/**
 * 一行字形，按**字素**切（与 `buildLineGraphemeTimeline` 同形）：组合字与带肤色的表情算一个字形，
 * 但它占好几个 code unit。`wordColoring` 的范围按 code unit 给，映射时必须按字形的 code unit 跨度判交集。
 */
const glyphsOf = (text: string): ZuowangGlyph[] => {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), ({ segment }, index) => ({
        char: segment,
        index,
        segment: index,
        wordLike: !isBlankGlyph(segment),
        blank: isBlankGlyph(segment),
        startTime: index,
        endTime: index + 1,
    }));
};

const placed = (index: number): ZuowangPlacedGlyph => ({
    char: '坐',
    index,
    x: 0,
    y: 0,
    size: 100,
    tileW: 100,
    tileH: 140,
    rotation: 0,
    run: 0,
    startTime: 0,
    endTime: 1,
});

const matchersOf = (wordColors: Array<{ word: string; color: string }>) => prepareWordColorMatchers(wordColors);

describe('resolveZuowangKeywordColors', () => {
    it('is empty when the theme has no keywords', () => {
        expect(resolveZuowangKeywordColors('坐忘道', glyphsOf('坐忘道'), []).size).toBe(0);
        expect(resolveZuowangKeywordColors('坐忘道', glyphsOf('坐忘道'), matchersOf([])).size).toBe(0);
    });

    it('is empty when keyword coloring is switched off', () => {
        const matchers = prepareWordColorMatchers([{ word: '坐忘', color: '#ff0000' }], false);
        expect(resolveZuowangKeywordColors('坐忘道', glyphsOf('坐忘道'), matchers).size).toBe(0);
    });

    it('marks every glyph of a CJK phrase', () => {
        const colors = resolveZuowangKeywordColors(
            '坐忘道心',
            glyphsOf('坐忘道心'),
            matchersOf([{ word: '坐忘', color: '#ff0000' }]),
        );

        expect([...colors.keys()].sort()).toEqual([0, 1]);
        expect(colors.get(0)).toBe('#ff0000');
        expect(colors.get(1)).toBe('#ff0000');
        expect(colors.has(2)).toBe(false);
    });

    it('marks every glyph of an English word', () => {
        const colors = resolveZuowangKeywordColors(
            'Hold this note',
            glyphsOf('Hold this note'),
            matchersOf([{ word: 'note', color: '#00ff00' }]),
        );

        expect([...colors.keys()].sort()).toEqual([10, 11, 12, 13]);
    });

    it('marks a glyph that is made of several code units', () => {
        // 带肤色的表情是一个字形，但占四个 code unit（两个代理对）：范围只要和它有交集就算命中。
        const glyphs = glyphsOf('a👍🏽b');
        expect(glyphs).toHaveLength(3);
        expect(glyphs[1].char).toHaveLength(4);

        const colors = resolveZuowangKeywordColors('a👍🏽b', glyphs, [{
            color: '#0000ff',
            cjkPhrases: ['👍🏽'],
            englishWords: [],
            priority: 2,
        }]);

        expect(colors.has(1)).toBe(true);
        expect(colors.has(0)).toBe(false);
        expect(colors.has(2)).toBe(false);
    });

    it('leaves a keyword that is neither a letter nor a digit to the shared layer', () => {
        // 共享层只把字母数字当关键词（`normalizeWordColorToken` 去掉其余字符），
        // 所以纯符号的关键词进不了 matcher：坐忘照它的结果画，不自己另开一套规则。
        const matchers = matchersOf([{ word: '👍', color: '#0000ff' }]);

        expect(matchers).toEqual([]);
        expect(resolveZuowangKeywordColors('a👍🏽b', glyphsOf('a👍🏽b'), matchers).size).toBe(0);
    });

    it('marks every occurrence of a repeated phrase', () => {
        const colors = resolveZuowangKeywordColors(
            '坐忘坐忘',
            glyphsOf('坐忘坐忘'),
            matchersOf([{ word: '坐忘', color: '#ff0000' }]),
        );

        expect([...colors.keys()].sort()).toEqual([0, 1, 2, 3]);
    });
});

describe('resolveZuowangEmphasis', () => {
    it('leaves an ordinary glyph at its own size', () => {
        expect(resolveZuowangEmphasis(placed(0), false, 1)).toEqual({ keyword: false, scale: 1 });
    });

    it('enlarges a keyword tile a little, without crowding its neighbours', () => {
        // 牌间缝隙只有牌宽的 4–6%：放大太多会压住邻牌。
        for (let index = 0; index < 20; index += 1) {
            const { keyword, scale } = resolveZuowangEmphasis(placed(index), true, 12345);
            expect(keyword).toBe(true);
            expect(scale).toBeGreaterThanOrEqual(1.08);
            expect(scale).toBeLessThanOrEqual(1.18);
        }
    });

    it('gives the same tile the same scale every time', () => {
        expect(resolveZuowangEmphasis(placed(3), true, 777).scale).toBe(resolveZuowangEmphasis(placed(3), true, 777).scale);
    });

    it('gives different tiles different scales', () => {
        const scales = new Set([0, 1, 2, 3, 4].map(index => resolveZuowangEmphasis(placed(index), true, 777).scale));
        expect(scales.size).toBeGreaterThan(1);
    });
});
