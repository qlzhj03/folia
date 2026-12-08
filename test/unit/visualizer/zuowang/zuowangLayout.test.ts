import { describe, expect, it } from 'vitest';
import { estimateAdvance, isBlankGlyph } from '@/components/visualizer/zuowang/zuowangGlyphs';
import {
    layoutZuowangLine,
    partitionUnits,
    type ZuowangLayoutParams,
} from '@/components/visualizer/zuowang/zuowangLayout';
import type { ZuowangGlyph } from '@/components/visualizer/zuowang/zuowangLine';

// test/unit/visualizer/zuowang/zuowangLayout.test.ts
// 坐忘的排版：牌等宽、牌间缝隙、行首不放标点、空白只占间隔、竖排从右往左换列且拉丁字母侧转、
// 放不下时先折行再整体缩小、字少时放大成巨型单牌。

const PARAMS = (overrides: Partial<ZuowangLayoutParams> = {}): ZuowangLayoutParams => ({
    arrangement: 'row',
    regionWidth: 1000,
    regionHeight: 500,
    fontPx: 100,
    measure: estimateAdvance,
    gap: 0.05,
    minAdvance: 1,
    tileAspect: 1.4,
    linePitch: 1.2,
    maxRuns: 3,
    heroMaxGlyphs: 0,
    heroMaxScale: 3,
    ...overrides,
});

/** 一行字形：默认每个字自成一个实词段；`notWordLike` 里的下标算标点。 */
const glyphsOf = (text: string, notWordLike: number[] = []): ZuowangGlyph[] => (
    Array.from(text).map((char, index) => ({
        char,
        index,
        segment: index,
        wordLike: !notWordLike.includes(index),
        blank: isBlankGlyph(char),
        startTime: index,
        endTime: index + 1,
    }))
);

/**
 * 一行字形，按词分段（与 `segmentLyricWords` 的结果同形）：`segments` 里每一项是一个词或一段标点，
 * 段内的字形共用一个 `segment`；空白与标点段的 `wordLike` 为 false。
 */
const glyphsInSegments = (segments: string[]): ZuowangGlyph[] => {
    const glyphs: ZuowangGlyph[] = [];
    segments.forEach((segment, segmentIndex) => {
        const wordLike = segment.trim().length > 0 && !/^[^\p{L}\p{N}]+$/u.test(segment);
        Array.from(segment).forEach(char => {
            glyphs.push({
                char,
                index: glyphs.length,
                segment: segmentIndex,
                wordLike,
                blank: isBlankGlyph(char),
                startTime: glyphs.length,
                endTime: glyphs.length + 1,
            });
        });
    });
    return glyphs;
};

/** 位置是浮点累加出来的，逐个按容差比。 */
const expectClose = (actual: number[], expected: number[]) => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, 6));
};

