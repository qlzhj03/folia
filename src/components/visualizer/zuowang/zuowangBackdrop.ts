import { createVisualizerRng } from '../visualizerSeedHash';
import { cssOf, type ZuowangPalette, type ZuowangRgb } from './zuowangPalette';

// src/components/visualizer/zuowang/zuowangBackdrop.ts
// 坐忘的背景绘制（Canvas 2D）：两章各自的底。
// 暗章「牌局」：近黑台面 + 格线 + 远景牌堆纹理 + 横向雾带 + 暗角。
// 亮章「宣纸」：米白纸 + 青海波满铺 + 墨色山脊（多条等高线）+ 墨区里的青海波。
//
// 缓存策略（每帧只做一件贵的事）：
// - 青海波单元图案、纸面纤维、牌堆纹理都画进离屏 canvas，按「尺寸 × 主题色」做键缓存，只在换主题或改尺寸时重建；
// - 山脊的等高线每帧重画（它持续形变，不能进缓存），但只是几条贝塞尔描边，很便宜；
// - 景深模糊烘焙进缓存层（`filter: blur()` 放进每帧的绘制循环太贵）。
// 山脊形变、纸纹噪点都用 visualizerSeedHash 的确定性随机：拖进度、暂停、重建都得到同一帧。

/**
 * 一个青海波单元的宽（像素）。2560×1440 的参考视频里实测约 42px（短边的 2.9%）。
 * 下限 32px：一个单元要装 4 条同心弧，弧间距太小时纹线会糊成噪点。
 */
export const waveUnit = (shortSide: number) => Math.max(32, Math.round(shortSide * 0.029));

/** 单元里同心半圆弧的条数（参考视频实测 4 条）。 */
export const WAVE_RINGS = 4;

/**
 * 纹线粗细：单元宽的 7.3%。参考视频实测线宽 3.07px / 单元 42px，弧间距 10.5px，线占空比 29%。
 * 线宽超过弧间距的三成就会把纸面压成灰（实测纸占比从 58% 掉到 35%）。
 */
export const waveLineWidth = (unit: number) => Math.max(1, unit * 0.073);

export interface ZuowangBackdropSize {
    width: number;
    height: number;
    /** 像素密度倍数（lyricRenderQuality 给的）。 */
    scale: number;
}

/** 离屏画布的键：尺寸、像素密度与用到的主题色。 */
export interface ZuowangBackdropKey {
    width: number;
    height: number;
    scale: number;
    palette: ZuowangPalette;
    seed: number;
}

export const getZuowangBackdropKey = (size: ZuowangBackdropSize, palette: ZuowangPalette, seed: number): string => {
    const color = (rgb: ZuowangRgb) => rgb.map(value => Math.round(value * 255)).join(',');
    return [
        size.width,
        size.height,
        size.scale,
        seed,
        color(palette.paper),
        color(palette.ink),
        color(palette.wave),
        color(palette.waveOnInk),
        color(palette.table),
        color(palette.tableLine),
        color(palette.mist),
    ].join('|');
};

const createCanvas = (width: number, height: number): HTMLCanvasElement | OffscreenCanvas | null => {
    try {
        if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
        if (typeof document !== 'undefined') {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            return canvas;
        }
    } catch {
        // 没有画布的环境（单测）不画背景。
    }
    return null;
};

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * 青海波（鱼鳞纹）：每个单元是 `WAVE_RINGS` 个同心半圆弧，圆心在单元底边中点，上下相邻两行错位半格。
 * 几何（照参考视频实测）：圆心水平间距 = `unit`、弧最大半径 = `unit / 2`（同一排的弧互不重叠）、
 * 排高 = `unit × 0.76`（弧高占排高的三分之二，下一排的弧顶压住上一排弧的上三分之一，咬合成鱼鳞）。
 * 画法：自上而下逐排画，每排先用底色填掉自己这一排（盖住上一排伸下来的弧）再画自己的弧。
 * 返回可平铺的图案：平铺单元 `unit × 2·rowHeight` 里放上下两排（下排错位半格）。
 */
