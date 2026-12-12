import type { MotionValue } from 'framer-motion';
import type { Line, LyricRenderScale, Theme } from '../../../types';
import { getBuiltinThemeFontStack, resolveThemeFontStack, resolveThemeFontWeight } from '../../../utils/fontStacks';
import { resolveLyricPixelRatio } from '../../../utils/lyricRenderQuality';
import { getLyricsSignature } from '../songHandover';
import { hashVisualizerSeed } from '../visualizerSeedHash';
import { prepareWordColorMatchers, type WordColorMatcher } from '../wordColoring';
import {
    createZuowangBackdrop,
    type ZuowangBackdrop,
    type ZuowangBackdropSize,
} from './zuowangBackdrop';
import {
    resolveZuowangChapterFrame,
    resolveZuowangChapters,
    type ZuowangChapterPlan,
} from './zuowangChapter';
import { createGlyphMeasure, type ZuowangGlyphMeasure } from './zuowangGlyphs';
import { paintZuowangInk } from './zuowangInk';
import { getZuowangLineKey } from './zuowangLine';
import { resolveZuowangPalette, type ZuowangPalette } from './zuowangPalette';
import {
    buildPaperLayoutParams,
    buildTableLayoutParams,
    prepareZuowangLine,
    resolveZuowangTableLines,
    resolveZuowangTextRegion,
    tableSlotOffsetY,
    zuowangLayoutContextKey,
    type ZuowangPreparedLine,
    type ZuowangTextRegion,
} from './zuowangScene';
import { DEFAULT_ZUOWANG_TILE_MOTION } from './zuowangTileMotion';
import { paintZuowangTiles } from './zuowangTiles';
import type { ZuowangTuning } from './types';

// src/components/visualizer/zuowang/zuowangRuntime.ts
// 坐忘的画布运行时：一张 Canvas 2D 画布建一次，换歌在原地换歌词与种子，不重建上下文。
// 每帧只读 currentTime：排版一次算完并缓存，绘制层按逐字时间揭示；行槽固定，所以已有牌不重排。
// 暂停时循环停住，外部拖进度会手动补一帧；静态模式把时间钉在远处，直接画定稿。

export interface ZuowangSong {
    seed: string | number | undefined;
    lines: Line[];
}

export interface ZuowangRuntimeOptions {
    host: HTMLDivElement;
    song: ZuowangSong;
    theme: Theme;
    tuning: ZuowangTuning;
    currentTime: MotionValue<number>;
    lineIndex: number;
    paused: boolean;
    staticMode: boolean;
    showText: boolean;
    /** 播放页透明：不铺纸也不铺台面，只留字。 */
    seeThrough: boolean;
    renderScale: LyricRenderScale;
}

export interface ZuowangRuntime {
    swapSong: (song: ZuowangSong) => void;
    setTheme: (theme: Theme) => void;
    setTuning: (tuning: ZuowangTuning) => void;
    setLineIndex: (lineIndex: number) => void;
    setPlayback: (paused: boolean, staticMode: boolean) => void;
    setShowText: (showText: boolean) => void;
    setSeeThrough: (seeThrough: boolean) => void;
    setRenderScale: (renderScale: LyricRenderScale) => void;
    requestFrame: () => void;
    destroy: () => void;
}

/** 静态模式用这个时间偏移让所有字都已入场；它只决定「画定稿」，不参与任何动画。 */
const STATIC_TIME = 1e6;

/** 没有活动行时（前奏、句间、尾奏）接着显示最后已经开始的那一行。 */
const resolveDisplayLineIndex = (lines: readonly Line[], lineIndex: number, time: number): number => {
    if (lineIndex >= 0 && lineIndex < lines.length) return lineIndex;
    let found = -1;
    for (let index = 0; index < lines.length; index += 1) {
        if (lines[index].startTime <= time) found = index;
        else break;
    }
    return found;
};

/**
 * 场景重建键。歌词内容必须进键：切歌或歌词从占位行换成完整歌词时 seed 可能不变，
 * 而章节表与排版都跟着歌词走，漏掉它会让画面一直停在旧的那一行。
 */
export const zuowangSceneKey = (parts: {
    seed: string | number | undefined;
    lines: Line[];
    themeSignature: string;
    tuningSignature: string;
    font: string;
    weight: number;
    width: number;
    height: number;
    scale: number;
}): string => [
    String(parts.seed ?? 'zuowang'),
    getLyricsSignature(parts.lines),
    parts.themeSignature,
    parts.tuningSignature,
    parts.font,
    parts.weight,
    Math.round(parts.width),
    Math.round(parts.height),
    parts.scale,
].join('|');

