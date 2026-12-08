import { describe, expect, it } from 'vitest';
import {
    DEFAULT_ZUOWANG_TILE_MOTION,
    resolveZuowangTileState,
    type ZuowangTileMotionParams,
} from '@/components/visualizer/zuowang/zuowangTileMotion';
import type { ZuowangPlacedGlyph } from '@/components/visualizer/zuowang/zuowangLayout';

// test/unit/visualizer/zuowang/zuowangTileMotion.test.ts
// 一块牌在某一时刻的状态：还没到时不画；入场时从右上方飞入、倾角收敛、绕竖轴翻转、拖残影；
// 落定后倾角稳定、牌面朝前、残影收干净、烟尘只持续一小段。画面只由时间决定。

const MOTION = (overrides: Partial<ZuowangTileMotionParams> = {}): ZuowangTileMotionParams => ({
    ...DEFAULT_ZUOWANG_TILE_MOTION,
    ...overrides,
});

const glyph = (overrides: Partial<ZuowangPlacedGlyph> = {}): ZuowangPlacedGlyph => ({
    char: '坐',
    index: 0,
    x: 0,
    y: 0,
    size: 100,
    tileW: 100,
    tileH: 140,
    rotation: 0,
    run: 0,
    startTime: 10,
    endTime: 11,
    ...overrides,
});

const DIAGONAL = 1000;
const SEED = 20261209;

