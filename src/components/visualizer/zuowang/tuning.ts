import { normalizeLyricRenderOverride } from '../../../utils/lyricRenderQuality';
import { defineVisualizerTuning, modChoice, modNumber, MOD_SWITCH, numberWithin, type StoredTuningFields } from '../tuningDefinition';
import {
    DEFAULT_ZUOWANG_TUNING,
    ZUOWANG_CHAPTER_MODES,
    ZUOWANG_LIMITS,
    ZUOWANG_TYPOGRAPHIES,
    type ZuowangTuning,
} from './types';

// src/components/visualizer/zuowang/tuning.ts
// 坐忘的 tuning：默认值、在设置 store 里的字段、存在哪。渲染器经 read() 从 tuning 包里取（entry.tsx），没有具名 prop。

declare module '../tuningDefinition' {
    interface VisualizerTuningSettings extends StoredTuningFields<'zuowangTuning', 'handleSetZuowangTuning', 'handleResetZuowangTuning', ZuowangTuning> {
        /** 只用来把这三个字段并入全局设置类型；可选字段不会进 store 的快照。 */
        zuowangTuningFields?: never;
    }
}

/** 存着的值、导入或同步来的值，读成一份完整合法的 tuning：缺的、类型不对的用默认，数值夹进范围并落在整步上。 */
export const normalizeZuowangTuning = (stored: unknown): ZuowangTuning => {
    const values = (stored && typeof stored === 'object' ? stored : {}) as Partial<Record<keyof ZuowangTuning, unknown>>;
    const base = DEFAULT_ZUOWANG_TUNING;
    return {
        render: normalizeLyricRenderOverride(values.render),
        chapter: ZUOWANG_CHAPTER_MODES.find(mode => mode === values.chapter) ?? base.chapter,
        typography: ZUOWANG_TYPOGRAPHIES.find(mode => mode === values.typography) ?? base.typography,
        keywordColors: typeof values.keywordColors === 'boolean' ? values.keywordColors : base.keywordColors,
        tableLines: Math.round(numberWithin(
            values.tableLines,
            base.tableLines,
            ZUOWANG_LIMITS.tableLines.min,
            ZUOWANG_LIMITS.tableLines.max,
        )),
        tileMotion: typeof values.tileMotion === 'boolean' ? values.tileMotion : base.tileMotion,
    };
};

export default defineVisualizerTuning<ZuowangTuning>({
    mode: 'zuowang',
    defaults: DEFAULT_ZUOWANG_TUNING,
    // What mods may read and write (folium.visualizer.setTuning): the panel's own controls, without what the picture costs.
    modKeys: {
        chapter: modChoice(ZUOWANG_CHAPTER_MODES),
        typography: modChoice(ZUOWANG_TYPOGRAPHIES),
        keywordColors: MOD_SWITCH,
        tableLines: modNumber(ZUOWANG_LIMITS.tableLines.min, ZUOWANG_LIMITS.tableLines.max, ZUOWANG_LIMITS.tableLines.step),
        tileMotion: MOD_SWITCH,
    },
    settingsKey: 'zuowangTuning',
    settingsSetterKey: 'handleSetZuowangTuning',
    settingsResetterKey: 'handleResetZuowangTuning',
    storage: {
        key: 'zuowang_tuning',
        read: normalizeZuowangTuning,
        // 先合并再归一化：设置面板、导入、同步、Folium 走同一套校验。
        merge: (held, patch) => normalizeZuowangTuning({ ...held, ...patch }),
        resetNotice: 'notifications.zuowangReset',
    },
});