export const createZuowangRuntime = (options: ZuowangRuntimeOptions): ZuowangRuntime => {
    const { host, currentTime } = options;
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full pointer-events-none';
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) {
        canvas.remove();
        console.warn('[Zuowang] 2D canvas is unavailable; the text fallback stays on screen');
        throw new Error('Zuowang: 2D canvas is unavailable');
    }

    // 所有会被 React 更新的输入都放在 state 里；每帧只读它，不反过来写 React。
    let state = { ...options };
    let width = Math.max(1, Math.round(host.clientWidth || 1));
    let height = Math.max(1, Math.round(host.clientHeight || 1));
    let pixelRatio = 1;
    let frameId = 0;
    let destroyed = false;

    let palette: ZuowangPalette = resolveZuowangPalette(state.theme);
    let measure: ZuowangGlyphMeasure = createGlyphMeasure('sans-serif', 700);
    let matchers: WordColorMatcher[] = [];
    let plan: ZuowangChapterPlan = { chapters: [], switches: [] };
    let region: ZuowangTextRegion = resolveZuowangTextRegion(width, height);
    let font = 'sans-serif';
    let weight = 700;
    let backdrop: ZuowangBackdrop | null = null;
    let sceneKey = '';
    let cacheKey = '';
    const prepared = new Map<string, ZuowangPreparedLine>();

    const seedOf = (seed: string | number | undefined): number => (
        typeof seed === 'number'
            ? seed >>> 0
            : hashVisualizerSeed(seed ?? 'zuowang')
    );

    /** 排版上下文变了就丢掉旧缓存、重建背景层；歌、主题、tuning、尺寸、字体都在这里。 */
    const syncScene = () => {
        const nextFont = state.tuning.typography === 'serif'
            ? getBuiltinThemeFontStack('serif')
            : resolveThemeFontStack(state.theme);
        const nextWeight = resolveThemeFontWeight(state.theme, 700);
        const nextPalette = resolveZuowangPalette(state.theme);
        const nextRegion = resolveZuowangTextRegion(width, height);
        const themeSignature = [
            state.theme.backgroundColor,
            state.theme.primaryColor,
            state.theme.secondaryColor,
            state.theme.accentColor,
            state.theme.fontStyle,
            state.theme.fontFamily ?? '',
            state.theme.fontWeight ?? 'auto',
            (state.theme.wordColors ?? []).map(entry => `${entry.word}:${entry.color}`).join(','),
        ].join('|');
        const tuningSignature = [
            state.tuning.chapter,
            state.tuning.typography,
            state.tuning.keywordColors,
            state.tuning.tableLines,
            state.tuning.tileMotion,
        ].join('|');
        const key = zuowangSceneKey({
            seed: state.song.seed,
            lines: state.song.lines,
            themeSignature,
            tuningSignature,
            font: nextFont,
            weight: nextWeight,
            width,
            height,
            scale: pixelRatio,
        });
        if (key === sceneKey) return;

        sceneKey = key;
        font = nextFont;
        weight = nextWeight;
        palette = nextPalette;
        region = nextRegion;
        measure = createGlyphMeasure(font, weight);
        matchers = state.tuning.keywordColors ? prepareWordColorMatchers(state.theme.wordColors) : [];
        plan = resolveZuowangChapters(state.song.lines, state.tuning.chapter);
        prepared.clear();
        cacheKey = '';
        backdrop?.destroy();
        const size: ZuowangBackdropSize = { width, height, scale: pixelRatio };
        backdrop = createZuowangBackdrop(canvas, size, palette, seedOf(state.song.seed));
    };

    const prepareLine = (line: Line, chapter: 'table' | 'paper'): ZuowangPreparedLine => {
        const nextKey = zuowangLayoutContextKey({
            seed: state.song.seed,
            font,
            weight,
            region,
            chapter,
            tableLines: state.tuning.tableLines,
        });
        if (nextKey !== cacheKey) {
            prepared.clear();
            cacheKey = nextKey;
        }
        // getZuowangLineKey 覆盖内容、逐字时序与分词写法：重复文本不会串用别人的时间。
        const key = `${chapter}|${getZuowangLineKey(line)}`;
        const found = prepared.get(key);
        if (found) return found;
        const params = chapter === 'table'
            ? buildTableLayoutParams(region, state.tuning.tableLines, measure)
            : buildPaperLayoutParams(region, measure);
        const next = prepareZuowangLine(line, params, matchers, palette, seedOf(state.song.seed));
        prepared.set(key, next);
        return next;
    };

    const draw = () => {
        if (destroyed || width <= 0 || height <= 0) return;
        syncScene();
        if (!backdrop) return;

        const physicalWidth = Math.max(1, Math.round(width * pixelRatio));
        const physicalHeight = Math.max(1, Math.round(height * pixelRatio));
        if (canvas.width !== physicalWidth || canvas.height !== physicalHeight) {
            canvas.width = physicalWidth;
            canvas.height = physicalHeight;
        }

        const time = state.staticMode ? STATIC_TIME : currentTime.get();
        const lines = state.song.lines;
        const timeLine = resolveDisplayLineIndex(lines, state.lineIndex, time);
        const frame = resolveZuowangChapterFrame(plan, timeLine, time);
        const chapter = frame.chapter;
        const line = lines.at(frame.lineIndex);

        // 背景层按画布像素画；画完把变换交还给文字层（按逻辑像素，乘像素密度）。
        context.setTransform(1, 0, 0, 1, 0, 0);
        const ridge = state.seeThrough ? [] : backdrop.draw(chapter, state.staticMode ? 0 : time, frame.reveal);
        if (state.seeThrough) context.clearRect(0, 0, physicalWidth, physicalHeight);
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        if (!state.showText || !line) return;

        const centerX = region.centreX;
        const centerY = region.centreY;
        const keywordColor = palette.seal;
        const options = { palette, font, weight, keywordColor };

        if (chapter === 'table') {
            const next = lines.at(frame.lineIndex + 1);
            const probe = next && plan.chapters[frame.lineIndex + 1] === 'table' ? frame.lineIndex + 1 : frame.lineIndex;
            const visible = resolveZuowangTableLines(
                lines,
                plan,
                probe,
                time,
                state.tuning.tableLines,
                DEFAULT_ZUOWANG_TILE_MOTION.lookahead,
            );
            const motion = {
                ...DEFAULT_ZUOWANG_TILE_MOTION,
                staticMode: state.staticMode || !state.tuning.tileMotion,
            };
            const diagonal = Math.hypot(region.width, region.height);
            visible.forEach(item => {
                const row = lines.at(item.lineIndex);
                if (!row) return;
                const placed = prepareLine(row, 'table');
                context.save();
                context.translate(centerX, centerY + tableSlotOffsetY(region, state.tuning.tableLines, item.slot));
                paintZuowangTiles(context, {
                    placement: placed.placement,
                    time,
                    diagonal,
                    motion,
                    seed: seedOf(state.song.seed),
                    emphasisOf: glyph => placed.emphasis.get(glyph.index) ?? 1,
                    alpha: item.alpha,
                }, {
                    ...options,
                    keywordColor: placed.keywordColor ?? keywordColor,
                    isKeyword: glyph => placed.keywordColors.has(glyph.index),
                });
                context.restore();
            });
            return;
        }

        const placed = prepareLine(line, 'paper');
        context.save();
        context.translate(centerX, centerY);
        paintZuowangInk(context, {
            placement: placed.placement,
            time,
            lineStartTime: line.startTime,
            ridge,
            centreX: centerX * pixelRatio,
            centreY: centerY * pixelRatio,
            scale: pixelRatio,
            staticMode: state.staticMode,
        }, {
            ...options,
            keywordColor: placed.keywordColor ?? keywordColor,
            isKeyword: glyph => placed.keywordColors.has(glyph.index),
        });
        context.restore();
    };

    const tick = () => {
        frameId = 0;
        if (destroyed) return;
        const nextRatio = resolveLyricPixelRatio(window.devicePixelRatio || 1, state.renderScale);
        if (nextRatio !== pixelRatio) {
            pixelRatio = nextRatio;
            sceneKey = '';
        }
        draw();
        if (!state.paused && !state.staticMode) frameId = window.requestAnimationFrame(tick);
    };

    const requestFrame = () => {
        if (destroyed) return;
        if (frameId) window.cancelAnimationFrame(frameId);
        frameId = window.requestAnimationFrame(tick);
    };

    const observer = new ResizeObserver(entries => {
        const entry = entries.at(0);
        if (!entry) return;
        const nextWidth = Math.max(1, Math.round(entry.contentRect.width));
        const nextHeight = Math.max(1, Math.round(entry.contentRect.height));
        if (nextWidth === width && nextHeight === height) return;
        width = nextWidth;
        height = nextHeight;
        requestFrame();
    });
    observer.observe(host);
    requestFrame();

    return {
        swapSong: song => {
            state = { ...state, song };
            requestFrame();
        },
        setTheme: theme => {
            state = { ...state, theme };
            requestFrame();
        },
        setTuning: tuning => {
            state = { ...state, tuning };
            requestFrame();
        },
        setLineIndex: lineIndex => {
            state = { ...state, lineIndex };
            requestFrame();
        },
        setPlayback: (paused, staticMode) => {
            state = { ...state, paused, staticMode };
            requestFrame();
        },
        setShowText: showText => {
            state = { ...state, showText };
            requestFrame();
        },
        setSeeThrough: seeThrough => {
            state = { ...state, seeThrough };
            requestFrame();
        },
        setRenderScale: renderScale => {
            state = { ...state, renderScale };
            requestFrame();
        },
        requestFrame,
        destroy: () => {
            destroyed = true;
            if (frameId) window.cancelAnimationFrame(frameId);
            observer.disconnect();
            backdrop?.destroy();
            prepared.clear();
            canvas.remove();
        },
    };
};

/** 供纯函数单测核对：静态模式下所有字都已过入场时间。 */
export const zuowangStaticTime = (): number => STATIC_TIME;

/** 供纯函数单测核对：句间继续显示的上一行。 */
export const zuowangDisplayLineIndex = resolveDisplayLineIndex;
