import { visualizerHash01 } from '../visualizerSeedHash';
import type { ZuowangPlacedGlyph } from './zuowangLayout';

// src/components/visualizer/zuowang/zuowangTileMotion.ts
// 一块牌在某一时刻的状态（纯函数）：飞入、3D 翻转、残影、落定倾角、烟尘。
// 画面完全由播放时间决定（不积分）：拖进度、暂停、重建都得到同一帧。
// 每块的倾角、飞入方向等随机量用 visualizerHash01 按「种子 + 字下标」取，同一首歌永远一样。
//
// 参考视频实测：牌从右上方沿对角线飞入，初始倾角 15–30° 并持续旋转，飞行中拖 2–3 层暗色残影
// （朝来向拖尾，间距与透明度递减），落定时倾角收敛到 ±1–5° 的随机小角度（每块独立），
// 落定瞬间有一团灰白烟尘。

export interface ZuowangTileMotionParams {
    /** 入场总时长（秒）。 */
    enterDuration: number;
    /** 比这个字的开始时间早多少秒开始入场（唱到时牌已经落定）。 */
    lookahead: number;
    /** 飞入距离：文字区对角线的比例。 */
    flyDistance: number;
    /** 残影层数。 */
    echoCount: number;
    /** 相邻两层残影隔多少入场进度。 */
    echoStep: number;
    /** 落定后烟尘持续多久（秒）。 */
    dustDuration: number;
    /** 静态模式：不入场，直接画定稿（没有翻转、残影与烟尘）。 */
    staticMode: boolean;
}

export const DEFAULT_ZUOWANG_TILE_MOTION: ZuowangTileMotionParams = {
    enterDuration: 0.42,
    lookahead: 0.12,
    flyDistance: 0.32,
    echoCount: 3,
    echoStep: 0.08,
    dustDuration: 0.09,
    staticMode: false,
};

export interface ZuowangTileEcho {
    x: number;
    y: number;
    tilt: number;
    flip: number;
    alpha: number;
}

export interface ZuowangTileState {
    /** 还没到入场时间：这一帧不画。 */
    waiting: boolean;
    /** 牌心，原点是文字区中心。 */
    x: number;
    y: number;
    /** 倾角（弧度）。 */
    tilt: number;
    /** 水平翻转的缩放：1 正对，0 侧立（Canvas 用它模拟绕竖轴的翻转）。 */
    flip: number;
    /** 这一帧画牌面还是牌背。 */
    faceUp: boolean;
    /** 整体缩放（重点字放大）。 */
    scale: number;
    alpha: number;
    /** 残影，从近到远。 */
    echoes: ZuowangTileEcho[];
    /** 烟尘强度 0..1；0 表示不画。 */
    dust: number;
}

const DEG = Math.PI / 180;

/** 飞入倾角 15–30°。 */
const TILT_IN_MIN = 15 * DEG;
const TILT_IN_SPREAD = 15 * DEG;
/** 落定倾角 ±1–5°。 */
const TILT_REST_MIN = 1 * DEG;
const TILT_REST_SPREAD = 4 * DEG;
/** 飞入方向：右上方 35°，每块再偏 ±12°。 */
const FLY_ANGLE = -35 * DEG;
const FLY_SPREAD = 24 * DEG;

const SALT_TILT_IN = 0x1f3d5b79;
const SALT_TILT_IN_SIGN = 0x2c1b3c6d;
const SALT_TILT_REST = 0x3a5f1e27;
const SALT_TILT_REST_SIGN = 0x4b7d2a91;
const SALT_FLY = 0x5d9e3f13;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const easeOutCubic = (value: number) => 1 - (1 - value) ** 3;

/** 翻牌在入场的前七成里走完：牌面朝前时位置还没完全落定。 */
const FLIP_PORTION = 0.7;

interface Pose {
    x: number;
    y: number;
    tilt: number;
    flip: number;
}

/** 入场进度 `progress` 时的位置、倾角与翻转缩放。 */
const poseAt = (
    glyph: ZuowangPlacedGlyph,
    progress: number,
    flyAngle: number,
    tiltIn: number,
    tiltRest: number,
    reach: number,
): Pose => {
    const eased = easeOutCubic(progress);
    const easedFlip = easeOutCubic(clamp01(progress / FLIP_PORTION));
    const distance = (1 - eased) * reach;
    return {
        x: glyph.x + Math.cos(flyAngle) * distance,
        y: glyph.y + Math.sin(flyAngle) * distance,
        tilt: tiltRest + (tiltIn - tiltRest) * (1 - eased),
        // 绕竖轴从 90° 转到 0°：水平缩放取 cos。
        flip: Math.cos((1 - easedFlip) * (Math.PI / 2)),
    };
};

/**
 * 一块牌在 `time` 时刻的状态。`diagonal` 是文字区的对角线长（像素），`emphasisScale` 是重点字的放大倍率。
 * 返回的状态只描述这一帧，不带任何跨帧累积量。
 */
export const resolveZuowangTileState = (
    glyph: ZuowangPlacedGlyph,
    time: number,
    params: ZuowangTileMotionParams,
    seed: number,
    diagonal: number,
    emphasisScale = 1,
): ZuowangTileState => {
    const tiltIn = (TILT_IN_MIN + visualizerHash01(seed, glyph.index, SALT_TILT_IN) * TILT_IN_SPREAD)
        * (visualizerHash01(seed, glyph.index, SALT_TILT_IN_SIGN) < 0.5 ? -1 : 1);
    const tiltRest = (TILT_REST_MIN + visualizerHash01(seed, glyph.index, SALT_TILT_REST) * TILT_REST_SPREAD)
        * (visualizerHash01(seed, glyph.index, SALT_TILT_REST_SIGN) < 0.5 ? -1 : 1);
    const flyAngle = FLY_ANGLE + (visualizerHash01(seed, glyph.index, SALT_FLY) - 0.5) * FLY_SPREAD;

    const settled = (waiting: boolean): ZuowangTileState => ({
        waiting,
        x: glyph.x,
        y: glyph.y,
        tilt: tiltRest,
        flip: 1,
        faceUp: true,
        scale: emphasisScale,
        alpha: 1,
        echoes: [],
        dust: 0,
    });

    if (params.staticMode) return settled(time < glyph.startTime - params.lookahead);

    const local = time - (glyph.startTime - params.lookahead);
    if (local < 0) return settled(true);

    const duration = Math.max(params.enterDuration, 1e-3);
    const progress = clamp01(local / duration);
    const reach = params.flyDistance * diagonal;
    const pose = poseAt(glyph, progress, flyAngle, tiltIn, tiltRest, reach);

    const echoes: ZuowangTileEcho[] = [];
    // 残影整体随主体落定而收干净；层与层之间只按层号变淡，保证越远越淡。
    const fade = 1 - easeOutCubic(progress);
    for (let layer = 0; layer < params.echoCount; layer += 1) {
        const echoProgress = progress - (layer + 1) * params.echoStep;
        if (echoProgress <= 0) break;
        const alpha = Math.max(0, 0.5 - layer * 0.13) * fade;
        if (alpha <= 0.01) continue;
        echoes.push({ ...poseAt(glyph, echoProgress, flyAngle, tiltIn, tiltRest, reach), alpha });
    }

    const dustLocal = local - duration;
    const dust = dustLocal >= 0 && dustLocal < params.dustDuration
        ? 1 - dustLocal / params.dustDuration
        : 0;

    return {
        waiting: false,
        ...pose,
        faceUp: progress >= FLIP_PORTION * 0.5,
        scale: emphasisScale,
        alpha: 1,
        echoes,
        dust,
    };
};
