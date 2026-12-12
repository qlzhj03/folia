import { describe, expect, it } from 'vitest';
import type { Line, Word } from '@/types';
import { estimateAdvance } from '@/components/visualizer/zuowang/zuowangGlyphs';
import { resolveZuowangTableLines } from '@/components/visualizer/zuowang/zuowangScene';
import {
    buildPaperLayoutParams,
    buildTableLayoutParams,
    resolveZuowangTextRegion,
    tableSlotOffsetY,
} from '@/components/visualizer/zuowang/zuowangScene';
import { zuowangDisplayLineIndex, zuowangSceneKey, zuowangStaticTime } from '@/components/visualizer/zuowang/zuowangRuntime';

// test/unit/visualizer/zuowang/zuowangScene.test.ts
// 画面怎么摆：文字区、两章的排版参数、暗章行槽的复用与淡出，以及句间显示哪一行。
// 已有牌不重排：行落在第「序号 mod 行数」个槽里，槽被新行占了才淡出。

const timedLine = (start: number, text: string, duration = 2): Line => {
    const words: Word[] = [{ text, startTime: start, endTime: start + duration }];
    return { fullText: text, startTime: start, endTime: start + duration, words } as Line;
};

const tablePlan = (count: number) => ({
    chapters: Array.from({ length: count }, () => 'table' as const),
    switches: [{ lineIndex: 0, time: 0, chapter: 'table' as const }],
});

describe('resolveZuowangTableLines', () => {
    const lines = [timedLine(0, '一'), timedLine(2, '二'), timedLine(4, '三')];

    it('shows nothing before the first tile starts to arrive', () => {
        expect(resolveZuowangTableLines(lines, tablePlan(3), 0, -1, 2, 0.2)).toEqual([]);
    });

    it('gives each row a fixed slot and keeps the earlier row on screen', () => {
        const visible = resolveZuowangTableLines(lines, tablePlan(3), 2, 4, 2, 0.2);
        expect(visible.map(item => [item.lineIndex, item.slot])).toEqual([[2, 0], [1, 1]]);
        expect(visible.every(item => item.alpha === 1)).toBe(true);
    });

    it('fades the old row inside its own slot instead of moving it', () => {
        // 新行入场前 0.35 秒旧行就开始淡出；淡完之前旧行仍留在原槽里。
        const fading = resolveZuowangTableLines(lines, tablePlan(3), 1, 1.6, 1, 0.2);
        expect(fading.map(item => item.lineIndex)).toEqual([0]);
        expect(fading[0].alpha).toBeGreaterThan(0);
        expect(fading[0].alpha).toBeLessThan(1);

        const settled = resolveZuowangTableLines(lines, tablePlan(3), 1, 2, 1, 0.2);
        expect(settled.map(item => [item.lineIndex, item.alpha])).toEqual([[1, 1]]);
    });

    it('never draws paper lines on the table', () => {
        const plan = {
            chapters: ['table', 'paper'] as ('table' | 'paper')[],
            switches: [{ lineIndex: 0, time: 0, chapter: 'table' as const }],
        };
        expect(resolveZuowangTableLines(lines, plan, 1, 3, 2, 0.2)).toEqual([]);
    });
});

describe('layout params', () => {
    const region = resolveZuowangTextRegion(1000, 600);

    it('puts the text area above the centre of the frame', () => {
        expect(region.width).toBe(840);
        expect(region.height).toBe(420);
        expect(region.centreX).toBe(500);
        expect(region.centreY).toBe(276);
    });

    it('splits the table into slots and sizes tiles by their aspect', () => {
        const params = buildTableLayoutParams(region, 2, estimateAdvance);
        expect(params.arrangement).toBe('row');
        expect(params.fontPx).toBeCloseTo((210 * 0.85) / 1.4);
        expect(params.maxRuns).toBe(2);
        expect(tableSlotOffsetY(region, 2, 0)).toBe(-105);
        expect(tableSlotOffsetY(region, 2, 1)).toBe(105);
    });

    it('uses the whole area in vertical columns on paper', () => {
        const params = buildPaperLayoutParams(region, estimateAdvance);
        expect(params.arrangement).toBe('column');
        expect(params.regionHeight).toBe(region.height);
        expect(params.fontPx).toBeCloseTo(region.height / 6.5);
        expect(params.maxRuns).toBe(4);
    });
});

describe("runtime's discrete inputs", () => {
    const lines = [timedLine(0, '一'), timedLine(2, '二')];

    it('keeps the last started line during gaps, and takes the prop when there is one', () => {
        expect(zuowangDisplayLineIndex(lines, -1, -1)).toBe(-1);
        expect(zuowangDisplayLineIndex(lines, -1, 1)).toBe(0);
        expect(zuowangDisplayLineIndex(lines, -1, 5)).toBe(1);
        expect(zuowangDisplayLineIndex(lines, 0, 5)).toBe(0);
    });

    it('uses a time far enough ahead that a static frame shows every settled tile', () => {
        expect(zuowangStaticTime()).toBeGreaterThan(lines[lines.length - 1].endTime);
    });

    it('rebuilds the scene when the lyrics arrive under the same seed', () => {
        const base = {
            seed: 'zuowang',
            themeSignature: 'theme',
            tuningSignature: 'tuning',
            font: 'serif',
            weight: 700,
            width: 960,
            height: 540,
            scale: 1,
        };
        // 占位行（解析器给序曲的「......」）与完整歌词的种子相同，场景键必须不同。
        const interlude = [timedLine(0, '......')];
        expect(zuowangSceneKey({ ...base, lines: interlude }))
            .not.toBe(zuowangSceneKey({ ...base, lines }));
        expect(zuowangSceneKey({ ...base, lines })).toBe(zuowangSceneKey({ ...base, lines }));
    });
});