export const createWavePattern = (
    context: Context2D,
    unit: number,
    lineWidth: number,
    stroke: string,
    fill: string,
): CanvasPattern | null => {
    const rowHeight = Math.round(unit * 0.76);
    const tile = createCanvas(unit, rowHeight * 2);
    if (!tile) return null;
    const tileContext = tile.getContext('2d');
    if (!tileContext) return null;

    tileContext.lineWidth = lineWidth;
    tileContext.lineCap = 'butt';
    tileContext.strokeStyle = stroke;
    tileContext.fillStyle = fill;

    const radius = unit / 2;
    // 上排圆心在 y = rowHeight，下排圆心在 y = 2·rowHeight；下排右移半个单元。
    const rows: Array<{ centreY: number; offsetX: number }> = [
        { centreY: rowHeight, offsetX: 0 },
        { centreY: rowHeight * 2, offsetX: unit / 2 },
    ];

    rows.forEach(row => {
        // 这一排的底：盖住上一排伸下来的弧。
        tileContext.fillRect(0, row.centreY - rowHeight, unit, rowHeight);
        // 左右各多画一个，覆盖平铺接缝。
        for (let column = -1; column <= 1; column += 1) {
            const cx = row.offsetX + column * unit;
            for (let ring = 1; ring <= WAVE_RINGS; ring += 1) {
                tileContext.beginPath();
                tileContext.arc(cx, row.centreY, (radius * ring) / WAVE_RINGS, Math.PI, 0);
                tileContext.stroke();
            }
        }
    });

    return context.createPattern(tile, 'repeat');
};

/** 纸面纤维：随机短划，低透明度，叠在纸色上。生成一次缓存。 */
const paintPaperFibre = (context: Context2D, width: number, height: number, seed: number, color: string) => {
    const rng = createVisualizerRng(seed ^ 0x5f3759df);
    const count = Math.round((width * height) / 5200);
    context.save();
    context.strokeStyle = color;
    context.lineCap = 'round';
    for (let index = 0; index < count; index += 1) {
        const x = rng() * width;
        const y = rng() * height;
        const length = 4 + rng() * 22;
        const angle = (rng() - 0.5) * 0.9;
        context.globalAlpha = 0.03 + rng() * 0.06;
        context.lineWidth = 0.6 + rng() * 0.9;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
        context.stroke();
    }
    context.restore();
};

/**
 * 远景牌堆：大量重复的小牌块堆成山形，越远越淡。
 * 先画进一张离屏层，再整体模糊一次贴上去：带 `filter` 的 context 上逐个 `fillRect` 会让每次绘制都触发一次滤镜，
 * 几千个牌块就是几千次滤镜。景深模糊只在这里烘焙一次，不进每帧循环。
 */
const paintTilePiles = (
    context: Context2D,
    width: number,
    height: number,
    seed: number,
    palette: ZuowangPalette,
) => {
    const layer = createCanvas(width, height);
    const layerContext = layer?.getContext('2d');
    if (!layer || !layerContext) return;

    const rng = createVisualizerRng(seed ^ 0x2545f491);
    const tileW = Math.max(8, Math.round(width * 0.006));
    const tileH = Math.round(tileW * 1.4);
    const stepX = tileW + 2;
    const stepY = Math.max(1, Math.round(tileH * 0.5));

    const peaks = 3 + Math.floor(rng() * 2);
    const horizon = height * 0.72;
    layerContext.fillStyle = cssOf(palette.tableLine);
    for (let peak = 0; peak < peaks; peak += 1) {
        const centreX = width * (0.12 + (peak + rng() * 0.6) / peaks * 0.78);
        const peakHeight = height * (0.16 + rng() * 0.2);
        const halfWidth = width * (0.07 + rng() * 0.08);
        const depth = 0.35 + rng() * 0.5;
        const top = Math.round(horizon - peakHeight);

        for (let y = top; y < horizon; y += stepY) {
            const progress = (y - top) / peakHeight;
            const span = halfWidth * progress;
            for (let x = Math.round(centreX - span); x < centreX + span; x += stepX) {
                // 顶端随机缺牌，边缘随机缺牌：远景只是「像牌堆」，不必整齐。
                if (rng() < 0.12 + (1 - progress) * 0.25) continue;
                layerContext.globalAlpha = Math.min(1, depth * (0.6 + progress * 0.4));
                layerContext.fillRect(x, y, tileW, tileH);
            }
        }
    }

    context.save();
    context.filter = 'blur(1.5px)';
    context.drawImage(layer, 0, 0);
    context.restore();
};

