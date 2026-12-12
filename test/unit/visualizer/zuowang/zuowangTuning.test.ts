import { describe, expect, it } from 'vitest';
import zuowangTuning, { normalizeZuowangTuning } from '@/components/visualizer/zuowang/tuning';
import { DEFAULT_ZUOWANG_TUNING } from '@/components/visualizer/zuowang/types';

// test/unit/visualizer/zuowang/zuowangTuning.test.ts
// 坐忘的参数从磁盘、导入、同步或 Folium 过来时都归一成一份完整合法的值；
// 分辨率是用户的设置，不给模组改。

describe('normalizeZuowangTuning', () => {
    it('falls back to the defaults for anything that is not an object', () => {
        [undefined, null, 5, 'table', []].forEach(value => {
            expect(normalizeZuowangTuning(value)).toEqual(DEFAULT_ZUOWANG_TUNING);
        });
    });

    it('fills missing fields and drops values of the wrong kind', () => {
        expect(normalizeZuowangTuning({
            chapter: 'stage',
            typography: 'serif',
            keywordColors: 'yes',
            tableLines: '2',
            tileMotion: 0,
        })).toEqual({
            ...DEFAULT_ZUOWANG_TUNING,
            typography: 'serif',
        });
    });

    it('clamps numbers into the slider range and onto whole steps', () => {
        expect(normalizeZuowangTuning({ tableLines: 99 }).tableLines).toBe(4);
        expect(normalizeZuowangTuning({ tableLines: -3 }).tableLines).toBe(1);
        expect(normalizeZuowangTuning({ tableLines: 2.6 }).tableLines).toBe(3);
    });

    it('normalizes the render override on its own', () => {
        expect(normalizeZuowangTuning({ render: { scale: 0.75, antialias: 'off' } }).render).toEqual({
            scale: 0.75,
            antialias: 'off',
        });
        expect(normalizeZuowangTuning({ render: { scale: 7, antialias: 'taa' } }).render).toEqual({
            scale: 'global',
            antialias: 'global',
        });
    });
});

describe('zuowangTuning adapter', () => {
    it('keeps its published storage key and reads the defaults when nothing is bundled', () => {
        expect(zuowangTuning.mode).toBe('zuowang');
        expect(zuowangTuning.storage?.key).toBe('zuowang_tuning');
        expect(zuowangTuning.read()).toEqual(DEFAULT_ZUOWANG_TUNING);
        // read hands back the stored object itself (renderers key caches on its identity), not a normalized copy.
        const bundled = { chapter: 'table' };
        expect(zuowangTuning.read({ zuowang: bundled } as never)).toBe(bundled);
    });

    it('merges a patch onto what is held and normalizes the result', () => {
        const merged = zuowangTuning.storage!.merge(
            { ...DEFAULT_ZUOWANG_TUNING, chapter: 'table' },
            { tableLines: 99 },
        );
        expect(merged).toEqual({ ...DEFAULT_ZUOWANG_TUNING, chapter: 'table', tableLines: 4 });
    });

    it('offers every panel control to mods except the picture cost', () => {
        expect(Object.keys(zuowangTuning.modKeys ?? {}).sort()).toEqual([
            'chapter', 'keywordColors', 'tableLines', 'tileMotion', 'typography',
        ]);
        expect(zuowangTuning.modKeys).not.toHaveProperty('render');
    });
});
