import { describe, expect, it } from 'vitest';
import type { Line, Word } from '@/types';
import { segmentLyricWords } from '@/utils/lyrics/wordSegmentation';
import { buildZuowangGlyphs, getZuowangLineKey } from '@/components/visualizer/zuowang/zuowangLine';

// test/unit/visualizer/zuowang/zuowangLine.test.ts
// 坐忘把一行拆成排版字形：join 回去必须等于 fullText，逐字时间跟着 parser 的词级时序走，
// 分词归属跟着用户存的分词走，空白只是不画牌。

/** 逐词计时的一行：words 为 [文字, 秒数] 列表。 */
const timedLine = (
    start: number,
    words: Array<[string, number]>,
    extra: Partial<Line> = {},
): Line => {
    let cursor = start;
    const timed: Word[] = words.map(([text, duration]) => {
        const word = { text, startTime: cursor, endTime: cursor + duration };
        cursor += duration;
        return word;
    });
    return {
        fullText: words.map(([text]) => text).join(''),
        startTime: start,
        endTime: cursor,
        words: timed,
        ...extra,
    } as Line;
};

describe('buildZuowangGlyphs', () => {
    it('rebuilds the line exactly, whatever the line holds', () => {
        const lines = [
            timedLine(0, [['坐忘', 1], ['道', 1]]),
            timedLine(0, [['Hold ', 0.5], ['this ', 0.5], ['note', 0.8]]),
            timedLine(0, [['阴沟', 0.8], ['，', 0.2], ['落进', 0.8], ['鞋子头', 1]]),
            timedLine(0, [['a', 0.3], ['👍🏽', 0.3], ['b', 0.3]]),
            timedLine(0, [['한', 0.5], ['글', 0.5]]),
        ];

        lines.forEach(line => {
            const glyphs = buildZuowangGlyphs(line);
            expect(glyphs.map(glyph => glyph.char).join(''), line.fullText).toBe(line.fullText);
        });
    });

    it('gives an empty line no glyphs', () => {
        const line = { fullText: '', startTime: 0, endTime: 0, words: [] } as Line;
        expect(buildZuowangGlyphs(line)).toEqual([]);
    });

    it('numbers the glyphs by their grapheme index and flags the blanks', () => {
        const glyphs = buildZuowangGlyphs(timedLine(0, [['Hold ', 0.5], ['this', 0.5]]));

        expect(glyphs.map(glyph => glyph.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
        expect(glyphs.map(glyph => glyph.blank)).toEqual([false, false, false, false, true, false, false, false, false]);
    });

    it('spreads the time of a word evenly over its glyphs', () => {
        const glyphs = buildZuowangGlyphs(timedLine(0, [['坐忘', 1], ['道', 1]]));

        expect(glyphs.map(glyph => [glyph.char, glyph.startTime, glyph.endTime])).toEqual([
            ['坐', 0, 0.5],
            ['忘', 0.5, 1],
            ['道', 1, 2],
        ]);
    });

    it('spreads the line evenly when it has no words', () => {
        const line = { fullText: '坐忘道', startTime: 0, endTime: 3, words: [] } as Line;
        const glyphs = buildZuowangGlyphs(line);

        expect(glyphs.map(glyph => [glyph.startTime, glyph.endTime])).toEqual([[0, 1], [1, 2], [2, 3]]);
    });

    it('still covers every glyph when a parser word is not found in the text', () => {
        // parser 给的词文本和 fullText 对不上：字形不能丢，时间退到 cursor 上。
        const line = timedLine(0, [['坐忘', 1], ['不存在', 1]]);
        const glyphs = buildZuowangGlyphs(line);

        expect(glyphs.map(glyph => glyph.char).join('')).toBe(line.fullText);
        expect(glyphs.every(glyph => Number.isFinite(glyph.startTime))).toBe(true);
    });

    it('takes the segments from the split the user saved', () => {
        const line = timedLine(0, [['坐忘', 1], ['，', 0.2], ['道', 1]], { wordSegments: ['坐忘', '，', '道'] });
        const glyphs = buildZuowangGlyphs(line);

        expect(glyphs.map(glyph => glyph.segment)).toEqual([0, 0, 1, 2]);
        expect(glyphs.map(glyph => glyph.wordLike)).toEqual([true, true, false, true]);
    });

    it('ignores a saved split that no longer matches the text', () => {
        const line = timedLine(0, [['坐忘道', 2]], { wordSegments: ['坐忘'] });
        const glyphs = buildZuowangGlyphs(line);
        const segments = segmentLyricWords(line);

        // 存的那份分词拼不回原文，不能照搬：退回默认分词，字形一个不少。
        expect(glyphs.map(glyph => glyph.char).join('')).toBe('坐忘道');
        expect(glyphs).toHaveLength(3);
        expect(segments.map(segment => segment.segment).join('')).toBe('坐忘道');
        expect(glyphs.every(glyph => glyph.segment >= 0 && glyph.segment < segments.length)).toBe(true);
        expect(glyphs.every((glyph, index) => index === 0 || glyph.segment >= glyphs[index - 1]!.segment)).toBe(true);
    });
});

describe('getZuowangLineKey', () => {
    it('is the same for the same line', () => {
        const line = timedLine(0, [['坐忘', 1], ['道', 1]]);
        expect(getZuowangLineKey(line)).toBe(getZuowangLineKey(line));
    });

    it('changes when the saved split changes, though the text does not', () => {
        const plain = timedLine(0, [['坐忘道', 2]]);
        const split = timedLine(0, [['坐忘道', 2]], { wordSegments: ['坐忘', '道'] });

        expect(getZuowangLineKey(split)).not.toBe(getZuowangLineKey(plain));
    });

    it('tells lines with different text or timing apart', () => {
        const base = timedLine(0, [['坐忘', 1], ['道', 1]]);
        const later = timedLine(5, [['坐忘', 1], ['道', 1]]);
        const other = timedLine(0, [['坐忘', 1], ['心', 1]]);

        expect(getZuowangLineKey(later)).not.toBe(getZuowangLineKey(base));
        expect(getZuowangLineKey(other)).not.toBe(getZuowangLineKey(base));
    });
});
