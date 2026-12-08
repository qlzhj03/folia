import { describe, expect, it } from 'vitest';
import type { Line, Word } from '@/types';
import {
    CHAPTER_ENTER_DURATION,
    resolveZuowangChapterFrame,
    resolveZuowangChapters,
} from '@/components/visualizer/zuowang/zuowangChapter';

// test/unit/visualizer/zuowang/zuowangChapter.test.ts
// 坐忘的两章怎么换：副歌与上扬用暗章「牌局」，主歌、换气、间奏与尾声用亮章「宣纸」；
// 相邻两段同章不算换章；章节入场在唱到这一行之前走完；段落信息缺失时不卡住。

/** 逐词计时的一行：words 为 [文字, 秒数] 列表。 */
const timedLine = (start: number, words: Array<[string, number]>, extra: Partial<Line> = {}): Line => {
    let cursor = start;
    const timed: Word[] = words.map(([text, duration]) => {
        const word = { text, startTime: cursor, endTime: cursor + duration };
        cursor += duration;
        return word;
    });
    return {
        fullText: words.map(([text]) => text).join(''),
        startTime: start,
        endTime: cursor,
        words: timed,
        ...extra,
    } as Line;
};

/** 一段歌词：开始时间 + 几行，行与行之间没有空隙。 */
const passage = (start: number, texts: string[], extra: Partial<Line> = {}): Line[] => {
    let cursor = start;
    return texts.map(text => {
        const line = timedLine(cursor, [[text, 2.4]], extra);
        cursor += 2.4;
        return line;
    });
};

const VERSE = ['编织那没有诗意', '却能将你带到现实', '阴沟里翻船', '鞋子头落进'];
const CHORUS = ['坐忘道', '阴沟里翻船'];
const CHORUS_MARK = { isChorus: true, chorusOrigin: 'source' } as const;

describe('resolveZuowangChapters', () => {
    it('has no chapters for an empty song', () => {
        expect(resolveZuowangChapters([], 'auto')).toEqual({ chapters: [], switches: [] });
    });

    it('uses one chapter for the whole song when the user overrides', () => {
        const lines = passage(0, VERSE);

        (['table', 'paper'] as const).forEach(mode => {
            const plan = resolveZuowangChapters(lines, mode);
            expect(plan.chapters).toEqual(lines.map(() => mode));
            expect(plan.switches).toHaveLength(1);
            expect(plan.switches[0].chapter).toBe(mode);
            expect(plan.switches[0].lineIndex).toBe(0);
        });
    });

    it('puts the chorus on the table and the verse on paper', () => {
        const verse = passage(0, VERSE);
        const chorus = passage(20, CHORUS, CHORUS_MARK);
        const lines = [...verse, ...chorus];
        const plan = resolveZuowangChapters(lines, 'auto');

        expect(plan.chapters).toEqual(['paper', 'paper', 'paper', 'paper', 'table', 'table']);
        expect(plan.switches.map(item => item.chapter)).toEqual(['paper', 'table']);
        expect(plan.switches[1].lineIndex).toBe(4);
    });

    it('keeps a lift on paper, so a dense verse does not flip the chapter', () => {
        // 「上扬」（短行 + 词密）在中文歌词里很常见：两行短句就是 lift。它不该把整首主歌拖进暗章。
        const dense = passage(0, ['编织那没有诗意', '却能将你带到现实']);
        const lines = [...dense, ...passage(20, CHORUS, CHORUS_MARK)];
        const plan = resolveZuowangChapters(lines, 'auto');

        expect(plan.chapters.slice(0, 2)).toEqual(['paper', 'paper']);
    });

    it('does not count two neighbouring paragraphs of the same chapter as a switch', () => {
        // 两段主歌之间有空隙：都是亮章，不算换章。
        const lines = [...passage(0, VERSE), ...passage(20, VERSE)];
        const plan = resolveZuowangChapters(lines, 'auto');

        expect(plan.chapters.every(chapter => chapter === 'paper')).toBe(true);
        expect(plan.switches).toHaveLength(1);
    });

    it('covers every line exactly once', () => {
        const lines = [
            ...passage(0, VERSE),
            ...passage(20, CHORUS, CHORUS_MARK),
            ...passage(40, VERSE),
        ];
        const plan = resolveZuowangChapters(lines, 'auto');

        expect(plan.chapters).toHaveLength(lines.length);
        plan.switches.forEach(item => {
            expect(item.lineIndex).toBeGreaterThanOrEqual(0);
            expect(item.lineIndex).toBeLessThan(lines.length);
        });
        // 换章点单调递增。
        expect(plan.switches.every((item, index) => index === 0 || item.lineIndex > plan.switches[index - 1].lineIndex)).toBe(true);
    });

    it('stays on paper for a song whose lyrics carry no chorus mark', () => {
        const lines = [...passage(0, VERSE), ...passage(20, CHORUS)];
        const plan = resolveZuowangChapters(lines, 'auto');

        expect(plan.chapters.every(chapter => chapter === 'paper')).toBe(true);
        expect(plan.switches).toHaveLength(1);
    });

    it('starts the entrance before the first line of the chapter', () => {
        const lines = [...passage(0, VERSE), ...passage(20, CHORUS, CHORUS_MARK)];
        const plan = resolveZuowangChapters(lines, 'auto');
        const second = plan.switches[1];

        expect(second.time).toBeLessThan(lines[4].startTime);
        expect(second.time).toBeGreaterThanOrEqual(0);
    });
});

describe('resolveZuowangChapterFrame', () => {
    const plan = resolveZuowangChapters(
        [...passage(0, VERSE), ...passage(20, CHORUS, CHORUS_MARK)],
        'auto',
    );

    it('walks the reveal from 0 to 1 across the entrance', () => {
        const start = plan.switches[1].time;

        expect(resolveZuowangChapterFrame(plan, 4, start).reveal).toBeCloseTo(0, 5);
        expect(resolveZuowangChapterFrame(plan, 4, start + CHAPTER_ENTER_DURATION / 2).reveal).toBeCloseTo(0.5, 5);
        expect(resolveZuowangChapterFrame(plan, 4, start + CHAPTER_ENTER_DURATION).reveal).toBeCloseTo(1, 5);
        expect(resolveZuowangChapterFrame(plan, 4, start + CHAPTER_ENTER_DURATION * 4).reveal).toBe(1);
    });

    it('never leaves the 0..1 range', () => {
        const start = plan.switches[1].time;
        [-100, start - 5, start, start + 0.2, start + 100].forEach(time => {
            const { reveal } = resolveZuowangChapterFrame(plan, 4, time);
            expect(reveal).toBeGreaterThanOrEqual(0);
            expect(reveal).toBeLessThanOrEqual(1);
        });
    });

    it('pulls a line index that is out of range back into the song', () => {
        expect(resolveZuowangChapterFrame(plan, -1, 0).lineIndex).toBe(0);
        expect(resolveZuowangChapterFrame(plan, 99, 0).lineIndex).toBe(plan.chapters.length - 1);
    });

    it('is fully revealed for an empty song instead of throwing', () => {
        const frame = resolveZuowangChapterFrame({ chapters: [], switches: [] }, -1, 3);
        expect(frame.reveal).toBe(1);
        expect(frame.chapter).toBe('paper');
    });
});
