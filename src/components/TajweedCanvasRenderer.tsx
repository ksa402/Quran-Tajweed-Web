import React, { useEffect, useRef } from "react";
import { quranRepo } from "../data/quranRepository";
import type { SurahInfo, VerseData } from "../data/quranRepository";
import { getNormalTextColor, getTajweedColor } from "../data/themes";

export interface CenteredLineToken {
  verse: VerseData;
  text: string;
  isAyahEnd: boolean;
  offsetFromLineRight: number;
  widthPx: number;
  /** How far the drawing sticks out to the right of where its text starts (part of widthPx). */
  inkRightPx: number;
  wordIndex: number; // 1-based word index in verse, 0 for ayah end marker
  wordKey: string;
}

export interface CenteredSurahLine {
  lineIndex: number;
  firstVerseNumber: number;
  lineHeightPx: number;
  contentWidth: number;
  tokens: CenteredLineToken[];
  /** Below 1 only when a single word is wider than the screen at the chosen font size. */
  scale: number;
}

let measureCanvas: HTMLCanvasElement | null = null;
let measureCtx: CanvasRenderingContext2D | null = null;

// Cache normalized glyph advance widths (width at 100px / 100) keyed by "page:text"
// so font-size changes never re-run expensive canvas measureText calls!
const BASE_MEASURE_PX = 100;
/** A word's box at font size 1: its drawing, which is often wider than the advance width in the font. */
interface UnitBox { width: number; inkRight: number }
const tokenUnitBoxCache = new Map<string, UnitBox>();
/** Overhangs up to this size (tails of و ر م under the next word) are ordinary: they only widen the line's margin. */
const SMALL_OVERHANG_EM = 0.12;
/** Waqf signs reach above, and low letters below, a line's height: the canvas is taller than the line by this much (in em). */
const INK_ABOVE_EM = 0.32;
const INK_BELOW_EM = 0.4;

function getMeasureCtx(): CanvasRenderingContext2D {
  if (!measureCtx) {
    measureCanvas = document.createElement("canvas");
    measureCtx = measureCanvas.getContext("2d")!;
  }
  return measureCtx;
}

function getTokenBox(
  ctx: CanvasRenderingContext2D,
  page: number,
  text: string,
  currentFontPageRef: { page: number }
): UnitBox {
  const key = `${page}:${text}`;
  let box = tokenUnitBoxCache.get(key);
  if (box === undefined) {
    if (currentFontPageRef.page !== page) {
      currentFontPageRef.page = page;
      const family = quranRepo.getFontFamilyForId(page);
      ctx.font = `${BASE_MEASURE_PX}px "${family}"`;
    }
    // Glyphs run right to left from the text's right edge (x = 0).
    let pen = 0;
    let inkLeft = 0;
    let inkRight = 0;
    for (let i = 0; i < text.length; i++) {
      const m = ctx.measureText(text[i]);
      pen -= m.width;
      inkLeft = Math.min(inkLeft, pen - m.actualBoundingBoxLeft);
      inkRight = Math.max(inkRight, pen + m.actualBoundingBoxRight);
    }
    const small = SMALL_OVERHANG_EM * BASE_MEASURE_PX;
    const left = pen - inkLeft > small ? inkLeft : pen;
    const right = inkRight > small ? inkRight : 0;
    box = { width: (right - left) / BASE_MEASURE_PX, inkRight: right / BASE_MEASURE_PX };
    tokenUnitBoxCache.set(key, box);
  }
  return box;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function drawColoredGlyphString(
  ctx: CanvasRenderingContext2D,
  text: string,
  rightX: number,
  baselineY: number,
  fontId: number,
  textSizePx: number,
  isDarkTheme = true,
  isTajweedEnabled = true
): void {
  const family = quranRepo.getFontFamilyForId(fontId);
  ctx.font = `${textSizePx}px "${family}"`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  const normalTextColor = getNormalTextColor(isDarkTheme);
  let penX = rightX;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const cp = ch.charCodeAt(0);
    const charAdvance = ctx.measureText(ch).width;
    penX -= charAdvance;

    if (isTajweedEnabled) {
      const layers = quranRepo.getColrLayers(fontId, cp);
      if (layers && layers.length > 0) {
        for (let l = 0; l < layers.length; l++) {
          const packed = layers[l];
          const layerCp = (packed >>> 8) & 0xffff;
          const colorId = packed & 0xff;
          ctx.fillStyle = getTajweedColor(colorId, isDarkTheme);
          ctx.fillText(String.fromCharCode(layerCp), penX, baselineY);
        }
      } else {
        ctx.fillStyle = normalTextColor;
        ctx.fillText(ch, penX, baselineY);
      }
    } else {
      ctx.fillStyle = normalTextColor;
      ctx.fillText(ch, penX, baselineY);
    }
  }
}

