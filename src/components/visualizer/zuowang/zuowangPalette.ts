import type { Theme } from '../../../types';
import { parseColorChannels } from '../../../utils/colorMix';

// src/components/visualizer/zuowang/zuowangPalette.ts
// 坐忘的配色（纯函数）：主题 → 两章各自用到的颜色。
// 暗章「牌局」是近黑台面 + 墨绿 + 米白牌面；亮章「宣纸」是米白纸 + 墨黑 + 墨绿纹线。
// 两章共用的只有朱砂红一个强调色。颜色都从主题派生，主题坏掉（主色和背景分不开）时退到内置的一组，
// 亮暗两套都保证字读得出来：牌面字与牌面的对比、纸上的墨与纸的对比都要够。

export type ZuowangRgb = [number, number, number];

export interface ZuowangPalette {
    /** 暗章的台面底色（近黑）。 */
    table: ZuowangRgb;
    /** 暗章台面上的格线与远景牌堆。 */
    tableLine: ZuowangRgb;
    /** 亮章的纸色（米白）。 */
    paper: ZuowangRgb;
    /** 亮章的墨色（近黑），也是山脊与墨区。 */
    ink: ZuowangRgb;
    /** 纸上的青海波纹线（墨绿）。 */
    wave: ZuowangRgb;
    /** 墨区里的青海波纹线（比墨略亮）。 */
    waveOnInk: ZuowangRgb;
    /** 牌面（米白）。 */
    tileFace: ZuowangRgb;
    /** 牌面下缘（比牌面略暗，牌面的纵向渐变用）。 */
    tileFaceLow: ZuowangRgb;
    /** 牌背与牌的厚度边（墨绿）。 */
    tileBack: ZuowangRgb;
    /** 牌面上的字（墨绿）。 */
    tileInk: ZuowangRgb;
    /** 唯一的强调色（朱砂红）：关键词、光晕、印章。 */
    seal: ZuowangRgb;
    /** 雾带（灰白）。 */
    mist: ZuowangRgb;
    /** 远景剪影（比台面略亮）。 */
    silhouette: ZuowangRgb;
    /** 暗章的底是深色还是浅色：字与光晕按它取反色。 */
    tableIsDark: boolean;
}

