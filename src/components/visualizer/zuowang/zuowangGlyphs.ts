// src/components/visualizer/zuowang/zuowangGlyphs.ts
// 字形分类与测量：竖排时哪些字直立、哪些侧转，空白怎么算，以及按字体量字宽（带缓存）。
// 测量函数可注入，单测在没有 canvas 的环境里直接给字宽。
//
// 竖排的直立/侧转范围表与花火（hanabi/text/glyphs.ts）一致：两者都是「中日韩字与全角符号直立、
// 拉丁字母与数字侧转 90°」。这份表是候选的共用件，等维护者同意再抽到共用处。

/** 量一个字的宽度（字号的倍数）。 */
export type ZuowangGlyphMeasure = (char: string) => number;

/**
 * 竖排时直立：谚文字母、汉字部首补充、全角标点与符号、假名、注音、兼容字母、带圈与扩展汉字、
 * 谚文音节、兼容汉字、小写变体、全角与半角形式，以及 CJK 扩展 B 及以上。
 */
const UPRIGHT = /[ᄀ-ᇿ⺀-⿿\u3000-〿぀-ヿ㄀-ㇿ㈀-鿿가-힯豈-﫿︰-﹏＀-￯]|[\u{20000}-\u{3134f}]/u;

/** 竖排时直立（中日韩字、全角符号）；否则侧转 90°（拉丁字母、数字）。 */
export const isUprightGlyph = (char: string) => UPRIGHT.test(char);

/** 竖排时即便属于中日文区也要侧转的符号：长音、破折号、省略号、波浪线。 */
const ROTATE_IN_VERTICAL = new Set(Array.from('ー—―─～〜…‥－-_=~'));

/** 竖排时这个字要不要侧转 90°。 */
export const rotatesInVertical = (char: string) => !isUprightGlyph(char) || ROTATE_IN_VERTICAL.has(char);

/** 空白：不画牌，只占一点间隔。 */
export const isBlankGlyph = (char: string) => char.trim().length === 0;

export const glyphFont = (weight: number, px: number, family: string) => `${weight} ${px}px ${family}`;

/** 没有 canvas 时的估算：全角 1、空格 0.3、窄字母 0.34、宽字母 0.85、其余 0.6。 */
export const estimateAdvance: ZuowangGlyphMeasure = char => {
    if (isBlankGlyph(char)) return 0.3;
    if (isUprightGlyph(char)) return 1;
    if (/[ilI.,:;'!|]/.test(char)) return 0.34;
    if (/[mwMW@]/.test(char)) return 0.85;
    return 0.6;
};

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const createContext = (): Context2D | null => {
    try {
        if (typeof OffscreenCanvas !== 'undefined') {
            const context = new OffscreenCanvas(8, 8).getContext('2d');
            if (context) return context;
        }
        if (typeof document !== 'undefined') return document.createElement('canvas').getContext('2d');
    } catch {
        // 没有 canvas 的环境走估算。
    }
    return null;
};

/** 单个字宽的缓存上限：歌词里出现的不同字远少于此，超出时淘汰最早插入的。 */
const MEASURE_CACHE_LIMIT = 4096;

/**
 * 按字体量字宽（字号的倍数），带缓存；环境里没有 canvas 时退回估算。
 * `weight` 必须是 `resolveThemeFontWeight` 的结果：测量与渲染的字重要一致。
 */
export const createGlyphMeasure = (font: string, weight: number): ZuowangGlyphMeasure => {
    const context = createContext();
    const cache = new Map<string, number>();
    if (context) context.font = glyphFont(weight, 100, font);

    return char => {
        const cached = cache.get(char);
        if (cached !== undefined) return cached;

        let width = context ? context.measureText(char).width / 100 : estimateAdvance(char);
        if (!Number.isFinite(width) || width <= 0) width = estimateAdvance(char);
        if (cache.size >= MEASURE_CACHE_LIMIT) {
            const oldest = cache.keys().next();
            if (!oldest.done) cache.delete(oldest.value);
        }
        cache.set(char, width);
        return width;
    };
};
