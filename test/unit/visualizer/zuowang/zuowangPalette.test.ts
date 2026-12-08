import { describe, expect, it } from 'vitest';
import type { Theme } from '@/types';
import {
    cssOf,
    resolveZuowangKeywordColor,
    resolveZuowangPalette,
    type ZuowangPalette,
    type ZuowangRgb,
} from '@/components/visualizer/zuowang/zuowangPalette';

// test/unit/visualizer/zuowang/zuowangPalette.test.ts
// 坐忘的配色：纸与墨从主题派生且永远分得开，牌面是米白、牌上的字与朱砂红都读得出来，
// 坏主题与坏色值有退路。

const luma = (color: ZuowangRgb) => 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
const distance = (a: ZuowangRgb, b: ZuowangRgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const theme = (overrides: Partial<Theme> = {}): Theme => ({
    name: 'test',
    backgroundColor: '#f2ede0',
    primaryColor: '#101412',
    accentColor: '#c8321f',
    secondaryColor: '#0e3b2e',
    fontStyle: 'serif',
    animationIntensity: 'normal',
    ...overrides,
});

describe('resolveZuowangPalette', () => {
    it('reads paper from a light background and ink from the primary colour', () => {
        const palette = resolveZuowangPalette(theme());

        expect(luma(palette.paper)).toBeGreaterThan(0.7);
        expect(luma(palette.ink)).toBeLessThan(0.2);
    });

    it('swaps them for a dark theme, so the paper chapter is still paper', () => {
        const palette = resolveZuowangPalette(theme({ backgroundColor: '#0c100e', primaryColor: '#ece6d4' }));

        expect(luma(palette.paper)).toBeGreaterThan(0.7);
        expect(luma(palette.ink)).toBeLessThan(0.2);
        expect(palette.tableIsDark).toBe(true);
    });

    it('keeps paper and ink apart even when the theme gives them the same colour', () => {
        const palette = resolveZuowangPalette(theme({ backgroundColor: '#808080', primaryColor: '#808080' }));

        expect(Math.abs(luma(palette.ink) - luma(palette.paper))).toBeGreaterThan(0.4);
    });

    it('survives colours it cannot parse', () => {
        const palette = resolveZuowangPalette(theme({
            backgroundColor: 'not-a-colour',
            primaryColor: '',
            accentColor: 'rgb(',
            secondaryColor: '???',
        }));

        expect(Number.isFinite(luma(palette.paper))).toBe(true);
        expect(Number.isFinite(luma(palette.ink))).toBe(true);
        expect(Math.abs(luma(palette.ink) - luma(palette.paper))).toBeGreaterThan(0.4);
    });

    it('keeps the wave lines visible on the paper', () => {
        const palette = resolveZuowangPalette(theme({ secondaryColor: '#f2ede0' }));

        expect(distance(palette.wave, palette.paper)).toBeGreaterThan(0.2);
    });

    it('keeps the table lines visible on the table', () => {
        const palette = resolveZuowangPalette(theme({ backgroundColor: '#0c100e', primaryColor: '#0c100e' }));

        expect(distance(palette.tableLine, palette.table)).toBeGreaterThan(0.05);
    });

    it('keeps the tile face light and the tile ink dark, whatever the theme says', () => {
        // 牌是实体：牌面永远米白，牌上的字永远读得出来。
        const light = resolveZuowangPalette(theme());
        const dark = resolveZuowangPalette(theme({ backgroundColor: '#0c100e', primaryColor: '#ece6d4' }));

        [light, dark].forEach(palette => {
            expect(luma(palette.tileFace)).toBeGreaterThan(0.75);
            expect(distance(palette.tileInk, palette.tileFace)).toBeGreaterThan(0.5);
            expect(distance(palette.tileBack, palette.tileFace)).toBeGreaterThan(0.5);
            expect(distance(palette.seal, palette.tileFace)).toBeGreaterThan(0.35);
        });
    });

    it('keeps the tile face a touch darker at its lower edge than at the top', () => {
        const palette = resolveZuowangPalette(theme());

        expect(luma(palette.tileFaceLow)).toBeLessThan(luma(palette.tileFace));
        expect(luma(palette.tileFaceLow)).toBeGreaterThan(0.6);
    });

    it('gives every colour a value inside 0..1', () => {
        const palette = resolveZuowangPalette(theme());
        const colours: ZuowangRgb[] = [
            palette.table, palette.tableLine, palette.paper, palette.ink, palette.wave, palette.waveOnInk,
            palette.tileFace, palette.tileFaceLow, palette.tileBack, palette.tileInk, palette.seal,
            palette.mist, palette.silhouette,
        ];

        colours.forEach(colour => {
            expect(colour).toHaveLength(3);
            colour.forEach(value => {
                expect(Number.isFinite(value)).toBe(true);
                expect(value).toBeGreaterThanOrEqual(0);
                expect(value).toBeLessThanOrEqual(1);
            });
        });
    });
});

describe('resolveZuowangKeywordColor', () => {
    const palette = (): ZuowangPalette => resolveZuowangPalette(theme());

    it('keeps a colour that already reads on the tile', () => {
        const color = resolveZuowangKeywordColor('#1d4ed8', palette());

        expect(distance(color, palette().tileFace)).toBeGreaterThan(0.25);
    });

    it('pulls a colour that would vanish on the tile away from it', () => {
        const color = resolveZuowangKeywordColor('#f5f0e2', palette());

        expect(distance(color, palette().tileFace)).toBeGreaterThan(0.25);
    });

    it('falls back to the seal red for a colour it cannot parse', () => {
        expect(resolveZuowangKeywordColor('nonsense', palette())).toEqual(palette().seal);
    });
});

describe('cssOf', () => {
    it('writes a plain rgb string', () => {
        expect(cssOf([1, 0.5, 0])).toBe('rgb(255, 128, 0)');
    });

    it('writes rgba when given an alpha', () => {
        expect(cssOf([1, 1, 1], 0.25)).toBe('rgba(255, 255, 255, 0.25)');
    });

    it('clamps values that fall outside 0..1', () => {
        expect(cssOf([-1, 2, 0.5])).toBe('rgb(0, 255, 128)');
    });
});
