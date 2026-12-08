import type { Line } from '../../../types';
import { buildLineGraphemeTimeline } from '../../../utils/lyrics/graphemeTiming';
import { getWordSegmentationKey, segmentLyricWords } from '../../../utils/lyrics/wordSegmentation';
import { isBlankGlyph } from './zuowangGlyphs';

// src/components/visualizer/zuowang/zuowangLine.ts
// 把一行歌词拆成排版用的字形：每个字形带字符、所属分词段和逐字时间。
// 字形序列按 fullText 的字素顺序排列，join 回去必须等于 fullText。

export interface ZuowangGlyph {
    char: string;
    /** 在 fullText 里的字素下标。 */
    index: number;
    /** 所属分词段的下标（segmentLyricWords 的结果）。 */
    segment: number;
    /** 这个字所在的段是不是实词（标点、符号、空白不是）。 */
    wordLike: boolean;
    /** 空白：不画牌，只占间隔。 */
    blank: boolean;
    startTime: number;
    endTime: number;
}

/**
 * 一行的字形。逐字时间来自 `buildLineGraphemeTimeline`（它把 parser 的词级时序映射回 fullText，
 * 空格与标点也有位置），分词段来自 `segmentLyricWords`（用户存的分词优先，其次 icu-folia，最后 Intl.Segmenter）。
 */
export const buildZuowangGlyphs = (line: Line): ZuowangGlyph[] => {
    const timeline = buildLineGraphemeTimeline(line);
    if (timeline.length === 0) return [];

    const segments = segmentLyricWords(line);
    const glyphs: ZuowangGlyph[] = [];
    let offset = 0;
    let segmentIndex = 0;

    timeline.forEach((timing, index) => {
        // 段按 code unit 定位；跳过已经走完的段。
        while (
            segmentIndex < segments.length - 1
            && offset >= segments[segmentIndex].index + segments[segmentIndex].segment.length
        ) {
            segmentIndex += 1;
        }
        // fullText 非空（timeline 非空）时 segmentLyricWords 一定给出至少一段。
        const segment = segments[segmentIndex];

        glyphs.push({
            char: timing.char,
            index,
            segment: segmentIndex,
            wordLike: segment.isWordLike,
            blank: isBlankGlyph(timing.char),
            startTime: timing.startTime,
            endTime: timing.endTime,
        });
        offset += timing.char.length;
    });

    return glyphs;
};

/** 布局缓存键：一行的内容、时序与分词写法。字体、字号、区域与 tuning 由调用方另加。 */
export const getZuowangLineKey = (line: Line): string => (
    `${line.startTime}:${line.endTime}:${line.fullText}:${getWordSegmentationKey(line)}`
);