const luma = (color: ZuowangRgb) => 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
const mix = (from: ZuowangRgb, to: ZuowangRgb, amount: number): ZuowangRgb => [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
];
const distance = (a: ZuowangRgb, b: ZuowangRgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 读一个 CSS 颜色；读不出来（坏的色值）用后备。 */
const read = (color: string | undefined, fallback: ZuowangRgb): ZuowangRgb => {
    const channels = color ? parseColorChannels(color) : null;
    return channels ? [channels.r / 255, channels.g / 255, channels.b / 255] : fallback;
};

/** 往 target 那边拉，直到和 other 拉开 min 这么远（最多拉到七成）。 */
const pullAway = (color: ZuowangRgb, other: ZuowangRgb, target: ZuowangRgb, min: number): ZuowangRgb => {
    let out = color;
    for (let amount = 0.2; distance(out, other) < min && amount <= 0.7; amount += 0.1) out = mix(color, target, amount);
    return out;
};

/** 两个颜色里更暗的那个与更亮的那个。 */
const darker = (a: ZuowangRgb, b: ZuowangRgb) => (luma(a) <= luma(b) ? a : b);
const lighter = (a: ZuowangRgb, b: ZuowangRgb) => (luma(a) > luma(b) ? a : b);

/** 内置的一组：主题没给颜色或颜色坏掉时用。 */
const FALLBACK: ZuowangPalette = {
    table: [0.035, 0.045, 0.04],
    tableLine: [0.055, 0.14, 0.11],
    paper: [0.86, 0.83, 0.73],
    ink: [0.06, 0.07, 0.06],
    wave: [0.094, 0.212, 0.161],
    waveOnInk: [0.13, 0.17, 0.15],
    tileFace: [0.93, 0.91, 0.84],
    tileFaceLow: [0.85, 0.82, 0.74],
    tileBack: [0.055, 0.231, 0.18],
    tileInk: [0.055, 0.231, 0.18],
    seal: [0.784, 0.196, 0.122],
    mist: [0.78, 0.78, 0.74],
    silhouette: [0.09, 0.12, 0.11],
    tableIsDark: true,
};

/** 关键词的颜色：读不出来的色值用朱砂红，读得出来的往牌面上靠，别和牌面混在一起。 */
export const resolveZuowangKeywordColor = (color: string, palette: ZuowangPalette): ZuowangRgb => {
    const channels = parseColorChannels(color);
    if (!channels) return palette.seal;
    const candidate: ZuowangRgb = [channels.r / 255, channels.g / 255, channels.b / 255];
    return pullAway(candidate, palette.tileFace, palette.tileInk, 0.25);
};

export const resolveZuowangPalette = (theme: Theme): ZuowangPalette => {
    const background = read(theme.backgroundColor, FALLBACK.paper);
    const primary = read(theme.primaryColor, FALLBACK.ink);
    const accent = read(theme.accentColor, FALLBACK.seal);
    const secondary = read(theme.secondaryColor, FALLBACK.wave);

    // 纸与墨：背景亮时背景当纸、主色当墨；背景暗时反过来（否则暗主题的亮章会是一张黑纸）。
    const backgroundIsLight = luma(background) > 0.5;
    let paper = backgroundIsLight ? background : primary;
    let ink = backgroundIsLight ? primary : background;
    // 主色和背景分不开（坏主题）：墨换成纸的反面。
    if (Math.abs(luma(ink) - luma(paper)) < 0.18) {
        ink = luma(paper) > 0.5 ? FALLBACK.ink : FALLBACK.paper;
        paper = luma(ink) > 0.5 ? FALLBACK.paper : luma(paper) > 0.5 ? paper : FALLBACK.paper;
    }

    // 台面跟墨走（近黑），格线是墨绿：次色太接近墨时往更亮处拉，免得看不见。
    const table = darker(ink, mix(ink, FALLBACK.table, 0.5));
    const tableLine = pullAway(
        mix(secondary, FALLBACK.tableLine, 0.5),
        table,
        lighter(secondary, FALLBACK.wave),
        0.08,
    );

    // 纸上的纹线是墨绿：次色和纸太近时往墨那边拉。
    const wave = pullAway(mix(secondary, FALLBACK.wave, 0.5), paper, ink, 0.2);
    // 墨区里的纹线比墨略亮：把纸上的纹线往纸那边提一点。
    const waveOnInk = pullAway(mix(wave, ink, 0.55), ink, paper, 0.05);

    // 牌面永远是米白（牌是实体，不跟主题变色），牌背与牌上的字是墨绿。
    const tileFace = FALLBACK.tileFace;
    const tileFaceLow = FALLBACK.tileFaceLow;
    const tileBack = pullAway(mix(secondary, FALLBACK.tileBack, 0.5), tileFace, FALLBACK.tileInk, 0.5);
    const tileInk = pullAway(tileBack, tileFace, FALLBACK.tileInk, 0.5);

    // 朱砂红：强调色和牌面分不开时往深处拉；主题给的是别的颜色也照样用（唯一的强调色）。
    const seal = pullAway(accent, tileFace, FALLBACK.seal, 0.35);

    const mist = mix(lighter(paper, FALLBACK.mist), FALLBACK.mist, 0.5);
    const silhouette = mix(table, tableLine, 0.45);

    return {
        table,
        tableLine,
        paper,
        ink,
        wave,
        waveOnInk,
        tileFace,
        tileFaceLow,
        tileBack,
        tileInk,
        seal,
        mist,
        silhouette,
        tableIsDark: luma(table) < 0.5,
    };
};

/** CSS 颜色串，绘制层直接用。 */
export const cssOf = (color: ZuowangRgb, alpha = 1): string => {
    const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);
    const base = `rgb(${channel(color[0])}, ${channel(color[1])}, ${channel(color[2])})`;
    return alpha >= 1 ? base : `rgba(${channel(color[0])}, ${channel(color[1])}, ${channel(color[2])}, ${alpha})`;
};
