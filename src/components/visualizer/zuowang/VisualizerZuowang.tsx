import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveThemeFontStack, resolveThemeFontWeight } from '../../../utils/fontStacks';
import { getLineRenderEndTime } from '../../../utils/lyrics/renderHints';
import type { Line } from '../../../types';
import type { VisualizerSharedProps } from '../definition';
import { useVisualizerPixiHost } from '../pixi/pixiRuntimeHost';
import { useLyricRenderQuality } from '../renderQuality/useLyricRenderQuality';
import { useVisualizerRuntime } from '../runtime';
import { useVisualizerSongCommit } from '../songHandover';
import { resolveSubtitleFontSizes } from '../subtitleFontSizes';
import VisualizerShell from '../VisualizerShell';
import VisualizerSubtitleOverlay from '../VisualizerSubtitleOverlay';
import { createZuowangRuntime, type ZuowangRuntime, type ZuowangSong } from './zuowangRuntime';
import type { ZuowangTuning } from './types';

// src/components/visualizer/zuowang/VisualizerZuowang.tsx
// 坐忘的 React 外壳：共享 shell + 画布运行时 + 底部字幕。运行时建一次，换歌、主题、tuning、
// 暂停和静态模式都就地推过去；精确时间留在 MotionValue 里，不进 React state。
// 画布建不起来时退回直接写当前这一句（这也覆盖歌词还没到的首屏）。

const EMPTY_LINES: Line[] = [];

interface VisualizerZuowangProps extends VisualizerSharedProps {
    zuowangTuning: ZuowangTuning;
}

const VisualizerZuowang: React.FC<VisualizerZuowangProps> = (props) => {
    const {
        zuowangTuning,
        currentTime,
        currentLineIndex,
        lines,
        theme,
        subtitleTheme,
        audioPower,
        audioBands,
        showText = true,
        lyricsFontScale = 1,
        subtitleFontScale = 1,
        subtitleOverlayOpacity,
        subtitleOverlayBackground,
        subtitleUpcomingLyricsBlur,
        isPlayerChromeHidden = false,
        hideTranslationSubtitle = false,
        subtitleOverlayLayout,
        paused = false,
        staticMode = false,
        isPreviewMode = false,
        seed = 'zuowang',
    } = props;
    const { t } = useTranslation();
    // 播放页透明时不铺底，只留字；预览小图照常铺纸。
    const seeThrough = !isPreviewMode && (props.background?.transparent ?? false);
    const renderQuality = useLyricRenderQuality(zuowangTuning.render);
    const renderScale = isPreviewMode ? 1 : renderQuality.scale;
    const hostRef = useRef<HTMLDivElement>(null);
    const [runtimeFailed, setRuntimeFailed] = useState(false);

    // 运行时创建期间这些输入可能已经变了；create 完成后按最新值补一次。
    const latestRef = useRef({ theme, paused, showText, staticMode, seeThrough, zuowangTuning, renderScale, currentLineIndex });
    latestRef.current = { theme, paused, showText, staticMode, seeThrough, zuowangTuning, renderScale, currentLineIndex };

    // 歌词没到之前不重排：宿主先把上一首歌留在台上。
    const committed = useVisualizerSongCommit({ seed, lines, currentTime, readyGraceMs: 3000 });
    const committedLines = committed.isInstrumental ? EMPTY_LINES : committed.lines;
    const song = useMemo<ZuowangSong>(() => ({
        seed: committed.seed ?? 'zuowang',
        lines: committedLines,
    }), [committed.seed, committedLines]);

    const { activeLine, recentCompletedLine, nextLines } = useVisualizerRuntime({
        currentTime,
        currentLineIndex,
        lines,
        getLineEndTime: getLineRenderEndTime,
    });

    const runtimeRef = useVisualizerPixiHost<ZuowangRuntime, ZuowangSong>({
        hostRef,
        label: 'Zuowang',
        // 只有真正要重建画布的输入才在这里；歌、主题、暂停都就地推给运行时。
        rebuildKey: [currentTime],
        song,
        create: (host, initialSong) => {
            const current = latestRef.current;
            return Promise.resolve().then(() => createZuowangRuntime({
                host,
                song: initialSong,
                theme: current.theme,
                tuning: current.zuowangTuning,
                currentTime,
                lineIndex: current.currentLineIndex,
                paused: current.paused,
                staticMode: current.staticMode,
                showText: current.showText,
                seeThrough: current.seeThrough,
                renderScale: current.renderScale,
            }));
        },
        swap: (runtime, nextSong) => runtime.swapSong(nextSong),
        destroy: runtime => runtime.destroy(),
        onFailedChange: setRuntimeFailed,
    });

    useEffect(() => { runtimeRef.current?.setTheme(theme); }, [theme, runtimeRef]);
    useEffect(() => { runtimeRef.current?.setTuning(zuowangTuning); }, [zuowangTuning, runtimeRef]);
    useEffect(() => { runtimeRef.current?.setLineIndex(currentLineIndex); }, [currentLineIndex, runtimeRef]);
    useEffect(() => { runtimeRef.current?.setPlayback(paused, staticMode); }, [paused, staticMode, runtimeRef]);
    useEffect(() => { runtimeRef.current?.setShowText(showText); }, [showText, runtimeRef]);
    useEffect(() => { runtimeRef.current?.setSeeThrough(seeThrough); }, [seeThrough, runtimeRef]);
    useEffect(() => { runtimeRef.current?.setRenderScale(renderScale); }, [renderScale, runtimeRef]);

    // 暂停时循环停着，拖动进度要手动补一帧。
    useEffect(() => currentTime.on('change', () => {
        if (paused) runtimeRef.current?.requestFrame();
    }), [currentTime, paused, runtimeRef]);

    const subtitleFontSizes = resolveSubtitleFontSizes(lyricsFontScale);
    const fallbackText = currentLineIndex >= 0 && currentLineIndex < lines.length ? lines[currentLineIndex].fullText : '';

    return (
        <VisualizerShell
            theme={theme}
            audioPower={audioPower}
            audioBands={audioBands}
            sharedProps={props}
            renderBackground={false}
        >
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
                <div ref={hostRef} className="absolute inset-0" aria-hidden="true" />
                {runtimeFailed && showText && (
                    <div
                        className="absolute inset-0 flex items-center justify-center px-10 text-center"
                        style={{
                            color: theme.primaryColor,
                            fontFamily: resolveThemeFontStack(theme),
                            fontWeight: resolveThemeFontWeight(theme, 700),
                            fontSize: `clamp(2rem, ${5.4 * lyricsFontScale}vw, 5.6rem)`,
                        }}
                    >
                        {fallbackText || t('ui.waitingForMusic')}
                    </div>
                )}
            </div>

            <VisualizerSubtitleOverlay
                showText={showText}
                activeLine={activeLine}
                recentCompletedLine={recentCompletedLine}
                nextLines={nextLines}
                theme={theme}
                subtitleTheme={subtitleTheme}
                translationFontSize={subtitleFontSizes.translationFontSize}
                upcomingFontSize={subtitleFontSizes.upcomingFontSize}
                subtitleFontScale={subtitleFontScale}
                subtitleOverlayOpacity={subtitleOverlayOpacity}
                subtitleOverlayBackground={subtitleOverlayBackground}
                subtitleUpcomingLyricsBlur={subtitleUpcomingLyricsBlur}
                isPlayerChromeHidden={isPlayerChromeHidden}
                hideTranslationSubtitle={hideTranslationSubtitle}
                subtitleOverlayLayout={subtitleOverlayLayout}
            />
        </VisualizerShell>
    );
};

export default VisualizerZuowang;
