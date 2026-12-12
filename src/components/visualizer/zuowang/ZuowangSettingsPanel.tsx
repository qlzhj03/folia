import React from 'react';
import { Group, Row, Segmented, type SettingsGroupDef } from '../../modal/settings/kit';
import type { VisualizerSettingsPanelProps } from '../definition';
import { SliderRow, ToggleRow } from '../panelRows';
import {
    ZUOWANG_CHAPTER_MODES,
    ZUOWANG_LIMITS,
    ZUOWANG_TYPOGRAPHIES,
    type ZuowangChapterMode,
    type ZuowangTuning,
    type ZuowangTypography,
} from './types';

// src/components/visualizer/zuowang/ZuowangSettingsPanel.tsx
// 坐忘的参数面板：版式（两章怎么换、字体、关键字着色）、牌桌（同时留几行牌、入场动效）、渲染（分辨率）。
// 每组是设置套件的一个 Group；滑块遵循歌词样式窗口的草稿 / 松手提交语义。
// 渲染行按需加载：它读设置 store，而 store 会加载注册表；静态导入会把新样式接进既有的环。
const LyricRenderQualityRows = React.lazy(() => import('../renderQuality/LyricRenderQualityRows'));

export const ZUOWANG_CHAPTER_LABEL_KEYS: Record<ZuowangChapterMode, string> = {
    auto: 'options.zuowangChapterAuto',
    table: 'options.zuowangChapterTable',
    paper: 'options.zuowangChapterPaper',
};

export const ZUOWANG_TYPOGRAPHY_LABEL_KEYS: Record<ZuowangTypography, string> = {
    theme: 'options.zuowangTypographyTheme',
    serif: 'options.zuowangTypographySerif',
};

const LAYOUT_GROUP: SettingsGroupDef = { id: 'vis-zuowang-layout', titleKey: 'options.zuowangLayoutSection' };
const TABLE_GROUP: SettingsGroupDef = { id: 'vis-zuowang-table', titleKey: 'options.zuowangTableSection' };
const RENDER_GROUP: SettingsGroupDef = { id: 'vis-zuowang-render', titleKey: 'options.lyricRenderSection' };

const ZuowangSettingsPanel: React.FC<VisualizerSettingsPanelProps<ZuowangTuning>> = ({
    t,
    tuning,
    onTuningChange,
    onSliderPointerDown,
    onSliderCommit,
}) => (
    <>
        <Group def={LAYOUT_GROUP}>
            <Row label={t('options.zuowangChapter')} note={t('options.zuowangChapterHint')}>
                <Segmented<ZuowangChapterMode>
                    value={tuning.chapter}
                    options={ZUOWANG_CHAPTER_MODES.map(mode => ({ value: mode, label: t(ZUOWANG_CHAPTER_LABEL_KEYS[mode]) }))}
                    onChange={chapter => onTuningChange({ chapter })}
                />
            </Row>
            <Row label={t('options.zuowangTypography')} note={t('options.zuowangTypographyHint')}>
                <Segmented<ZuowangTypography>
                    value={tuning.typography}
                    options={ZUOWANG_TYPOGRAPHIES.map(mode => ({ value: mode, label: t(ZUOWANG_TYPOGRAPHY_LABEL_KEYS[mode]) }))}
                    onChange={typography => onTuningChange({ typography })}
                />
            </Row>
            <ToggleRow
                label={t('options.zuowangKeywordColors')}
                note={t('options.zuowangKeywordColorsHint')}
                checked={tuning.keywordColors}
                onChange={keywordColors => onTuningChange({ keywordColors })}
            />
        </Group>

        <Group def={TABLE_GROUP}>
            <SliderRow
                label={t('options.zuowangTableLines')}
                note={t('options.zuowangTableLinesHint')}
                value={tuning.tableLines}
                min={ZUOWANG_LIMITS.tableLines.min}
                max={ZUOWANG_LIMITS.tableLines.max}
                step={ZUOWANG_LIMITS.tableLines.step}
                format={value => String(value)}
                onChange={tableLines => onTuningChange({ tableLines })}
                onDragStart={onSliderPointerDown}
                onDragEnd={onSliderCommit}
            />
            <ToggleRow
                label={t('options.zuowangTileMotion')}
                note={t('options.zuowangTileMotionHint')}
                checked={tuning.tileMotion}
                onChange={tileMotion => onTuningChange({ tileMotion })}
            />
        </Group>

        <Group def={RENDER_GROUP}>
            <React.Suspense fallback={null}>
                <LyricRenderQualityRows
                    value={tuning.render}
                    onChange={patch => onTuningChange({ render: { ...tuning.render, ...patch } })}
                    antialias={false}
                />
            </React.Suspense>
        </Group>
    </>
);

export default ZuowangSettingsPanel;