interface CachedLayers {
    key: string;
    /** 宣纸底：纸色 + 纤维 + 青海波。 */
    paper: HTMLCanvasElement | OffscreenCanvas | null;
    /** 暗章台面：底色 + 格线 + 牌堆 + 雾带 + 暗角。 */
    table: HTMLCanvasElement | OffscreenCanvas | null;
}

/**
 * 山脊的等高线（每帧画）：一条主分界线 + 若干条向墨区偏移的细线。
 * `phase` 是形变相位（秒），`reveal` 是划入进度 0..1（章节入场时自左向右划入）。
 * 返回主分界线的采样点，绘制层据此填墨区。
 */
export const ridgePoints = (
    width: number,
    height: number,
    seed: number,
    phase: number,
    reveal: number,
): Array<{ x: number; y: number }> => {
    const rng = createVisualizerRng(seed ^ 0x1b873593);
    // 三个波：主波 + 两个次波，各自的频率、相位、幅度固定（同一首歌、同一帧永远一样）。
    // 幅度合计 0.15：山脊在画布高的 45%–75% 之间起伏（参考视频里山脊在画面中部偏下，
    // 上方留出纸区给竖排歌词）。
    const waves = [
        { frequency: 1.15, offset: rng() * 6.283, amplitude: 0.102 },
        { frequency: 2.6, offset: rng() * 6.283, amplitude: 0.036 },
        { frequency: 5.3, offset: rng() * 6.283, amplitude: 0.013 },
    ];
    const base = 0.6;
    const points: Array<{ x: number; y: number }> = [];
    const steps = Math.max(24, Math.round(width / 24));
    const limit = reveal <= 0 ? 0 : reveal >= 1 ? steps : Math.round(steps * reveal);

    for (let index = 0; index <= limit; index += 1) {
        const t = index / steps;
        let value = base;
        waves.forEach((wave, waveIndex) => {
            // 形变很慢：主波 0.05 弧度/秒，越细的波走得越快一点点。
            value += Math.sin(t * wave.frequency * 6.283 + wave.offset + phase * (0.05 + waveIndex * 0.02))
                * wave.amplitude;
        });
        points.push({ x: t * width, y: value * height });
    }
    return points;
};

/** 把山脊点连成路径（顺滑曲线）。 */
const traceRidge = (context: Context2D, points: Array<{ x: number; y: number }>, offsetY = 0) => {
    if (points.length === 0) return;
    context.beginPath();
    context.moveTo(points[0].x, points[0].y + offsetY);
    for (let index = 1; index < points.length - 1; index += 1) {
        const current = points[index];
        const next = points[index + 1];
        context.quadraticCurveTo(
            current.x,
            current.y + offsetY,
            (current.x + next.x) / 2,
            (current.y + next.y) / 2 + offsetY,
        );
    }
    const last = points[points.length - 1];
    context.lineTo(last.x, last.y + offsetY);
};