describe('resolveZuowangTileState', () => {
    it('does not draw the tile before its entrance starts', () => {
        const state = resolveZuowangTileState(glyph(), 0, MOTION(), SEED, DIAGONAL);

        expect(state.waiting).toBe(true);
        expect(state.echoes).toEqual([]);
        expect(state.dust).toBe(0);
    });

    it('starts entering a little before the glyph is sung', () => {
        const motion = MOTION({ lookahead: 0.12 });
        const before = resolveZuowangTileState(glyph(), 10 - 0.13, motion, SEED, DIAGONAL);
        const during = resolveZuowangTileState(glyph(), 10 - 0.11, motion, SEED, DIAGONAL);

        expect(before.waiting).toBe(true);
        expect(during.waiting).toBe(false);
    });

    it('comes in from the upper right and settles on its own place', () => {
        const motion = MOTION();
        const start = resolveZuowangTileState(glyph(), 10 - motion.lookahead + 0.001, motion, SEED, DIAGONAL);
        const end = resolveZuowangTileState(glyph(), 10 + 5, motion, SEED, DIAGONAL);

        // 来向是右上方：刚入场时在终点的右边、上边。
        expect(start.x).toBeGreaterThan(end.x);
        expect(start.y).toBeLessThan(end.y);
        expect(end.x).toBe(glyph().x);
        expect(end.y).toBe(glyph().y);
    });

    it('turns from edge-on to face-up while it flies', () => {
        const motion = MOTION();
        const start = resolveZuowangTileState(glyph(), 10 - motion.lookahead + 0.001, motion, SEED, DIAGONAL);
        const mid = resolveZuowangTileState(glyph(), 10 - motion.lookahead + motion.enterDuration * 0.35, motion, SEED, DIAGONAL);
        const end = resolveZuowangTileState(glyph(), 10 + 5, motion, SEED, DIAGONAL);

        expect(start.flip).toBeLessThan(0.05);
        expect(start.faceUp).toBe(false);
        expect(mid.flip).toBeGreaterThan(start.flip);
        expect(end.flip).toBeCloseTo(1, 5);
        expect(end.faceUp).toBe(true);
    });

    it('trails echoes towards where it came from, each one fainter', () => {
        const motion = MOTION();
        const state = resolveZuowangTileState(glyph(), 10 - motion.lookahead + motion.enterDuration * 0.6, motion, SEED, DIAGONAL);

        expect(state.echoes.length).toBeGreaterThan(0);
        expect(state.echoes.length).toBeLessThanOrEqual(motion.echoCount);
        state.echoes.forEach((echo, index) => {
            expect(echo.alpha).toBeGreaterThan(0);
            expect(echo.alpha).toBeLessThanOrEqual(0.5);
            // 越远的残影越靠近来向。
            expect(echo.x).toBeGreaterThanOrEqual(state.x);
            expect(echo.y).toBeLessThanOrEqual(state.y);
            if (index > 0) {
                expect(echo.alpha).toBeLessThan(state.echoes[index - 1].alpha);
                expect(echo.x).toBeGreaterThanOrEqual(state.echoes[index - 1].x);
            }
        });
    });

    it('has no echoes left once the tile has landed', () => {
        const motion = MOTION();
        const state = resolveZuowangTileState(glyph(), 10 + 5, motion, SEED, DIAGONAL);

        expect(state.echoes).toEqual([]);
    });

    it('settles at a small tilt, each tile at its own', () => {
        const motion = MOTION();
        const tilts = [0, 1, 2, 3, 4, 5].map(index => (
            resolveZuowangTileState(glyph({ index }), 99, motion, SEED, DIAGONAL).tilt
        ));

        tilts.forEach(tilt => {
            // 落定倾角 ±1–5°。
            expect(Math.abs(tilt)).toBeGreaterThanOrEqual((1 * Math.PI) / 180 - 1e-9);
            expect(Math.abs(tilt)).toBeLessThanOrEqual((5 * Math.PI) / 180 + 1e-9);
        });
        expect(new Set(tilts).size).toBeGreaterThan(1);
    });

    it('starts at a steep tilt and eases into the resting one', () => {
        const motion = MOTION();
        const start = resolveZuowangTileState(glyph(), 10 - motion.lookahead + 0.001, motion, SEED, DIAGONAL);
        const end = resolveZuowangTileState(glyph(), 10 + 5, motion, SEED, DIAGONAL);

        // 飞入倾角 15–30°。
        expect(Math.abs(start.tilt)).toBeGreaterThanOrEqual((15 * Math.PI) / 180 - 1e-9);
        expect(Math.abs(start.tilt)).toBeLessThanOrEqual((30 * Math.PI) / 180 + 1e-9);
        expect(Math.abs(end.tilt)).toBeLessThan(Math.abs(start.tilt));
    });

    it('kicks up dust only for a moment after landing', () => {
        const motion = MOTION();
        const landing = 10 - motion.lookahead + motion.enterDuration;

        expect(resolveZuowangTileState(glyph(), landing - 0.01, motion, SEED, DIAGONAL).dust).toBe(0);
        expect(resolveZuowangTileState(glyph(), landing + 0.001, motion, SEED, DIAGONAL).dust).toBeGreaterThan(0);
        expect(resolveZuowangTileState(glyph(), landing + motion.dustDuration / 2, motion, SEED, DIAGONAL).dust).toBeGreaterThan(0);
        expect(resolveZuowangTileState(glyph(), landing + motion.dustDuration + 0.01, motion, SEED, DIAGONAL).dust).toBe(0);
    });

    it('scales an emphasised tile without moving it', () => {
        const motion = MOTION();
        const plain = resolveZuowangTileState(glyph(), 99, motion, SEED, DIAGONAL, 1);
        const big = resolveZuowangTileState(glyph(), 99, motion, SEED, DIAGONAL, 1.15);

        expect(big.scale).toBeCloseTo(1.15, 6);
        expect(plain.scale).toBe(1);
        expect(big.x).toBe(plain.x);
        expect(big.y).toBe(plain.y);
    });

    it('draws the settled tile straight away in static mode', () => {
        const motion = MOTION({ staticMode: true });
        const state = resolveZuowangTileState(glyph(), 10 + 0.01, motion, SEED, DIAGONAL);

        expect(state.waiting).toBe(false);
        expect(state.flip).toBe(1);
        expect(state.faceUp).toBe(true);
        expect(state.echoes).toEqual([]);
        expect(state.dust).toBe(0);
        expect(state.x).toBe(glyph().x);
        expect(state.y).toBe(glyph().y);
    });

    it('still waits for the glyph in static mode', () => {
        const motion = MOTION({ staticMode: true });
        expect(resolveZuowangTileState(glyph(), 0, motion, SEED, DIAGONAL).waiting).toBe(true);
    });

    it('gives the same frame for the same time, whatever happened before', () => {
        const motion = MOTION();
        const first = resolveZuowangTileState(glyph(), 10.2, motion, SEED, DIAGONAL);
        // 中间看过别的时刻，再回到同一时刻：结果必须一模一样（画面只由时间决定）。
        resolveZuowangTileState(glyph(), 10.9, motion, SEED, DIAGONAL);
        resolveZuowangTileState(glyph(), 3, motion, SEED, DIAGONAL);
        const again = resolveZuowangTileState(glyph(), 10.2, motion, SEED, DIAGONAL);

        expect(again).toEqual(first);
    });

    it('changes with the seed, so another song lands its tiles differently', () => {
        const motion = MOTION();
        const a = resolveZuowangTileState(glyph(), 99, motion, 1, DIAGONAL);
        const b = resolveZuowangTileState(glyph(), 99, motion, 2, DIAGONAL);

        expect(a.tilt).not.toBe(b.tilt);
    });
});
