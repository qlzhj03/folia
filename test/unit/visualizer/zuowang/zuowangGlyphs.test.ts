import { describe, expect, it } from 'vitest';
import {
    createGlyphMeasure,
    estimateAdvance,
    glyphFont,
    isBlankGlyph,
    isUprightGlyph,
    rotatesInVertical,
} from '@/components/visualizer/zuowang/zuowangGlyphs';

// test/unit/visualizer/zuowang/zuowangGlyphs.test.ts
// 坐忘的字形分类：竖排时哪些字直立、哪些侧转 90°，空白怎么算，没有 canvas 时字宽怎么估。

describe('isUprightGlyph', () => {
    it('keeps CJK, kana, hangul and fullwidth forms upright', () => {
        ['坐', '忘', '道', 'あ', 'ア', '한', '，', '。', '！', '　', 'ｱ'].forEach(char => {
            expect(isUprightGlyph(char), char).toBe(true);
        });
    });

    it('turns Latin letters, digits and ASCII punctuation', () => {
        ['a', 'Z', '0', '9', '.', '-', '~', ' '].forEach(char => {
            expect(isUprightGlyph(char), char).toBe(false);
        });
    });
});

describe('rotatesInVertical', () => {
    it('turns Latin and digits in a column', () => {
        ['a', 'Z', '0', '9'].forEach(char => {
            expect(rotatesInVertical(char), char).toBe(true);
        });
    });

    it('leaves CJK upright', () => {
        ['坐', '忘', 'あ', '한'].forEach(char => {
            expect(rotatesInVertical(char), char).toBe(false);
        });
    });

    it('turns the CJK-range symbols that read sideways in a column', () => {
        // 长音、破折号、省略号、波浪线：属于中日文区也要侧转。
        ['ー', '—', '―', '─', '～', '〜', '…', '‥', '－', '-', '_', '=', '~'].forEach(char => {
            expect(rotatesInVertical(char), char).toBe(true);
        });
    });
});

describe('isBlankGlyph', () => {
    it('counts whitespace of every width', () => {
        [' ', '　', '\t', '\n'].forEach(char => {
            expect(isBlankGlyph(char), JSON.stringify(char)).toBe(true);
        });
    });

    it('does not count anything that draws', () => {
        ['坐', 'a', '0', '，', 'ー'].forEach(char => {
            expect(isBlankGlyph(char), char).toBe(false);
        });
    });
});

describe('estimateAdvance', () => {
    it('measures fullwidth glyphs as one em', () => {
        expect(estimateAdvance('坐')).toBe(1);
        expect(estimateAdvance('あ')).toBe(1);
    });

    it('measures a space as 0.3 and the narrow and wide Latin letters apart', () => {
        expect(estimateAdvance(' ')).toBe(0.3);
        expect(estimateAdvance('i')).toBe(0.34);
        expect(estimateAdvance('m')).toBe(0.85);
        expect(estimateAdvance('a')).toBe(0.6);
    });
});

describe('glyphFont', () => {
    it('builds the CSS font shorthand the measurer and the renderer both use', () => {
        expect(glyphFont(500, 100, '"Noto Serif CJK SC", serif')).toBe('500 100px "Noto Serif CJK SC", serif');
    });
});

describe('createGlyphMeasure', () => {
    it('returns a finite positive width, and the same one on a second call', () => {
        const measure = createGlyphMeasure('serif', 500);
        ['坐', 'a', ' ', '0'].forEach(char => {
            const first = measure(char);
            expect(Number.isFinite(first), char).toBe(true);
            expect(first).toBeGreaterThan(0);
            expect(measure(char), char).toBe(first);
        });
    });

    it('measures a char it has never seen without disturbing the ones it has', () => {
        const measure = createGlyphMeasure('serif', 500);
        const known = measure('坐');
        measure('忘');
        measure('道');
        expect(measure('坐')).toBe(known);
    });
});