/** 画山脊：墨区填充 + 主分界线 + 两侧的等高线。墨区里再铺一层暗的青海波。 */
const paintRidge = (
    context: Context2D,
    width: number,
    height: number,
    points: Array<{ x: number; y: number }>,
    palette: ZuowangPalette,
    waveOnInk: CanvasPattern | null,
) => {
    if (points.length < 2) return;
    const last = points[points.length - 1];

    // 墨区：分界线以下全部填墨。
    context.save();
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) context.lineTo(points[index].x, points[index].y);
    context.lineTo(last.x, height);
    context.lineTo(points[0].x, height);
    context.closePath();
    context.fillStyle = cssOf(palette.ink);
    context.fill();
    if (waveOnInk) {
        context.fillStyle = waveOnInk;
        context.fill();
    }
    context.restore();

    // 等高线：主分界线两侧各几条细线，越远越细、越淡（参考视频里是「一条粗黑带 + 上下两侧的细等高线」）。
    context.save();
    context.lineCap = 'round';
    const baseWidth = Math.max(1.5, height * 0.004);
    const lines = 3;
    const step = height * 0.02;
    for (let line = 0; line < lines; line += 1) {
        const alpha = 0.85 - line * 0.22;
        const lineWidth = baseWidth * (1 - line * 0.2);
        // 墨区一侧：比墨略亮。
        context.strokeStyle = cssOf(palette.waveOnInk);
        context.globalAlpha = alpha;
        context.lineWidth = lineWidth;
        traceRidge(context, points, (line + 1) * step);
        context.stroke();
        // 纸区一侧：比纸略暗。
        context.strokeStyle = cssOf(palette.wave);
        context.globalAlpha = alpha * 0.75;
        traceRidge(context, points, -(line + 1) * step);
        context.stroke();
    }
    context.restore();
};

export interface ZuowangBackdrop {
    /**
     * 重画这一帧的背景。`chapter` 决定画哪一章；`phase` 是形变相位，`reveal` 是章节入场的划入进度。
     * 返回本帧山脊的采样点（暗章没有山脊，返回空数组）：亮章的字要靠它判断自己是不是压在墨区上。
     */
    draw: (chapter: 'table' | 'paper', phase: number, reveal: number) => Array<{ x: number; y: number }>;
    /** 换尺寸、换主题、换像素密度时调用：缓存层按新键重建。 */
    resize: (size: ZuowangBackdropSize) => void;
    /** 释放离屏画布。 */
    destroy: () => void;
}

/**
 * 建一个背景绘制器。`canvas` 是目标画布；缓存层按 `getZuowangBackdropKey` 的键建一次，之后每帧只贴图 + 画山脊。
 */