export function buildCenteredSurahLines(
  verses: VerseData[],
  fontSizePx: number,
  availableWidthPx: number
): CenteredSurahLine[] {
  if (verses.length === 0) return [];

  const textSizePx = fontSizePx;
  const horizontalMargin = 2 + textSizePx * SMALL_OVERHANG_EM;
  const maxLineWidth = Math.max(120, availableWidthPx - horizontalMargin * 2);
  const wordGap = Math.max(5, textSizePx * 0.16);
  const lineHeightPx = textSizePx * 1.94;

  const ctx = getMeasureCtx();

  interface RawToken {
    verse: VerseData;
    text: string;
    isAyahEnd: boolean;
    widthPx: number;
    inkRightPx: number;
    wordIndex: number;
  }

  const rawTokens: RawToken[] = [];
  const fontPageRef = { page: -1 };

  for (const v of verses) {
    for (let wIdx = 0; wIdx < v.words.length; wIdx++) {
      const w = v.words[wIdx];
      const box = getTokenBox(ctx, v.page, w, fontPageRef);
      rawTokens.push({ verse: v, text: w, isAyahEnd: false, widthPx: box.width * textSizePx, inkRightPx: box.inkRight * textSizePx, wordIndex: wIdx + 1 });
    }
    if (v.endGlyph.length > 0) {
      const box = getTokenBox(ctx, v.page, v.endGlyph, fontPageRef);
      rawTokens.push({ verse: v, text: v.endGlyph, isAyahEnd: true, widthPx: box.width * textSizePx, inkRightPx: box.inkRight * textSizePx, wordIndex: 0 });
    }
  }

  if (rawTokens.length === 0) return [];

  const resultLines: CenteredSurahLine[] = [];
  let lineStart = 0;
  let currentSpan = 0;

  const emitCenteredLine = (firstIdx: number, lastIdx: number) => {
    if (firstIdx > lastIdx || firstIdx < 0 || lastIdx >= rawTokens.length) return;
    let totalWordsWidth = 0;
    for (let i = firstIdx; i <= lastIdx; i++) {
      totalWordsWidth += rawTokens[i].widthPx;
    }
    const count = lastIdx - firstIdx + 1;

    let effectiveWordGap = 0;
    if (count > 1) {
      const idealTotal = totalWordsWidth + wordGap * (count - 1);
      if (idealTotal > maxLineWidth) {
        effectiveWordGap = Math.max(
          wordGap * 0.45,
          Math.min(wordGap, (maxLineWidth - totalWordsWidth) / (count - 1))
        );
      } else {
        effectiveWordGap = wordGap;
      }
    }

    // Whatever the font size and the screen, nothing is drawn past the edge: what still does not fit is scaled down.
    const naturalWidth = totalWordsWidth + effectiveWordGap * Math.max(0, count - 1);
    const scale = Math.min(1, maxLineWidth / naturalWidth);
    const lineContentWidth = naturalWidth * scale;

    const placedTokens: CenteredLineToken[] = [];
    let currentOffset = 0;
    for (let i = firstIdx; i <= lastIdx; i++) {
      const rt = rawTokens[i];
      placedTokens.push({
        verse: rt.verse,
        text: rt.text,
        isAyahEnd: rt.isAyahEnd,
        offsetFromLineRight: currentOffset * scale,
        widthPx: rt.widthPx * scale,
        inkRightPx: rt.inkRightPx * scale,
        wordIndex: rt.wordIndex,
        wordKey: `${rt.verse.surahId}:${rt.verse.verseNumber}:${rt.wordIndex}`,
      });
      currentOffset += rt.widthPx + effectiveWordGap;
    }

    resultLines.push({
      lineIndex: resultLines.length,
      firstVerseNumber: rawTokens[firstIdx].verse.verseNumber,
      lineHeightPx,
      contentWidth: lineContentWidth,
      tokens: placedTokens,
      scale,
    });
  };

  let i = 0;
  while (i < rawTokens.length) {
    const rt = rawTokens[i];
    const w = rt.widthPx;
    const needed = i === lineStart ? w : currentSpan + wordGap + w;

    if (i > lineStart && needed > maxLineWidth) {
      const countWithThis = i - lineStart + 1;
      let sumW = 0;
      for (let k = lineStart; k <= i; k++) sumW += rawTokens[k].widthPx;
      const minNeeded = sumW + wordGap * 0.5 * (countWithThis - 1);

      if (rt.isAyahEnd && minNeeded <= maxLineWidth) {
        currentSpan = minNeeded;
        i++;
        continue;
      }

      const breakBefore = rt.isAyahEnd && i > lineStart + 1 ? i - 1 : i;
      emitCenteredLine(lineStart, breakBefore - 1);
      lineStart = breakBefore;
      currentSpan = rawTokens[breakBefore].widthPx;
      i = breakBefore + 1;
    } else {
      currentSpan = needed;
      i++;
    }
  }
  if (lineStart < rawTokens.length) {
    emitCenteredLine(lineStart, rawTokens.length - 1);
  }

  return resultLines;
}

