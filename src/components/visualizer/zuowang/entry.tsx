import React from 'react';
import { Sparkles } from 'lucide-react';
import { QuickControlChip, QuickControlToggle, cycleValue } from '../../shared/QuickControlChip';
import { defineVisualizer, type VisualizerQuickControlsProps } from '../definition';
import ZuowangSettingsPanel, { ZUOWANG_CHAPTER_LABEL_KEYS, ZUOWANG_TYPOGRAPHY_LABEL_KEYS } from './ZuowangSettingsPanel';
import zuowangTuning from './tuning';
import { ZUOWANG_CHAPTER_MODES, ZUOWANG_TYPOGRAPHIES, type ZuowangTuning } from './types';

const VisualizerZuowang = React.lazy(() => import('./VisualizerZuowang'));

// src/components/visualizer/zuowang/entry.tsx
// Registers 坐忘 (Zuowang): lyrics on mahjong tiles over a dark table, and in vertical columns on rice paper.
// The picture is opaque, so the style draws its own ground and takes no shared background.

export default defineVisualizer({
    mode: 'zuowang',
    order: 29.6,
    labelKey: 'ui.visualizerZuowang',
    labelFallback: '坐忘',
    previewSeed: 'zuowang',
    previewStartOffset: 0,
    // 坐忘：一张牌，下面一道山脊线
    glyph: (
        <>
            <rect x="9" y="3.5" width="6" height="9" rx="1.2" />
            <path d="M3 18c2-1.8 4-1.8 6 0s4 1.8 6 0 4-1.8 6 0" opacity="0.55" />
        </>
    ),
    command: {
        title: 'Visualizer: Zuowang',
        description: 'Switch to Zuowang, lyrics on mahjong tiles and rice paper in vertical columns',
        // 不写 `zuowang`：那是「坐忘」的生成拼音，构建期派生，契约测试会判为手写拼音。
        keywords: ['mahjong', 'tile', 'rice paper', 'vertical', 'seal', '坐忘', '麻将', '宣纸', '竖排', '水墨', '印章'],
    },
    // 画面自己铺底（牌桌或宣纸），所以不要共用背景；播放页透明时底不画，留给渲染器判断。
    background: false,
    usesWordSegmentation: true,
    ownFontSizeNoticeKey: 'options.zuowangFontSizeAutoNotice',
    render: props => <VisualizerZuowang {...props} zuowangTuning={zuowangTuning.read(props.visualizerTunings)} />,
    renderSettingsPanel: props => <ZuowangSettingsPanel {...props} />,
    renderQuickControls: ({ tuning, onTuningChange, t }: VisualizerQuickControlsProps<ZuowangTuning>) => {
        const chapter = t(ZUOWANG_CHAPTER_LABEL_KEYS[tuning.chapter]);
        const typography = t(ZUOWANG_TYPOGRAPHY_LABEL_KEYS[tuning.typography]);
        return (
            <>
                <QuickControlChip
                    label={chapter}
                    title={`${t('options.zuowangChapter')}: ${chapter}`}
                    onClick={() => onTuningChange({ chapter: cycleValue(ZUOWANG_CHAPTER_MODES, tuning.chapter) })}
                />
                <QuickControlChip
                    label={typography}
                    title={`${t('options.zuowangTypography')}: ${typography}`}
                    onClick={() => onTuningChange({ typography: cycleValue(ZUOWANG_TYPOGRAPHIES, tuning.typography) })}
                />
                <QuickControlToggle
                    active={tuning.keywordColors}
                    onToggle={() => onTuningChange({ keywordColors: !tuning.keywordColors })}
                    label={t('options.zuowangKeywordColors')}
                >
                    <Sparkles size={14} strokeWidth={1.8} aria-hidden="true" />
                </QuickControlToggle>
            </>
        );
    },
});