export const createZuowangBackdrop = (
    canvas: HTMLCanvasElement | OffscreenCanvas,
    size: ZuowangBackdropSize,
    palette: ZuowangPalette,
    seed: number,
): ZuowangBackdrop => {
    const context = canvas.getContext('2d');
    let current = size;
    let cache: CachedLayers | null = null;
    let destroyed = false;

    const ensureCache = (): CachedLayers => {
        const key = getZuowangBackdropKey(current, palette, seed);
        if (cache && cache.key === key) return cache;

        const width = Math.max(1, Math.round(current.width * current.scale));
        const height = Math.max(1, Math.round(current.height * current.scale));
        const shortSide = Math.min(width, height);
        const unit = waveUnit(shortSide);
        const lineWidth = waveLineWidth(unit);

        // ── 宣纸层 ──
        const paper = createCanvas(width, height);
        const paperContext = paper?.getContext('2d');
        if (paper && paperContext) {
            paperContext.fillStyle = cssOf(palette.paper);
            paperContext.fillRect(0, 0, width, height);
            // 纸上的纹线是深墨绿实色（参考视频实测：纸 rgb(220,211,187) 上的纹线 rgb(24,54,41)）。
            const wave = createWavePattern(paperContext, unit, lineWidth, cssOf(palette.wave), cssOf(palette.paper));
            if (wave) {
                paperContext.fillStyle = wave;
                paperContext.fillRect(0, 0, width, height);
            }
            // 纤维叠在纹线上面（纸的质感压在花纹之上），用比纹线淡得多的墨色。
            paintPaperFibre(paperContext, width, height, seed, cssOf(palette.ink));
        }

        // ── 台面层 ──
        const table = createCanvas(width, height);
        const tableContext = table?.getContext('2d');
        if (table && tableContext) {
            tableContext.fillStyle = cssOf(palette.table);
            tableContext.fillRect(0, 0, width, height);
            paintTilePiles(tableContext, width, height, seed, palette);

            // 牌桌格线：横竖各几道，极淡。
            tableContext.save();
            tableContext.strokeStyle = cssOf(palette.tableLine, 0.35);
            tableContext.lineWidth = Math.max(1, shortSide * 0.0012);
            const grid = Math.max(3, Math.round(shortSide / 180));
            for (let index = 1; index < grid; index += 1) {
                const y = (height / grid) * index;
                tableContext.beginPath();
                tableContext.moveTo(0, y);
                tableContext.lineTo(width, y);
                tableContext.stroke();
            }
            for (let index = 1; index < grid; index += 1) {
                const x = (width / grid) * index;
                tableContext.beginPath();
                tableContext.moveTo(x, 0);
                tableContext.lineTo(x, height);
                tableContext.stroke();
            }
            tableContext.restore();

            // 横向雾带：压在牌堆山脚的一道灰白渐变（参考视频里牌堆半隐在雾里）。
            const mist = tableContext.createLinearGradient(0, height * 0.6, 0, height);
            mist.addColorStop(0, cssOf(palette.mist, 0));
            mist.addColorStop(0.5, cssOf(palette.mist, 0.3));
            mist.addColorStop(1, cssOf(palette.mist, 0.1));
            tableContext.fillStyle = mist;
            tableContext.fillRect(0, height * 0.6, width, height * 0.4);

            // 暗角。
            const vignette = tableContext.createRadialGradient(
                width / 2, height / 2, shortSide * 0.35,
                width / 2, height / 2, Math.hypot(width, height) / 2,
            );
            vignette.addColorStop(0, cssOf(palette.table, 0));
            vignette.addColorStop(1, cssOf(palette.table, 0.7));
            tableContext.fillStyle = vignette;
            tableContext.fillRect(0, 0, width, height);
        }

        cache = { key, paper, table };
        return cache;
    };

    let waveOnInkPattern: CanvasPattern | null = null;

    const draw = (chapter: 'table' | 'paper', phase: number, reveal: number) => {
        if (destroyed || !context) return [];
        const layers = ensureCache();
        const width = canvas.width;
        const height = canvas.height;
        context.clearRect(0, 0, width, height);

        if (chapter === 'table') {
            if (layers.table) context.drawImage(layers.table, 0, 0, width, height);
            return [];
        }

        if (layers.paper) context.drawImage(layers.paper, 0, 0, width, height);

        // 山脊每帧画（持续形变）；墨区里的青海波图案建一次。
        if (!waveOnInkPattern) {
            const unit = waveUnit(Math.min(width, height));
            waveOnInkPattern = createWavePattern(context, unit, waveLineWidth(unit), cssOf(palette.waveOnInk, 0.5), cssOf(palette.ink));
        }
        const points = ridgePoints(width, height, seed, phase, reveal);
        paintRidge(context, width, height, points, palette, waveOnInkPattern);
        return points;
    };

    const resize = (next: ZuowangBackdropSize) => {
        current = next;
        waveOnInkPattern = null;
    };

    const destroy = () => {
        destroyed = true;
        // 离屏画布没有显式的释放接口：丢掉引用交给 GC；图案同理。
        cache = null;
        waveOnInkPattern = null;
    };

    return { draw, resize, destroy };
};
