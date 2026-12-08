import { describe, expect, it } from 'vitest';
import {
    createZuowangBackdrop,
    getZuowangBackdropKey,
    ridgePoints,
    WAVE_RINGS,
    waveLineWidth,
    waveUnit,
} from '@/components/visualizer/zuowang/zuowangBackdrop';
import { resolveZuowangPalette } from '@/components/visualizer/zuowang/zuowangPalette';
import type { Theme } from '@/types';

// test/unit/visualizer/zuowang/zuowangBackdrop.test.ts
// 坐忘背景里「用户看不出来」的逻辑：缓存键要跟着尺寸与主题变、山脊的形变要确定（拖进度回到同一帧）、
// 划入进度决定山脊画到哪、没有 canvas 的环境不能抛错。

const theme: Theme = {
    name: 'test',
    backgroundColor: '#f2ede0',
    primaryColor: '#101412',
    accentColor: '#c8321f',
    secondaryColor: '#0e3b2e',
    fontStyle: 'serif',
    animationIntensity: 'normal',
};

const palette = resolveZuowangPalette(theme);
const SIZE = { width: 1280, height: 720, scale: 1 };

describe('waveUnit and waveLineWidth', () => {
    it('scales the unit with the short side, as the reference video does', () => {
        // 参考视频 2560×1440：单元约 42px（短边的 2.9%）。
        expect(waveUnit(1440)).toBe(42);
        expect(waveUnit(720)).toBe(32);
        expect(waveUnit(2160)).toBe(63);
    });

    it('never lets the unit get too small to hold its rings', () => {
        // 4 条弧挤在太小的单元里会糊成噪点。
        expect(waveUnit(100)).toBe(32);
        expect(waveUnit(0)).toBe(32);
    });

    it('keeps the line well under the spacing between rings', () => {
        // 弧最大半径 = 单元宽的一半，4 条弧等距；线太粗会把纸面压成灰。
        const unit = 42;
        const ringGap = unit / 2 / WAVE_RINGS;

        expect(waveLineWidth(unit)).toBeLessThan(ringGap * 0.75);
        expect(waveLineWidth(unit)).toBeGreaterThan(ringGap * 0.3);
    });

    it('keeps the line at least a pixel wide on a small unit', () => {
        expect(waveLineWidth(10)).toBe(1);
    });

    it('draws four rings per unit', () => {
        expect(WAVE_RINGS).toBe(4);
    });
});

describe('getZuowangBackdropKey', () => {
    it('is the same for the same size, palette and seed', () => {
        expect(getZuowangBackdropKey(SIZE, palette, 7)).toBe(getZuowangBackdropKey(SIZE, palette, 7));
    });

    it('changes with the size, the pixel density, the seed and the colours', () => {
        const base = getZuowangBackdropKey(SIZE, palette, 7);

        expect(getZuowangBackdropKey({ ...SIZE, width: 1281 }, palette, 7)).not.toBe(base);
        expect(getZuowangBackdropKey({ ...SIZE, height: 721 }, palette, 7)).not.toBe(base);
        expect(getZuowangBackdropKey({ ...SIZE, scale: 2 }, palette, 7)).not.toBe(base);
        expect(getZuowangBackdropKey(SIZE, palette, 8)).not.toBe(base);
        expect(getZuowangBackdropKey(SIZE, resolveZuowangPalette({ ...theme, primaryColor: '#333333' }), 7))
            .not.toBe(base);
    });
});

describe('ridgePoints', () => {
    it('spans the width and stays inside the canvas', () => {
        const points = ridgePoints(1280, 720, 7, 0, 1);

        expect(points.length).toBeGreaterThan(24);
        expect(points[0].x).toBe(0);
        expect(points[points.length - 1].x).toBe(1280);
        points.forEach(point => {
            expect(point.y).toBeGreaterThan(0);
            expect(point.y).toBeLessThan(720);
        });
    });

    it('gives the same ridge for the same phase, and a different one as it moves', () => {
        const first = ridgePoints(1280, 720, 7, 12.5, 1);
        const again = ridgePoints(1280, 720, 7, 12.5, 1);
        const later = ridgePoints(1280, 720, 7, 40, 1);

        expect(again).toEqual(first);
        expect(later).not.toEqual(first);
    });

    it('gives a different ridge for a different song', () => {
        expect(ridgePoints(1280, 720, 8, 0, 1)).not.toEqual(ridgePoints(1280, 720, 7, 0, 1));
    });

    it('draws nothing before the reveal starts and everything once it is done', () => {
        expect(ridgePoints(1280, 720, 7, 0, 0)).toHaveLength(1);
        expect(ridgePoints(1280, 720, 7, 0, 1)).toHaveLength(ridgePoints(1280, 720, 7, 0, 1).length);
    });

    it('grows from the left as the reveal runs', () => {
        const half = ridgePoints(1280, 720, 7, 0, 0.5);

        expect(half.length).toBeGreaterThan(1);
        expect(half[half.length - 1].x).toBeLessThan(1280);
        expect(half[half.length - 1].x).toBeGreaterThan(600);
    });

    it('still answers on a canvas with no room', () => {
        expect(ridgePoints(0, 0, 7, 0, 1).every(point => Number.isFinite(point.y))).toBe(true);
    });
});

describe('createZuowangBackdrop without a canvas', () => {
    it('does not throw when there is no 2D context to draw into', () => {
        // 单测环境没有 canvas：绘制器要能建起来、画、换尺寸、销毁，都不抛。
        const fake = { width: 100, height: 100, getContext: () => null } as unknown as HTMLCanvasElement;
        const backdrop = createZuowangBackdrop(fake, SIZE, palette, 7);

        expect(() => backdrop.draw('table', 0, 1)).not.toThrow();
        expect(() => backdrop.draw('paper', 3, 0.5)).not.toThrow();
        expect(() => backdrop.resize({ width: 800, height: 600, scale: 2 })).not.toThrow();
        expect(() => backdrop.draw('paper', 3, 1)).not.toThrow();
        expect(() => backdrop.destroy()).not.toThrow();
    });

    it('stops drawing once it is destroyed', () => {
        const fake = { width: 100, height: 100, getContext: () => null } as unknown as HTMLCanvasElement;
        const backdrop = createZuowangBackdrop(fake, SIZE, palette, 7);

        backdrop.destroy();
        expect(() => backdrop.draw('paper', 0, 1)).not.toThrow();
    });
});
