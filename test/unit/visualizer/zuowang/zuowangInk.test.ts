import { describe, expect, it } from 'vitest';
import { crossesRidge, isOverInk, ridgeHeightAt, ridgeToLocal } from '@/components/visualizer/zuowang/zuowangInk';

// test/unit/visualizer/zuowang/zuowangInk.test.ts
// 亮章裸字压在墨区上要反色：判断依据是背景绘制器这一帧返回的山脊采样点。

const RIDGE = [
    { x: 0, y: 100 },
    { x: 100, y: 200 },
    { x: 200, y: 100 },
];

describe('ridgeHeightAt', () => {
    it('has no ridge before the chapter has drawn one', () => {
        expect(ridgeHeightAt([], 50)).toBeNull();
    });

    it('reads the sampled points exactly', () => {
        expect(ridgeHeightAt(RIDGE, 0)).toBe(100);
        expect(ridgeHeightAt(RIDGE, 100)).toBe(200);
        expect(ridgeHeightAt(RIDGE, 200)).toBe(100);
    });

    it('interpolates between two samples', () => {
        expect(ridgeHeightAt(RIDGE, 50)).toBeCloseTo(150, 6);
        expect(ridgeHeightAt(RIDGE, 25)).toBeCloseTo(125, 6);
        expect(ridgeHeightAt(RIDGE, 150)).toBeCloseTo(150, 6);
    });

    it('clamps outside the sampled range instead of throwing', () => {
        expect(ridgeHeightAt(RIDGE, -500)).toBe(100);
        expect(ridgeHeightAt(RIDGE, 9999)).toBe(100);
    });

    it('survives two samples at the same x', () => {
        // 真实山脊的 x 严格递增；这里只是钉住「跨度为 0 时不产生 NaN」。
        const flat = [{ x: 10, y: 50 }, { x: 10, y: 80 }, { x: 20, y: 60 }];

        expect(ridgeHeightAt(flat, 10)).toBe(50);
        expect(ridgeHeightAt(flat, 15)).toBeCloseTo(70, 6);
        expect(Number.isNaN(ridgeHeightAt(flat, 15))).toBe(false);
    });
});

describe('isOverInk', () => {
    it('is false when the chapter has no ridge yet', () => {
        expect(isOverInk([], 0, 9999)).toBe(false);
    });

    it('is true below the ridge and false above it', () => {
        // x = 100 处山脊在 y = 200。
        expect(isOverInk(RIDGE, 100, 250)).toBe(true);
        expect(isOverInk(RIDGE, 100, 150)).toBe(false);
    });

    it('reads the ridge at the x it is given, not at the origin', () => {
        // 同一个 y = 180：x = 0 处山脊在 100（字在墨区上），x = 100 处山脊在 200（字在纸区上）。
        expect(isOverInk(RIDGE, 0, 180)).toBe(true);
        expect(isOverInk(RIDGE, 100, 180)).toBe(false);
    });

    it('treats a glyph sitting exactly on the ridge as over the ink', () => {
        expect(isOverInk(RIDGE, 100, 200)).toBe(false);
        expect(isOverInk(RIDGE, 100, 201)).toBe(true);
    });
});

describe('crossesRidge', () => {
    it('is false when the chapter has no ridge yet', () => {
        expect(crossesRidge([], 100, 200, 500)).toBe(false);
    });

    it('is true when the glyph straddles the ridge', () => {
        // x = 100 处山脊在 y = 200；字心在 190、字高 40（一半 20）时上下两半分居两侧。
        expect(crossesRidge(RIDGE, 100, 190, 20)).toBe(true);
    });

    it('is false when the glyph clears the ridge on either side', () => {
        expect(crossesRidge(RIDGE, 100, 150, 20)).toBe(false);
        expect(crossesRidge(RIDGE, 100, 260, 20)).toBe(false);
    });

    it('is false for a glyph whose edge only touches the ridge', () => {
        expect(crossesRidge(RIDGE, 100, 180, 20)).toBe(false);
        expect(crossesRidge(RIDGE, 100, 220, 20)).toBe(false);
    });

    it('covers more glyphs as they get taller', () => {
        expect(crossesRidge(RIDGE, 100, 150, 20)).toBe(false);
        expect(crossesRidge(RIDGE, 100, 150, 60)).toBe(true);
    });
});

describe('ridgeToLocal', () => {
    it('turns canvas pixels into the text layer’s logical pixels at any density', () => {
        // 2 倍密度、文字区中心在画布 (960, 496)：左边缘回到 -480，右边缘回到 +480。
        expect(ridgeToLocal([{ x: 0, y: 496 }, { x: 1920, y: 992 }], 2, 960, 496)).toEqual([
            { x: -480, y: 0 },
            { x: 480, y: 248 },
        ]);
    });

    it('leaves a 1× ridge where it is, relative to the centre', () => {
        expect(ridgeToLocal([{ x: 100, y: 200 }], 1, 480, 248)).toEqual([{ x: -380, y: -48 }]);
    });
});
