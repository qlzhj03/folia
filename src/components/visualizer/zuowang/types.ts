import type { LyricRenderOverride } from '../../../types';
import { DEFAULT_LYRIC_RENDER_OVERRIDE } from '../../../utils/lyricRenderQuality';
import type { ZuowangChapterMode } from './zuowangChapter';

// src/components/visualizer/zuowang/types.ts
// 坐忘（Zuowang）的 tuning：类型、默认值、每个数值项的范围。
// 章节三档与 zuowangChapter.ts 是同一个类型（那一档决定两章怎么换），这里只把它再导出一次给面板和 tuning 用。

export type { ZuowangChapterMode };

/** 章节：auto 跟随段落结构，table 全篇暗章「牌局」，paper 全篇亮章「宣纸」。 */
export const ZUOWANG_CHAPTER_MODES: readonly ZuowangChapterMode[] = ['auto', 'table', 'paper'];

/** 字体：theme 跟主题的字体栈，serif 用同一个模块里的内置宋体栈（参考效果的辨识度靠它）。 */
export type ZuowangTypography = 'theme' | 'serif';

export const ZUOWANG_TYPOGRAPHIES: readonly ZuowangTypography[] = ['theme', 'serif'];

export interface ZuowangTuning {
    /** 分辨率（Canvas 2D 的抗锯齿建了画布就定不下来，只跟倍数）。 */
    render: LyricRenderOverride;
    /** 两章怎么换：跟随段落结构，或全篇暗章 / 全篇亮章。 */
    chapter: ZuowangChapterMode;
    /** 字体栈。字重始终跟主题。 */
    typography: ZuowangTypography;
    /** 关键字着色：主题的关键字（wordColors）用朱砂红一类的强调色；关掉后和别的字一样。 */
    keywordColors: boolean;
    /** 暗章桌面上同时留几行牌：超出时最老的一行被新的一行顶掉。 */
    tableLines: number;
    /** 牌的入场动效（飞入、翻转、残影、烟尘）；关掉后牌直接落定。 */
    tileMotion: boolean;
}

export const ZUOWANG_LIMITS = {
    /** 同时留几行牌：整数。 */
    tableLines: { min: 1, max: 4, step: 1 },
} as const;

export const DEFAULT_ZUOWANG_TUNING: ZuowangTuning = {
    render: DEFAULT_LYRIC_RENDER_OVERRIDE,
    chapter: 'auto',
    typography: 'theme',
    keywordColors: true,
    tableLines: 2,
    tileMotion: true,
};