interface TajweedCenteredLineRowProps {
  line: CenteredSurahLine;
  widthPx: number;
  fontSizePx: number;
  selectedVerseKey: string | null;
  bookmarkedVerseNums: Set<number>;
  isDarkTheme: boolean;
  isTajweedEnabled: boolean;
  activeVoiceWordKey: string | null;
  mistakeWordKeys: Record<string, string>;
  voiceHighlightOpacity: number;
  onSingleTapEmptyOrWord: () => void;
  onAyahNumberTap: (verse: VerseData) => void;
  onLongPressVerse: (verse: VerseData) => void;
}

export const TajweedCenteredLineRow: React.FC<TajweedCenteredLineRowProps> = React.memo(
  ({
    line,
    widthPx,
    fontSizePx,
    selectedVerseKey,
    bookmarkedVerseNums,
    isDarkTheme,
    isTajweedEnabled,
    activeVoiceWordKey,
    mistakeWordKeys,
    voiceHighlightOpacity,
    onSingleTapEmptyOrWord,
    onAyahNumberTap,
    onLongPressVerse,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const longPressTimerRef = useRef<number | null>(null);
    const longPressedRef = useRef(false);
    const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

    const rowHeight = Math.ceil(line.lineHeightPx);
    const inkAbove = Math.ceil(fontSizePx * INK_ABOVE_EM);
    const canvasHeight = inkAbove + rowHeight + Math.ceil(fontSizePx * INK_BELOW_EM);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas || widthPx <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(widthPx * dpr);
      canvas.height = Math.round(canvasHeight * dpr);

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, inkAbove * dpr);

      const rowW = widthPx;
      const lineRightX = Math.max(
        line.contentWidth + 2,
        Math.min(Math.max(line.contentWidth + 2, rowW - 2), (rowW + line.contentWidth) * 0.5)
      );
      const baselineY = line.lineHeightPx * 0.67;

      // Selected verse highlight
      if (selectedVerseKey) {
        let i = 0;
        while (i < line.tokens.length) {
          const tok = line.tokens[i];
          if (tok.verse.verseKey === selectedVerseKey) {
            const spanRight = lineRightX - tok.offsetFromLineRight + 6;
            let j = i;
            while (j + 1 < line.tokens.length && line.tokens[j + 1].verse.verseKey === selectedVerseKey) {
              j++;
            }
            const lastTok = line.tokens[j];
            const spanLeft = lineRightX - lastTok.offsetFromLineRight - lastTok.widthPx - 6;

            drawRoundedRect(ctx, spanLeft, 3, spanRight - spanLeft, rowHeight - 6, 12);
            ctx.fillStyle = "rgba(16, 185, 129, 0.19)";
            ctx.fill();
            ctx.strokeStyle = "rgba(16, 185, 129, 0.75)";
            ctx.lineWidth = 1.8;
            ctx.stroke();

            i = j + 1;
          } else {
            i++;
          }
        }
      }

      // Draw each token
      for (const t of line.tokens) {
        const tRight = lineRightX - t.offsetFromLineRight;
        const tLeft = tRight - t.widthPx;

        // Voice highlights (green reading / yellow skipped / red mistake)
        if (!t.isAyahEnd && t.wordIndex > 0) {
          const mistakeClass = mistakeWordKeys[t.wordKey];
          const opacity = Math.max(0.15, Math.min(1.0, voiceHighlightOpacity));
          const fillAlpha = Math.max(0.1, Math.min(0.92, 0.82 * opacity));
          const strokeAlpha = Math.max(0.24, Math.min(1.0, opacity + 0.25));

          if (mistakeClass) {
            const isSkip = mistakeClass === "omitted_word" || mistakeClass === "skipped_passage";
            const rgb = isSkip ? "250, 204, 21" : "239, 68, 68";
            drawRoundedRect(ctx, tLeft - 5, 4, t.widthPx + 10, rowHeight - 8, 9);
            ctx.fillStyle = `rgba(${rgb}, ${fillAlpha})`;
            ctx.fill();
            ctx.strokeStyle = `rgba(${rgb}, ${strokeAlpha})`;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          } else if (activeVoiceWordKey === t.wordKey) {
            drawRoundedRect(ctx, tLeft - 6, 3, t.widthPx + 12, rowHeight - 6, 10);
            ctx.fillStyle = `rgba(16, 185, 129, ${fillAlpha})`;
            ctx.fill();
            ctx.strokeStyle = `rgba(16, 185, 129, ${strokeAlpha})`;
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }

        // Bookmarked ayah glow
        if (t.isAyahEnd && bookmarkedVerseNums.has(t.verse.verseNumber)) {
          const cx = (tLeft + tRight) * 0.5;
          const cy = rowHeight * 0.5;
          const r = Math.max(t.widthPx, fontSizePx * 0.85) * 0.56;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(234, 179, 8, 0.26)";
          ctx.fill();
        }

        drawColoredGlyphString(
          ctx,
          t.text,
          tRight - t.inkRightPx,
          baselineY,
          t.verse.page,
          fontSizePx * line.scale,
          isDarkTheme,
          isTajweedEnabled
        );
      }
    }, [
      line,
      widthPx,
      rowHeight,
      inkAbove,
      canvasHeight,
      fontSizePx,
      selectedVerseKey,
      bookmarkedVerseNums,
      isDarkTheme,
      isTajweedEnabled,
      activeVoiceWordKey,
      mistakeWordKeys,
      voiceHighlightOpacity,
    ]);

    const getHitInfo = (clientX: number) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { ayahEnd: null as VerseData | null, nearest: null as VerseData | null };
      const x = clientX - rect.left;
      const rowW = rect.width;
      const lineRightX = Math.max(
        line.contentWidth + 2,
        Math.min(Math.max(line.contentWidth + 2, rowW - 2), (rowW + line.contentWidth) * 0.5)
      );

      let ayahEnd: VerseData | null = null;
      let hitToken: VerseData | null = null;
      let bestDist = Infinity;
      let nearest: VerseData | null = null;

      for (const t of line.tokens) {
        const tRight = lineRightX - t.offsetFromLineRight;
        const tLeft = tRight - t.widthPx;
        if (t.isAyahEnd && x >= tLeft - 14 && x <= tRight + 14) {
          ayahEnd = t.verse;
        }
        if (x >= tLeft - 12 && x <= tRight + 12) {
          hitToken = t.verse;
        }
        const mid = tRight - t.widthPx * 0.5;
        const dist = Math.abs(x - mid);
        if (dist < bestDist) {
          bestDist = dist;
          nearest = t.verse;
        }
      }
      return { ayahEnd, nearest: hitToken ?? nearest };
    };

    const clearLongPress = () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    };

    return (
      <div
        style={{
          position: "relative",
          width: "100%",
          height: `${rowHeight}px`,
          cursor: "pointer",
          touchAction: "pan-y",
          userSelect: "none",
        }}
        onPointerDown={(e) => {
          if (e.button === 2) return;
          longPressedRef.current = false;
          pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
          clearLongPress();
          const cx = e.clientX;
          longPressTimerRef.current = window.setTimeout(() => {
            longPressedRef.current = true;
            const { nearest } = getHitInfo(cx);
            if (nearest) onLongPressVerse(nearest);
          }, 420);
        }}
        onPointerMove={(e) => {
          const start = pointerDownPosRef.current;
          if (start && (Math.abs(e.clientX - start.x) > 10 || Math.abs(e.clientY - start.y) > 10)) {
            clearLongPress();
          }
        }}
        onPointerUp={(e) => {
          clearLongPress();
          const start = pointerDownPosRef.current;
          pointerDownPosRef.current = null;
          if (longPressedRef.current) {
            longPressedRef.current = false;
            return;
          }
          if (start && (Math.abs(e.clientX - start.x) > 12 || Math.abs(e.clientY - start.y) > 12)) {
            return;
          }
          const { ayahEnd } = getHitInfo(e.clientX);
          if (ayahEnd) {
            onAyahNumberTap(ayahEnd);
          } else {
            onSingleTapEmptyOrWord();
          }
        }}
        onPointerCancel={clearLongPress}
        onContextMenu={(e) => {
          e.preventDefault();
          clearLongPress();
          const { nearest } = getHitInfo(e.clientX);
          if (nearest) onLongPressVerse(nearest);
        }}
      >
        {/* Taller than the row, so signs that reach over the neighbouring lines are not cut; taps go to the row. */}
        <canvas
          ref={canvasRef}
          style={{
            position: "absolute",
            top: `${-inkAbove}px`,
            left: 0,
            width: "100%",
            height: `${canvasHeight}px`,
            pointerEvents: "none",
          }}
        />
      </div>
    );
  }
);

