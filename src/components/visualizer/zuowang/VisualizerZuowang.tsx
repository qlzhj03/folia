import React from 'react';
import type { VisualizerSharedProps } from '../definition';
import VisualizerShell from '../VisualizerShell';

// src/components/visualizer/zuowang/VisualizerZuowang.tsx
// 坐忘的 React 外壳（骨架）：只挂共享 shell，把当前这一句按主题字体直接写出来。
// 牌块、宣纸与竖排排版在后面的阶段接进来；这一层同时是运行时建不起来时的文字退路。

const VisualizerZuowang: React.FC<VisualizerSharedProps> = (props) => {
    const { currentLineIndex, lines, theme, audioPower, audioBands, showText = true } = props;
    const activeLine = currentLineIndex >= 0 ? lines[currentLineIndex] : undefined;

    return (
        <VisualizerShell
            theme={theme}
            audioPower={audioPower}
            audioBands={audioBands}
            sharedProps={props}
            renderBackground={false}
        >
            {showText && activeLine?.fullText && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-10 text-center">
                    <span style={{ color: theme.primaryColor }}>{activeLine.fullText}</span>
                </div>
            )}
        </VisualizerShell>
    );
};

export default VisualizerZuowang;
