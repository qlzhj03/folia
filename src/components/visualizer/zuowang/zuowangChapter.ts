import type { Line } from '../../../types';
import {
    buildStructureLines,
    classifyParagraph,
    draftParagraphs,
    resolveParagraphGapThreshold,
    type ParagraphKind,
} from '../paragraphStructure';

// src/components/visualizer/zuowang/zuowangChapter.ts
// 坐忘的两章怎么换（纯函数）：暗章「牌局」横排牌块，亮章「宣纸」竖排换列。
// 默认跟随歌词的段落结构：副歌与上扬用暗章，主歌、换气、间奏与尾声用亮章。
// 段落信息缺失时不会卡住：整首退到亮章。

export type ZuowangChapter = 'table' | 'paper';

/** 用户覆盖：auto 跟随段落，table 全篇暗章，paper 全篇亮章。 */
export type ZuowangChapterMode = 'auto' | 'table' | 'paper';

export interface ZuowangChapterSwitch {
    /** 从这一行开始是新的一章。 */
    lineIndex: number;
    /** 章节入场开始的时间（比这一行早一点，好让划入在唱到之前走完）。 */
    time: number;
    chapter: ZuowangChapter;
}

export interface ZuowangChapterPlan {
    /** 每行属于哪一章（下标对齐 lines）。 */
    chapters: ZuowangChapter[];
    /** 每次换章（相邻两段同章时不算换章）。 */
    switches: ZuowangChapterSwitch[];
}

export interface ZuowangChapterFrame {
    chapter: ZuowangChapter;
    /** 章节入场进度 0..1：亮章的山脊自左向右划入；暗章是硬切，不用它。 */
    reveal: number;
    /** 屏幕上是哪一行（把 -1 之类的越界下标收回 0）。 */
    lineIndex: number;
}

/** 章节入场的时长（秒）。参考视频实测图形擦除 0.4–0.6s。 */
export const CHAPTER_ENTER_DURATION = 0.5;

/** 章节入场比这一行提前多少秒开始。 */
const CHAPTER_LEAD = 0.35;

// 只有副歌用暗章。「上扬」（lift）在中文歌词里触发率很高（实测两行短句就是 lift：词密度超过每秒 2.5 个词），
// 把它也归到暗章会让亮章几乎不出现，所以默认只认副歌标记；主歌、换气、上扬、间奏与尾声都在亮章。
const CHAPTER_OF_KIND: Record<ParagraphKind, ZuowangChapter> = {
    chorus: 'table',
    lift: 'paper',
    verse: 'paper',
    breath: 'paper',
    break: 'paper',
    outro: 'paper',
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * 一首歌的章节表。`mode` 不是 auto 时全篇同一章。
 * 段落结构来自 `paragraphStructure`（绘光、花火共用），这里只做「段落性质 → 章」的映射与合并。
 */
export const resolveZuowangChapters = (
    lines: readonly Line[],
    mode: ZuowangChapterMode,
): ZuowangChapterPlan => {
    if (lines.length === 0) return { chapters: [], switches: [] };

    if (mode !== 'auto') {
        return {
            chapters: lines.map(() => mode),
            switches: [{ lineIndex: 0, time: Math.max(0, lines[0].startTime - CHAPTER_LEAD), chapter: mode }],
        };
    }

    const structure = buildStructureLines(lines);
    const drafts = draftParagraphs(structure, resolveParagraphGapThreshold(lines));
    const chapters: ZuowangChapter[] = lines.map(() => 'paper');
    const switches: ZuowangChapterSwitch[] = [];

    drafts.forEach((draft, index) => {
        const chapter = CHAPTER_OF_KIND[classifyParagraph(draft.lines, index, drafts.length)];
        draft.lines.forEach(item => {
            chapters[item.sourceIndex] = chapter;
        });
        const first = draft.lines[0];
        const lastSwitch = switches.length > 0 ? switches[switches.length - 1] : null;
        if (!lastSwitch || lastSwitch.chapter !== chapter) {
            switches.push({
                lineIndex: first.sourceIndex,
                time: Math.max(0, first.line.startTime - CHAPTER_LEAD),
                chapter,
            });
        }
    });

    return { chapters, switches };
};

/**
 * 某一时刻屏幕上画哪一章、章节入场走到哪了。
 * `lineIndex` 可以是 -1（还没唱到任何一行）：收回第一行。
 */
export const resolveZuowangChapterFrame = (
    plan: ZuowangChapterPlan,
    lineIndex: number,
    time: number,
): ZuowangChapterFrame => {
    const lastIndex = Math.max(0, plan.chapters.length - 1);
    const index = Math.min(Math.max(lineIndex, 0), lastIndex);
    const chapter = plan.chapters[index] ?? 'paper';

    let current: ZuowangChapterSwitch | null = null;
    for (let position = plan.switches.length - 1; position >= 0; position -= 1) {
        if (plan.switches[position].lineIndex <= index) {
            current = plan.switches[position];
            break;
        }
    }
    if (!current) return { chapter, reveal: 1, lineIndex: index };

    return {
        chapter,
        reveal: clamp01((time - current.time) / CHAPTER_ENTER_DURATION),
        lineIndex: index,
    };
};