interface SurahOrnamentHeaderBannerProps {
  surah: SurahInfo;
  availableWidthPx: number;
  isDarkTheme: boolean;
  onTap: () => void;
}

export const SurahOrnamentHeaderBanner: React.FC<SurahOrnamentHeaderBannerProps> = ({
  surah,
  availableWidthPx,
  isDarkTheme,
  onTap,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const maxFrameWidthPx = Math.min(490, availableWidthPx * 0.96);
  const targetWidthPx = Math.min(maxFrameWidthPx, Math.max(200, availableWidthPx - 8));
  const targetTextSize = targetWidthPx / (8256 / 2500);
  const frameHeightPx = targetTextSize * (1026 / 2500);
  const topPadPx = 16;
  const bottomPadPx = 16;
  const totalHeight = Math.ceil(frameHeightPx + topPadPx + bottomPadPx);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || availableWidthPx <= 0 || !surah.headerChar) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(availableWidthPx * dpr);
    canvas.height = Math.round(totalHeight * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, availableWidthPx, totalHeight);

    const family = quranRepo.getFontFamilyForId(606);
    ctx.font = `${targetTextSize}px "${family}"`;
    const actualW = ctx.measureText(surah.headerChar).width;
    const rightX = (availableWidthPx + actualW) * 0.5;
    const baselineY = topPadPx + frameHeightPx * 0.5;

    drawColoredGlyphString(ctx, surah.headerChar, rightX, baselineY, 606, targetTextSize, isDarkTheme, true);
  }, [surah.headerChar, availableWidthPx, totalHeight, targetTextSize, frameHeightPx, isDarkTheme]);

  return (
    <canvas
      ref={canvasRef}
      onClick={onTap}
      style={{ width: "100%", height: `${totalHeight}px`, display: "block", cursor: "pointer" }}
    />
  );
};