describe('layoutZuowangLine', () => {
    it('gives an empty line an empty placement', () => {
        expect(layoutZuowangLine([], PARAMS())).toEqual({
            glyphs: [],
            runs: [],
            fontPx: 0,
            fit: 1,
            bounds: { x: 0, y: 0, width: 0, height: 0 },
            vertical: false,
            hero: false,
        });
    });

    it('lays one row out, centred, with equal tiles a gap apart', () => {
        const placement = layoutZuowangLine(glyphsOf('坐忘道心'), PARAMS());

        expect(placement.vertical).toBe(false);
        expect(placement.hero).toBe(false);
        expect(placement.fit).toBe(1);
        expect(placement.fontPx).toBe(100);
        expect(placement.runs).toEqual([[0, 1, 2, 3]]);
        expectClose(placement.glyphs.map(glyph => glyph.x), [-157.5, -52.5, 52.5, 157.5]);
        expectClose(placement.glyphs.map(glyph => glyph.y), [0, 0, 0, 0]);
        expect(placement.glyphs.every(glyph => glyph.tileW === 100 && glyph.tileH === 140)).toBe(true);
        expect(placement.glyphs.every(glyph => glyph.rotation === 0)).toBe(true);
        expectClose(
            [placement.bounds.x, placement.bounds.y, placement.bounds.width, placement.bounds.height],
            [-207.5, -70, 415, 140],
        );
    });

    it('gives a narrow Latin letter a whole tile, as a mahjong tile is', () => {
        const placement = layoutZuowangLine(glyphsOf('ab'), PARAMS());

        expect(placement.glyphs.map(glyph => glyph.tileW)).toEqual([100, 100]);
    });

    it('keeps the gap between two tiles at gap × the font size', () => {
        const placement = layoutZuowangLine(glyphsOf('坐忘'), PARAMS({ gap: 0.2 }));

        expect(placement.glyphs[1]!.x - placement.glyphs[0]!.x).toBeCloseTo(120, 6);
    });

    it('draws no tile for a blank, but leaves room for it', () => {
        const placement = layoutZuowangLine(glyphsOf('a b'), PARAMS());

        expect(placement.glyphs.map(glyph => glyph.char)).toEqual(['a', 'b']);
        expectClose(placement.glyphs.map(glyph => glyph.x), [-77.5, 77.5]);
    });

    it('keeps punctuation with the word before it, so no row opens with it', () => {
        const placement = layoutZuowangLine(
            glyphsOf('坐，忘道', [1]),
            PARAMS({ regionWidth: 250, regionHeight: 500 }),
        );

        expect(placement.runs.length).toBeGreaterThan(1);
        placement.runs.forEach(run => {
            expect(placement.glyphs[run[0]!]!.char).not.toBe('，');
        });
        expect(placement.glyphs[0]!.run).toBe(placement.glyphs[1]!.run);
    });

    it('keeps punctuation that opens the line with the word after it', () => {
        // 整行以标点开头时，第一行只能带着它；但它不能自己另起一行。
        const placement = layoutZuowangLine(
            glyphsOf('，坐忘', [0]),
            PARAMS({ regionWidth: 250, regionHeight: 500 }),
        );

        expect(placement.runs.length).toBeGreaterThan(1);
        expect(placement.glyphs[0]!.char).toBe('，');
        expect(placement.glyphs[0]!.run).toBe(placement.glyphs[1]!.run);
    });

    it('folds a line that is too wide into rows before it shrinks it', () => {
        const placement = layoutZuowangLine(
            glyphsOf('坐忘道心坐忘道心'),
            PARAMS({ regionWidth: 200, regionHeight: 400 }),
        );

        expect(placement.runs.length).toBe(3);
        expect(placement.fit).toBeCloseTo(200 / 310, 6);
        expect(placement.glyphs).toHaveLength(8);
        // 每个字只出现一次，行与行之间按顺序接着。
        expect(placement.glyphs.map(glyph => glyph.index).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        placement.runs.forEach(run => {
            run.forEach((glyphIndex, position) => {
                if (position > 0) {
                    expect(placement.glyphs[glyphIndex]!.index)
                        .toBeGreaterThan(placement.glyphs[run[position - 1]!]!.index);
                }
            });
        });
    });

    it('shrinks instead of folding when it may only be one row', () => {
        const placement = layoutZuowangLine(
            glyphsOf('坐忘道心坐忘道心'),
            PARAMS({ regionWidth: 200, regionHeight: 400, maxRuns: 1 }),
        );

        expect(placement.runs).toHaveLength(1);
        expect(placement.fit).toBeLessThan(1);
        expect(placement.fontPx).toBeCloseTo(100 * placement.fit, 6);
    });

    it('lays a column out top to bottom, each tile as tall as the aspect says', () => {
        const placement = layoutZuowangLine(glyphsOf('坐忘道'), PARAMS({ arrangement: 'column' }));

        expect(placement.vertical).toBe(true);
        expect(placement.fit).toBe(1);
        expect(placement.glyphs.map(glyph => glyph.x)).toEqual([0, 0, 0]);
        expect(placement.glyphs.map(glyph => glyph.y)).toEqual([-145, 0, 145]);
        expect(placement.glyphs.every(glyph => glyph.tileW === 100 && glyph.tileH === 140)).toBe(true);
        expect(placement.glyphs.every(glyph => glyph.rotation === 0)).toBe(true);
    });

    it('turns a Latin letter sideways in a column and leaves CJK upright', () => {
        const placement = layoutZuowangLine(glyphsOf('a坐'), PARAMS({ arrangement: 'column' }));

        expect(placement.glyphs.map(glyph => glyph.rotation)).toEqual([Math.PI / 2, 0]);
    });

    it('puts the second column to the left of the first', () => {
        const placement = layoutZuowangLine(
            glyphsOf('坐忘道心坐忘道心'),
            PARAMS({ arrangement: 'column', regionWidth: 200, regionHeight: 400 }),
        );

        expect(placement.runs).toHaveLength(2);
        const first = placement.glyphs.find(glyph => glyph.run === 0)!;
        const second = placement.glyphs.find(glyph => glyph.run === 1)!;
        expect(first.x).toBeGreaterThan(0);
        expect(second.x).toBeLessThan(first.x);
    });

    it('enlarges a line of a few glyphs into one hero tile row', () => {
        const placement = layoutZuowangLine(glyphsOf('坐忘'), PARAMS({ heroMaxGlyphs: 2 }));

        expect(placement.hero).toBe(true);
        expect(placement.runs).toEqual([[0, 1]]);
        expect(placement.fit).toBeGreaterThan(1);
        expect(placement.fit).toBeCloseTo(500 / 168, 6);
        expect(placement.fontPx).toBeCloseTo(100 * placement.fit, 6);
    });

    it('leaves a longer line alone and stops the hero tile at its ceiling', () => {
        expect(layoutZuowangLine(glyphsOf('坐忘道'), PARAMS({ heroMaxGlyphs: 2 })).hero).toBe(false);

        const capped = layoutZuowangLine(
            glyphsOf('坐忘'),
            PARAMS({ heroMaxGlyphs: 2, heroMaxScale: 2, regionWidth: 5000, regionHeight: 5000 }),
        );
        expect(capped.hero).toBe(true);
        expect(capped.fit).toBe(2);
    });

    it('keeps every tile inside the bounds it reports', () => {
        const placement = layoutZuowangLine(
            glyphsOf('坐忘道心坐忘道心'),
            PARAMS({ regionWidth: 200, regionHeight: 400 }),
        );

        placement.glyphs.forEach(glyph => {
            expect(glyph.x - glyph.tileW / 2).toBeGreaterThanOrEqual(placement.bounds.x - 1e-6);
            expect(glyph.x + glyph.tileW / 2).toBeLessThanOrEqual(placement.bounds.x + placement.bounds.width + 1e-6);
            expect(glyph.y - glyph.tileH / 2).toBeGreaterThanOrEqual(placement.bounds.y - 1e-6);
            expect(glyph.y + glyph.tileH / 2).toBeLessThanOrEqual(placement.bounds.y + placement.bounds.height + 1e-6);
        });
    });

    it('carries the time of each glyph onto the placement, for the reveal', () => {
        const placement = layoutZuowangLine(glyphsOf('坐忘'), PARAMS());

        expect(placement.glyphs.map(glyph => [glyph.startTime, glyph.endTime])).toEqual([[0, 1], [1, 2]]);
    });
});

describe('layoutZuowangLine with real word segments', () => {
    /** 每行 / 每列的文字，按 `runs` 的顺序。 */
    const textsOf = (placement: ReturnType<typeof layoutZuowangLine>) => (
        placement.runs.map(run => run.map(index => placement.glyphs[index].char).join(''))
    );

    it('never folds a Latin word in the middle', () => {
        // 折行只能落在词与词之间；一行里可以有好几个完整的词。
        const words = ['Hold', 'this', 'note'];
        const placement = layoutZuowangLine(
            glyphsInSegments(['Hold', ' ', 'this', ' ', 'note']),
            PARAMS({ regionWidth: 420, regionHeight: 500 }),
        );

        expect(placement.runs.length).toBeGreaterThan(1);
        const rows = textsOf(placement);
        expect(rows.join('')).toBe(words.join(''));
        words.forEach(word => {
            expect(rows.some(row => row.includes(word)), `${word} in ${JSON.stringify(rows)}`).toBe(true);
        });
    });

    it('never splits a Latin word across columns', () => {
        // 换列只能落在词与词之间；一列里可以有好几个完整的词。
        const words = ['Tisse', 'ce', 'poème', 'divin'];
        const placement = layoutZuowangLine(
            glyphsInSegments(['Tisse', ' ', 'ce', ' ', 'poème', ' ', 'divin']),
            PARAMS({ arrangement: 'column', regionWidth: 320, regionHeight: 420, linePitch: 1.8 }),
        );

        expect(placement.runs.length).toBeGreaterThan(1);
        const columns = textsOf(placement);
        expect(columns.join('')).toBe(words.join(''));
        // 每个词都完整出现在某一列里：没有哪个词被拆到两列。
        words.forEach(word => {
            expect(columns.some(column => column.includes(word)), `${word} in ${JSON.stringify(columns)}`).toBe(true);
        });
    });

    it('still folds CJK between any two characters', () => {
        // 中文长词（分词给的是一整段）照样可以任意断行：这一条不能被词规则误伤。
        const placement = layoutZuowangLine(
            glyphsInSegments(['阴沟里翻船']),
            PARAMS({ regionWidth: 320, regionHeight: 500 }),
        );

        expect(placement.runs.length).toBeGreaterThan(1);
        expect(textsOf(placement).join('')).toBe('阴沟里翻船');
    });

    it('keeps a long vowel mark with the kana before it', () => {
        // 「ー」不能自己起一行：它跟着前一个假名。
        const placement = layoutZuowangLine(
            glyphsInSegments(['コーヒー']),
            PARAMS({ regionWidth: 220, regionHeight: 500 }),
        );

        textsOf(placement).forEach(text => {
            expect(text.startsWith('ー'), text).toBe(false);
        });
    });

    it('keeps the digits of a number together', () => {
        const placement = layoutZuowangLine(
            glyphsInSegments(['2026', '年']),
            PARAMS({ regionWidth: 320, regionHeight: 500 }),
        );

        const texts = textsOf(placement);
        expect(texts.some(text => text.includes('2026')), JSON.stringify(texts)).toBe(true);
        texts.forEach(text => {
            expect(/^2?0?2?6?$/.test(text.replace('年', '')), text).toBe(true);
        });
    });

    it('does not glue two Latin words into one unit', () => {
        // 词与词之间没有空白时也不能粘成一块：它们是不同的 segment。
        const placement = layoutZuowangLine(
            glyphsInSegments(['Hold', 'this']),
            PARAMS({ regionWidth: 320, regionHeight: 500 }),
        );

        expect(placement.runs.length).toBeGreaterThan(1);
        const rows = textsOf(placement);
        expect(rows.join('')).toBe('Holdthis');
        ['Hold', 'this'].forEach(word => {
            expect(rows.some(row => row.includes(word)), `${word} in ${JSON.stringify(rows)}`).toBe(true);
        });
    });

    it('leaves a word that is longer than the region to be shrunk, not split', () => {
        const placement = layoutZuowangLine(
            glyphsInSegments(['international']),
            PARAMS({ regionWidth: 200, regionHeight: 500, maxRuns: 3 }),
        );

        expect(placement.runs).toHaveLength(1);
        expect(placement.fit).toBeLessThan(1);
        expect(textsOf(placement)).toEqual(['international']);
    });
});

describe('partitionUnits', () => {
    const units = (steps: number[], spaces: number[] = []) => steps.map((step, index) => ({
        step,
        space: spaces.includes(index),
    }));

    it('gives nothing for no units', () => {
        expect(partitionUnits([], 3)).toEqual([]);
    });

    it('keeps everything in one run when asked for one', () => {
        expect(partitionUnits(units([1, 1, 1, 1]), 1)).toEqual([[0, 1, 2, 3]]);
    });

    it('makes the longest run as short as it can', () => {
        expect(partitionUnits(units([1, 1, 1, 1]), 2)).toEqual([[0, 1], [2, 3]]);

        // 8 块分 3 段：最长段 3 块就是最优，具体怎么切不钉。
        const eight = partitionUnits(units([1, 1, 1, 1, 1, 1, 1, 1]), 3);
        expect(eight).toHaveLength(3);
        expect(Math.max(...eight.map(run => run.length))).toBe(3);
        expect(eight.flat()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    });

    it('does not count a blank at either end of a run', () => {
        expect(partitionUnits(units([0.5, 1, 1, 0.5], [0, 3]), 2)).toEqual([[0, 1], [2, 3]]);
    });

    it('asks for no more runs than there are units that draw', () => {
        expect(partitionUnits(units([1, 1], [0]), 5)).toEqual([[0, 1]]);
        expect(partitionUnits(units([0.5, 1, 0.5], [0, 2]), 5)).toEqual([[0, 1, 2]]);
        expect(partitionUnits(units([1, 1, 1, 1]), 5)).toHaveLength(4);
    });

    it('treats a missing or broken count as one run', () => {
        expect(partitionUnits(units([1, 1, 1]), Number.NaN)).toEqual([[0, 1, 2]]);
        expect(partitionUnits(units([1, 1, 1]), 0)).toEqual([[0, 1, 2]]);
    });
});