interface BismillahOrnamentBannerProps {
  surahId: number;
  availableWidthPx: number;
  isDarkTheme: boolean;
  onTap: () => void;
}

export const BismillahOrnamentBanner: React.FC<BismillahOrnamentBannerProps> = ({
  surahId,
  availableWidthPx,
  isDarkTheme,
  onTap,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const maxBismillahWidth = Math.min(
    Math.min(440, availableWidthPx * 0.88),
    Math.max(180, availableWidthPx - 12)
  );
  const effectiveTextSize = maxBismillahWidth / 11.2056;
  const actualAscentPx = effectiveTextSize * (3174 / 2500);
  const actualDescentPx = effectiveTextSize * (483 / 2500);
  const actualGlyphHeightPx = actualAscentPx + actualDescentPx;
  const topPadPx = 18;
  const bottomPadPx = 18;
  const totalHeight = Math.ceil(actualGlyphHeightPx + topPadPx + bottomPadPx);
  const bismillahText = quranRepo.getBismillahText(surahId);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || availableWidthPx <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(availableWidthPx * dpr);
    canvas.height = Math.round(totalHeight * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, availableWidthPx, totalHeight);

    const family = quranRepo.getFontFamilyForId(605);
    ctx.font = `${effectiveTextSize}px "${family}"`;
    let finalW = 0;
    for (let i = 0; i < bismillahText.length; i++) {
      finalW += ctx.measureText(bismillahText[i]).width;
    }
    const rightX = (availableWidthPx + finalW) * 0.5;
    const baselineY = topPadPx + actualAscentPx;

    drawColoredGlyphString(ctx, bismillahText, rightX, baselineY, 605, effectiveTextSize, isDarkTheme, true);
  }, [bismillahText, availableWidthPx, totalHeight, effectiveTextSize, actualAscentPx, isDarkTheme]);

  return (
    <canvas
      ref={canvasRef}
      onClick={onTap}
      style={{ width: "100%", height: `${totalHeight}px`, display: "block", cursor: "pointer" }}
    />
  );
};
