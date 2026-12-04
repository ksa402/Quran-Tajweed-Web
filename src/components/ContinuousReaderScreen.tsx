import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { quranRepo } from "../data/quranRepository";
import { MIN_DWELL_MS } from "../data/readingLog";
import type { BookmarkEntry, VerseData } from "../data/quranRepository";
import { toArabicDigits } from "../data/strings";
import type { AppStrings } from "../data/strings";
import type { ThemeColors } from "../data/themes";
import { tilawaEngine, useTilawaState } from "../engine/tilawaWebEngine";
import type { TilawaWordPosition } from "../engine/tilawaWebEngine";
import {
  BismillahOrnamentBanner,
  buildCenteredSurahLines,
  SurahOrnamentHeaderBanner,
  TajweedCenteredLineRow,
} from "./TajweedCanvasRenderer";
import { QuickJumpModal } from "./QuickJumpModal";

interface ContinuousReaderScreenProps {
  surahId: number;
  initialVerse: number;
  fontSizeSp: number;
  maxFontSize: number;
  onFontSizeChange: (size: number) => void;
  autoScrollSpeed: number;
  onAutoScrollSpeedChange: (speed: number) => void;
  strings: AppStrings;
  colors: ThemeColors;
  isTajweedEnabled: boolean;
  bookmarks: BookmarkEntry[];
  onToggleBookmark: (surahId: number, verseNumber: number) => boolean;
  onNavigateToSurah: (surahId: number, initialVerse: number) => void;
  onSaveReadingPosition: (surahId: number, verseNumber: number) => void;
  onBackToHome: () => void;
  onOpenSettings: () => void;
  voiceFollowEnabled: boolean;
  voiceMistakesEnabled: boolean;
  voiceHighlightOpacity: number;
  voiceVibrateEnabled: boolean;
  voiceVibrateStrength: number;
  onVibrateAlert: (strength: number) => void;
  onShowToast: (msg: string) => void;
}

export const ContinuousReaderScreen: React.FC<ContinuousReaderScreenProps> = ({
  surahId,
  initialVerse,
  fontSizeSp,
  maxFontSize,
  onFontSizeChange,
  autoScrollSpeed,
  onAutoScrollSpeedChange,
  strings,
  colors,
  isTajweedEnabled,
  bookmarks,
  onToggleBookmark,
  onNavigateToSurah,
  onSaveReadingPosition,
  onBackToHome,
  onOpenSettings,
  voiceFollowEnabled,
  voiceMistakesEnabled,
  voiceHighlightOpacity,
  voiceVibrateEnabled,
  voiceVibrateStrength,
  onVibrateAlert,
  onShowToast,
}) => {
  const tilawaState = useTilawaState();
  const surah = useMemo(() => quranRepo.getSurah(surahId), [surahId]);
  const verses = useMemo(() => quranRepo.getVersesForSurah(surahId), [surahId]);
  const hasBismillah = surahId !== 1 && surahId !== 9;

  const bookmarkedSet = useMemo(() => {
    const s = new Set<number>();
    for (const b of bookmarks) {
      if (b.surahId === surahId) s.add(b.verseNumber);
    }
    return s;
  }, [bookmarks, surahId]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const contentWrapperRef = useRef<HTMLDivElement | null>(null);

  // Split long Surahs into 5 progressive chunks so opening & resizing stay instant
  const totalChunks = verses.length > 35 ? 5 : 1;
  const getChunkForVerse = useCallback(
    (verseNum: number) => {
      if (totalChunks <= 1 || verses.length === 0) return 1;
      const chunkSize = Math.ceil(verses.length / totalChunks);
      return Math.max(1, Math.min(totalChunks, Math.ceil(verseNum / chunkSize)));
    },
    [totalChunks, verses.length]
  );

  const [requestedChunks, setRequestedChunks] = useState<number>(() =>
    getChunkForVerse(initialVerse)
  );
  const [readyState, setReadyState] = useState<{ surahId: number; chunks: number }>({
    surahId: 0,
    chunks: 0,
  });
  const [isLoadingMoreChunk, setIsLoadingMoreChunk] = useState(false);
  const pendingJumpVerseRef = useRef<number | null>(null);

  const [containerWidth, setContainerWidth] = useState<number>(
    typeof window !== "undefined" ? Math.max(240, window.innerWidth - 24) : 600
  );
  const [containerHeight, setContainerHeight] = useState<number>(
    typeof window !== "undefined" ? window.innerHeight : 800
  );
  const [scrollTop, setScrollTop] = useState(0);

  const [controlsVisible, setControlsVisible] = useState(false);
  const [selectedVerse, setSelectedVerse] = useState<VerseData | null>(null);
  const selectedVerseRef = useRef<VerseData | null>(null);
  selectedVerseRef.current = selectedVerse;
  const [showQuickJumpModal, setShowQuickJumpModal] = useState(false);
  const [autoScrollActive, setAutoScrollActive] = useState(false);
  const [currentReadingVerseNumber, setCurrentReadingVerseNumber] = useState(initialVerse);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    if (typeof document === "undefined") return false;
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  });

  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void>;
        webkitFullscreenEnabled?: boolean;
      };
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        return;
      }
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      } else {
        onShowToast(strings.fullscreenIosHint);
      }
    } catch {
      onShowToast(strings.fullscreenIosHint);
    }
  }, [onShowToast, strings.fullscreenIosHint]);

  // Voice tracking refs & state
  const lastVoiceScrolledLineRef = useRef(-1);
  const pageJumpedToRef = useRef(-1);
  const pageAnchoredRef = useRef(false);
  const lastLockedPosRef = useRef<TilawaWordPosition | null>(null);
  const [jumpedSkippedWords, setJumpedSkippedWords] = useState<Record<string, string>>({});
  const vibratedMistakeIdsRef = useRef<Set<string>>(new Set());
  const lastVibrateMsRef = useRef(0);
  const confirmedAyahsRef = useRef<Set<number>>(new Set());
  const confirmedWordsRef = useRef<Set<string>>(new Set());
  const isFreeSurahLockedRef = useRef(false);

  const initialScrollDoneRef = useRef(false);
  const prevFontSizeRef = useRef(fontSizeSp);
  const prevWidthRef = useRef(containerWidth);
  const isLayoutTransitioningRef = useRef(false);

  // Stop Surah-scoped voice listening when manually switching Surahs, keep Free Mode running
  useEffect(() => {
    if (tilawaState.isListening && !tilawaState.isFreeMode) {
      tilawaEngine.stopListening();
    }
    // Reset per-surah state
    setSelectedVerse(null);
    setAutoScrollActive(false);
    setCurrentReadingVerseNumber(initialVerse);
    setRequestedChunks(getChunkForVerse(initialVerse));
    pendingJumpVerseRef.current = null;
    initialScrollDoneRef.current = false;
    lastVoiceScrolledLineRef.current = -1;
    pageJumpedToRef.current = -1;
    pageAnchoredRef.current = false;
    lastLockedPosRef.current = null;
    setJumpedSkippedWords({});
    vibratedMistakeIdsRef.current.clear();
    confirmedAyahsRef.current.clear();
    confirmedWordsRef.current.clear();
    isFreeSurahLockedRef.current = false;
  }, [surahId]);

  // Load page fonts only for the requested chunks (1..5) of this Surah
  useEffect(() => {
    let cancelled = false;
    const chunkSize = Math.ceil(verses.length / totalChunks);
    const targetCount = Math.min(verses.length, requestedChunks * chunkSize);
    const slice = verses.slice(0, targetCount);

    const alreadyHasSome = readyState.surahId === surahId && readyState.chunks > 0;
    if (alreadyHasSome && requestedChunks > readyState.chunks) {
      setIsLoadingMoreChunk(true);
    }

    quranRepo.ensureFontsForVerses(slice).then(() => {
      if (!cancelled) {
        setReadyState({ surahId, chunks: requestedChunks });
        setIsLoadingMoreChunk(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [surahId, verses, requestedChunks, totalChunks]);

  // Measure container width & height reactively
  useEffect(() => {
    const updateDims = () => {
      if (scrollContainerRef.current) {
        setContainerHeight(scrollContainerRef.current.clientHeight);
      }
      if (contentWrapperRef.current) {
        setContainerWidth(Math.max(240, contentWrapperRef.current.clientWidth));
      } else {
        setContainerWidth(Math.max(240, window.innerWidth - 24));
      }
    };
    updateDims();
    const ro = new ResizeObserver(updateDims);
    if (scrollContainerRef.current) ro.observe(scrollContainerRef.current);
    if (contentWrapperRef.current) ro.observe(contentWrapperRef.current);
    window.addEventListener("resize", updateDims);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateDims);
    };
  }, []);

  const readyChunks = readyState.surahId === surahId ? readyState.chunks : 0;
  const fontsReady = readyChunks > 0;

  const loadedVerses = useMemo(() => {
    if (!fontsReady) return [];
    if (readyChunks >= totalChunks) return verses;
    const chunkSize = Math.ceil(verses.length / totalChunks);
    return verses.slice(0, Math.min(verses.length, readyChunks * chunkSize));
  }, [fontsReady, readyChunks, totalChunks, verses]);

  // Build centered lines only for the loaded chunks (instant on font-size change via cached glyph widths!)
  const centeredLines = useMemo(() => {
    if (!fontsReady || containerWidth <= 0 || loadedVerses.length === 0) return [];
    return buildCenteredSurahLines(loadedVerses, fontSizeSp, containerWidth);
  }, [fontsReady, loadedVerses, fontSizeSp, containerWidth]);

  const lineHeightPx = Math.ceil(fontSizeSp * 1.94);

  // Header height estimation for exact scroll offsets
  const headerHeightPx = useMemo(() => {
    const maxFrameWidthPx = Math.min(490, containerWidth * 0.96);
    const targetWidthPx = Math.min(maxFrameWidthPx, Math.max(200, containerWidth - 8));
    const surahH = Math.ceil((targetWidthPx / (8256 / 2500)) * (1026 / 2500) + 32);

    if (!hasBismillah) return surahH + 20;
    const maxBisW = Math.min(Math.min(440, containerWidth * 0.88), Math.max(180, containerWidth - 12));
    const effSize = maxBisW / 11.2056;
    const bisH = Math.ceil(effSize * ((3174 + 483) / 2500) + 36) + 38;
    return surahH + bisH;
  }, [containerWidth, hasBismillah]);

  const scrollToLineIndex = useCallback(
    (lineIdx: number, behavior: ScrollBehavior = "auto", topFraction = 0.38) => {
      const el = scrollContainerRef.current;
      if (!el) return;
      if (lineIdx <= 0 && topFraction >= 0.35) {
        el.scrollTo({ top: 0, behavior });
        return;
      }
      const lineTop = headerHeightPx + lineIdx * lineHeightPx;
      const desiredTop = Math.max(0, lineTop - containerHeight * topFraction);
      el.scrollTo({ top: desiredTop, behavior });
    },
    [headerHeightPx, lineHeightPx, containerHeight]
  );

  // Execute pending Quick Jump once its chunk finishes loading
  useEffect(() => {
    const targetV = pendingJumpVerseRef.current;
    if (targetV === null || centeredLines.length === 0) return;
    const idx = centeredLines.findIndex((l) =>
      l.tokens.some((t) => t.verse.verseNumber === targetV)
    );
    if (idx >= 0) {
      pendingJumpVerseRef.current = null;
      scrollToLineIndex(idx, "smooth", 0.38);
    }
  }, [centeredLines, scrollToLineIndex]);

  // Initial scroll to initialVerse
  useEffect(() => {
    if (!initialScrollDoneRef.current && centeredLines.length > 0) {
      initialScrollDoneRef.current = true;
      setCurrentReadingVerseNumber(initialVerse);
      if (initialVerse > 1) {
        const targetIdx = centeredLines.findIndex((l) =>
          l.tokens.some((t) => t.verse.verseNumber === initialVerse)
        );
        scrollToLineIndex(Math.max(0, targetIdx), "auto", 0.38);
      } else {
        scrollToLineIndex(0, "auto", 0.38);
      }
    }
  }, [centeredLines, initialVerse, scrollToLineIndex]);

  // Maintain exact Ayah centered when font size or viewport width changes
  useEffect(() => {
    const fontChanged = prevFontSizeRef.current !== fontSizeSp;
    const widthChanged = Math.abs(prevWidthRef.current - containerWidth) > 8;
    if ((fontChanged || widthChanged) && centeredLines.length > 0) {
      prevFontSizeRef.current = fontSizeSp;
      prevWidthRef.current = containerWidth;
      isLayoutTransitioningRef.current = true;

      const verseToRestore = currentReadingVerseNumber;
      const targetIdx =
        verseToRestore <= 1
          ? 0
          : Math.max(
              0,
              centeredLines.findIndex((l) =>
                l.tokens.some((t) => t.verse.verseNumber === verseToRestore)
              )
            );
      scrollToLineIndex(targetIdx, "auto", 0.38);

      const t = window.setTimeout(() => {
        isLayoutTransitioningRef.current = false;
      }, 280);
      return () => window.clearTimeout(t);
    }
  }, [fontSizeSp, containerWidth, centeredLines, currentReadingVerseNumber, scrollToLineIndex]);

  // Debounced persistence of reading position
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!isLayoutTransitioningRef.current) {
        onSaveReadingPosition(surahId, currentReadingVerseNumber);
      }
    }, 200);
    return () => window.clearTimeout(t);
  }, [surahId, currentReadingVerseNumber, onSaveReadingPosition]);

  // Reading history. Two things decide which verses count as read:
  //  - Voice tracking on: the verses the tracker recognised (not wherever the screen happens to be).
  //  - Scrolling (by hand or auto-scroll): a verse that stays in front of the reader long enough.
  // While voice tracking runs the screen follows the voice, so scrolling does not count. After it stops, scrolling counts
  // again only once the reader scrolls (or starts auto-scroll) themselves, so the verses the voice auto-scroll merely
  // brought into view are not credited and the session ends where the voice did.
  const voiceActive = tilawaState.isListening;
  const userActedRef = useRef<boolean>(!tilawaState.isListening);
  const [userActedSinceVoice, setUserActedSinceVoice] = useState<boolean>(userActedRef.current);
  const markUserActed = useCallback(() => {
    if (!userActedRef.current) {
      userActedRef.current = true;
      setUserActedSinceVoice(true);
    }
  }, []);
  useEffect(() => {
    if (voiceActive) {
      userActedRef.current = false;
      setUserActedSinceVoice(false);
    }
  }, [voiceActive]);
  useEffect(() => {
    if (autoScrollActive) markUserActed();
  }, [autoScrollActive, markUserActed]);

  useEffect(() => {
    if (voiceActive || !userActedSinceVoice) return;
    const t = window.setTimeout(() => {
      if (!isLayoutTransitioningRef.current) {
        quranRepo.recordReading(surahId, currentReadingVerseNumber, topVerseRef.current);
      }
    }, MIN_DWELL_MS);
    return () => window.clearTimeout(t);
  }, [surahId, currentReadingVerseNumber, voiceActive, userActedSinceVoice]);

  const voiceAyah = tilawaState.activeWord?.ayah ?? 0;
  const voiceSurah = tilawaState.activeWord?.surah ?? 0;
  useEffect(() => {
    if (!voiceActive || tilawaState.trackingState !== "locked" || voiceSurah !== surahId || voiceAyah < 1) return;
    quranRepo.recordReading(surahId, voiceAyah);
  }, [voiceActive, tilawaState.trackingState, voiceSurah, voiceAyah, surahId]);

  // Smooth 60/120fps auto-scroll loop with sub-pixel accumulation (works at all speeds down to 0.25x!)
  useEffect(() => {
    if (!autoScrollActive) return;
    let rafId = 0;
    let lastTs = 0;
    let subPixelAcc = 0;

    const tick = (ts: number) => {
      const el = scrollContainerRef.current;
      if (el && lastTs > 0) {
        const dt = Math.min(0.1, (ts - lastTs) / 1000);
        subPixelAcc += autoScrollSpeed * 38 * dt;
        if (subPixelAcc >= 1) {
          const step = Math.floor(subPixelAcc);
          subPixelAcc -= step;
          el.scrollTop += step;
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
            setAutoScrollActive(false);
            return;
          }
        }
      }
      lastTs = ts;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [autoScrollActive, autoScrollSpeed, surahId]);

  const triggerAlertVibrationIfEnabled = useCallback(() => {
    if (!voiceMistakesEnabled || !voiceVibrateEnabled) return;
    const now = Date.now();
    if (now - lastVibrateMsRef.current >= 600) {
      lastVibrateMsRef.current = now;
      onVibrateAlert(voiceVibrateStrength);
    }
  }, [voiceMistakesEnabled, voiceVibrateEnabled, voiceVibrateStrength, onVibrateAlert]);

  // Reset jump-skip marks & free-mode lock when listening stops or mistakes disabled
  useEffect(() => {
    if (!tilawaState.isListening) {
      lastLockedPosRef.current = null;
      confirmedAyahsRef.current.clear();
      confirmedWordsRef.current.clear();
      isFreeSurahLockedRef.current = false;
    }
    if (!voiceMistakesEnabled) {
      setJumpedSkippedWords({});
      vibratedMistakeIdsRef.current.clear();
      tilawaEngine.clearMistakes();
    } else if (tilawaState.mistakes.length === 0 && !tilawaState.isListening) {
      setJumpedSkippedWords({});
      vibratedMistakeIdsRef.current.clear();
    }
  }, [tilawaState.isListening, voiceMistakesEnabled, tilawaState.mistakes.length]);

  // Vibrate on new Tilawa mistakes
  useEffect(() => {
    if (!voiceMistakesEnabled || !voiceVibrateEnabled) return;
    let hasNew = false;
    for (const m of tilawaState.mistakes) {
      if (m.surah === surahId && !vibratedMistakeIdsRef.current.has(m.id)) {
        vibratedMistakeIdsRef.current.add(m.id);
        hasNew = true;
      }
    }
    if (hasNew) {
      triggerAlertVibrationIfEnabled();
    }
  }, [
    tilawaState.mistakes,
    surahId,
    voiceMistakesEnabled,
    voiceVibrateEnabled,
    triggerAlertVibrationIfEnabled,
  ]);

  // Voice-driven scrolling + Free Mode Surah Lock + skipped passage fallback
  useEffect(() => {
    if (!tilawaState.isListening) return;
    const pos = tilawaState.activeWord;
    if (!pos) return;

    if (pos.surah >= 1 && pos.surah <= 114 && pos.surah !== surahId) {
      if (tilawaState.isFreeMode && tilawaState.trackingState === "locked" && pos.ayah > 0) {
        const prev = lastLockedPosRef.current;
        const finishedCurrentSurah =
          prev !== null &&
          prev.ayah >= verses.length &&
          pos.surah === surahId + 1 &&
          pos.ayah === 1;

        if (!isFreeSurahLockedRef.current || finishedCurrentSurah) {
          onNavigateToSurah(pos.surah, pos.ayah);
        } else if (voiceMistakesEnabled) {
          let expectedKey = `${surahId}:${currentReadingVerseNumber}:1`;
          if (prev && prev.surah === surahId) {
            const prevVerse = verses.find((v) => v.verseNumber === prev.ayah);
            if (prevVerse && prev.word < prevVerse.words.length) {
              expectedKey = `${surahId}:${prev.ayah}:${prev.word + 1}`;
            } else if (prev.ayah < verses.length) {
              expectedKey = `${surahId}:${prev.ayah + 1}:1`;
            } else {
              expectedKey = prev.wordKey;
            }
          }
          setJumpedSkippedWords((curr) => {
            if (curr[expectedKey] === "wrong_word") return curr;
            triggerAlertVibrationIfEnabled();
            return { ...curr, [expectedKey]: "wrong_word" };
          });
        }
      }
      return;
    }

    if (centeredLines.length === 0) return;

    // Auto-lock Direct Recitation after 2+ ayahs / 12+ words
    if (tilawaState.isFreeMode && tilawaState.trackingState === "locked" && pos.surah === surahId) {
      confirmedAyahsRef.current.add(pos.ayah);
      confirmedWordsRef.current.add(pos.wordKey);
      if (
        !isFreeSurahLockedRef.current &&
        ((confirmedAyahsRef.current.size >= 2 && confirmedWordsRef.current.size >= 6) ||
          confirmedWordsRef.current.size >= 12)
      ) {
        isFreeSurahLockedRef.current = true;
      }
    }

    // Skipped passage fallback
    if (voiceMistakesEnabled && tilawaState.trackingState === "locked") {
      const prev = lastLockedPosRef.current;
      setJumpedSkippedWords((curr) => {
        if (!(pos.wordKey in curr)) return curr;
        const next = { ...curr };
        delete next[pos.wordKey];
        return next;
      });

      if (prev && prev.surah === surahId) {
        const dtMs = Math.max(0, pos.timestampMs - prev.timestampMs);
        const hadHoldOrLossBetween =
          tilawaState.lastHoldOrLossMs >= prev.timestampMs &&
          tilawaState.lastHoldOrLossMs <= pos.timestampMs;

        const gapKeys: string[] = [];
        if (pos.ayah > prev.ayah || (pos.ayah === prev.ayah && pos.word > prev.word + 1)) {
          for (const v of verses) {
            if (v.verseNumber < prev.ayah || v.verseNumber > pos.ayah) continue;
            const wStart = v.verseNumber === prev.ayah ? prev.word + 1 : 1;
            const wEnd = v.verseNumber === pos.ayah ? pos.word - 1 : v.words.length;
            for (let wIdx = wStart; wIdx <= wEnd; wIdx++) {
              gapKeys.push(`${surahId}:${v.verseNumber}:${wIdx}`);
            }
          }
        }

        if (gapKeys.length > 0) {
          const checkerFlaggedWrongInGap = tilawaState.mistakes.some(
            (m) => m.surah === surahId && !m.isSkip && gapKeys.includes(m.wordKey)
          );
          const jumpedAyahs = pos.ayah > prev.ayah + 1;
          const isSameAyah = pos.ayah === prev.ayah;
          const quickJump = dtMs <= 2500;

          if (!hadHoldOrLossBetween && !checkerFlaggedWrongInGap && jumpedAyahs && quickJump && !isSameAyah) {
            setJumpedSkippedWords((curr) => {
              let addedAny = false;
              const next = { ...curr };
              for (const k of gapKeys) {
                if (next[k] !== "skipped_passage") {
                  next[k] = "skipped_passage";
                  addedAny = true;
                }
              }
              if (addedAny) triggerAlertVibrationIfEnabled();
              return addedAny ? next : curr;
            });
          }
        }
      }
      lastLockedPosRef.current = pos;
    }

    // Ensure chunk containing pos.ayah is loaded
    const neededChunk = getChunkForVerse(pos.ayah);
    if (neededChunk > requestedChunks) {
      setRequestedChunks(neededChunk);
    }

    let targetLineIdx = centeredLines.findIndex((line) =>
      line.tokens.some(
        (t) => !t.isAyahEnd && t.verse.verseNumber === pos.ayah && t.wordIndex === pos.word
      )
    );
    if (targetLineIdx < 0) {
      targetLineIdx = centeredLines.findIndex((line) =>
        line.tokens.some((t) => t.verse.verseNumber === pos.ayah)
      );
    }

    // Auto-advance: on the last word or two of a Mushaf page, show the start of the next page at the top.
    const curVerse = verses.find((v) => v.verseNumber === pos.ayah);
    const nextVerse = verses.find((v) => v.verseNumber === pos.ayah + 1);
    const pageEndNext =
      quranRepo.isAutoNextPageEnabled() &&
      tilawaState.trackingState === "locked" &&
      curVerse &&
      nextVerse &&
      nextVerse.page > curVerse.page &&
      pos.word >= curVerse.words.length - 1
        ? nextVerse.verseNumber
        : null;
    if (pageEndNext === null) pageJumpedToRef.current = -1;
    if (pageEndNext !== null && pageJumpedToRef.current !== pageEndNext) {
      const nextLineIdx = centeredLines.findIndex((line) => line.tokens.some((t) => t.verse.verseNumber === pageEndNext));
      if (nextLineIdx >= 0) {
        pageJumpedToRef.current = pageEndNext;
        pageAnchoredRef.current = true;
        lastVoiceScrolledLineRef.current = nextLineIdx;
        setCurrentReadingVerseNumber(pos.ayah);
        onSaveReadingPosition(surahId, pos.ayah);
        const el = scrollContainerRef.current;
        if (el) el.scrollTo({ top: Math.max(0, headerHeightPx + nextLineIdx * lineHeightPx - 8), behavior: "smooth" });
        return;
      }
    }

    if (targetLineIdx >= 0 && targetLineIdx !== lastVoiceScrolledLineRef.current) {
      lastVoiceScrolledLineRef.current = targetLineIdx;
      setCurrentReadingVerseNumber(pos.ayah);
      onSaveReadingPosition(surahId, pos.ayah);
      // Right after a page change the new page stays put while the reader is still in its upper part.
      if (pageAnchoredRef.current) {
        const el = scrollContainerRef.current;
        if (el) {
          const lineTop = headerHeightPx + targetLineIdx * lineHeightPx - el.scrollTop;
          if (lineTop >= 0 && lineTop + lineHeightPx <= containerHeight * 0.6) return;
        }
        pageAnchoredRef.current = false;
      }
      scrollToLineIndex(targetLineIdx, "smooth", 0.28);
    }
  }, [
    tilawaState.activeWord,
    tilawaState.isListening,
    tilawaState.trackingState,
    tilawaState.isFreeMode,
    tilawaState.lastHoldOrLossMs,
    tilawaState.mistakes,
    surahId,
    verses,
    centeredLines,
    voiceMistakesEnabled,
    currentReadingVerseNumber,
    onNavigateToSurah,
    onSaveReadingPosition,
    scrollToLineIndex,
    triggerAlertVibrationIfEnabled,
    headerHeightPx,
    lineHeightPx,
    containerHeight,
  ]);

  // Auto-fade latest alert after 4.5s
  useEffect(() => {
    if (!tilawaState.latestAlert) return;
    const t = window.setTimeout(() => tilawaEngine.dismissLatestAlert(), 4500);
    return () => window.clearTimeout(t);
  }, [tilawaState.latestAlert?.id, tilawaState.latestAlert?.timestampMs]);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showQuickJumpModal) return;
      if (e.key === "Escape") {
        if (selectedVerse) {
          setSelectedVerse(null);
        } else if (controlsVisible) {
          setControlsVisible(false);
        } else {
          setAutoScrollActive(false);
          onBackToHome();
        }
      } else if (e.key === " " && e.target === document.body) {
        e.preventDefault();
        if (!voiceFollowEnabled) {
          setAutoScrollActive((a) => !a);
        }
      } else if (e.key === "+" || e.key === "=") {
        onFontSizeChange(Math.min(maxFontSize, fontSizeSp + 2));
      } else if (e.key === "-") {
        onFontSizeChange(Math.max(18, fontSizeSp - 2));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    showQuickJumpModal,
    selectedVerse,
    controlsVisible,
    voiceFollowEnabled,
    fontSizeSp,
    maxFontSize,
    onBackToHome,
    onFontSizeChange,
  ]);

  const touchStartYRef = useRef<number | null>(null);
  const topVerseRef = useRef<number | null>(null);

  // Scroll handler for virtualization + progressive 5-chunk prefetch + center-focal Ayah tracking
  // NOTE: Controls are ONLY hidden by genuine user scroll gestures (wheel / touchmove), never by programmatic scroll!
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const st = el.scrollTop;
    setScrollTop(st);

    // Automatically prefetch next chunk before the user reaches the end of currently loaded lines
    if (requestedChunks < totalChunks) {
      const remainingPx = el.scrollHeight - (st + el.clientHeight);
      const triggerMargin = Math.max(1200, el.clientHeight * 1.5);
      if (remainingPx < triggerMargin) {
        setRequestedChunks((curr) => Math.min(totalChunks, curr + 1));
      }
    }

    if (isLayoutTransitioningRef.current || centeredLines.length === 0) return;

    // The topmost verse on screen: a reading session that starts here begins at it (the reader reads from the top).
    if (st < headerHeightPx) {
      topVerseRef.current = 1;
    } else {
      const topIdx = Math.max(0, Math.min(centeredLines.length - 1, Math.floor((st - headerHeightPx) / lineHeightPx)));
      topVerseRef.current = centeredLines[topIdx]?.tokens[0]?.verse.verseNumber ?? null;
    }

    const viewportCenterY = st + el.clientHeight * 0.5;
    if (viewportCenterY < headerHeightPx) {
      setCurrentReadingVerseNumber(1);
    } else {
      const lineIdx = Math.max(
        0,
        Math.min(centeredLines.length - 1, Math.floor((viewportCenterY - headerHeightPx) / lineHeightPx))
      );
      const vNum = centeredLines[lineIdx]?.tokens[0]?.verse.verseNumber ?? 1;
      if (vNum > 0) {
        setCurrentReadingVerseNumber(vNum);
      }
    }
  }, [requestedChunks, totalChunks, centeredLines, headerHeightPx, lineHeightPx]);

  // Virtual window calculation (overscan 10 lines above & below)
  const overscan = 10;
  const totalLinesHeight = centeredLines.length * lineHeightPx;
  const firstVisibleLine = Math.max(
    0,
    Math.floor((scrollTop - headerHeightPx) / lineHeightPx) - overscan
  );
  const lastVisibleLine = Math.min(
    centeredLines.length - 1,
    Math.ceil((scrollTop + containerHeight - headerHeightPx) / lineHeightPx) + overscan
  );
  const visibleLines = useMemo(() => {
    if (centeredLines.length === 0) return [];
    return centeredLines.slice(firstVisibleLine, lastVisibleLine + 1);
  }, [centeredLines, firstVisibleLine, lastVisibleLine]);

  // Build mistake word map
  const activeVoiceKey =
    voiceFollowEnabled && tilawaState.isListening ? tilawaState.activeWord?.wordKey ?? null : null;

  const mistakeWordMap = useMemo(() => {
    if (!voiceFollowEnabled || !voiceMistakesEnabled) return {};
    const map: Record<string, string> = { ...jumpedSkippedWords };
    for (const m of tilawaState.mistakes) {
      if (m.surah !== surahId) continue;
      if (m.errorClass === "skipped_passage" && (m.endAyah > m.ayah || m.endWord > m.word)) {
        for (const v of verses) {
          if (v.verseNumber < m.ayah || v.verseNumber > m.endAyah) continue;
          const wStart = v.verseNumber === m.ayah ? m.word : 1;
          const wEnd =
            v.verseNumber === m.endAyah ? Math.min(m.endWord, v.words.length) : v.words.length;
          for (let wIdx = wStart; wIdx <= wEnd; wIdx++) {
            map[`${surahId}:${v.verseNumber}:${wIdx}`] = "skipped_passage";
          }
        }
      } else {
        map[m.wordKey] = m.errorClass;
      }
    }
    return map;
  }, [
    voiceFollowEnabled,
    voiceMistakesEnabled,
    jumpedSkippedWords,
    tilawaState.mistakes,
    surahId,
    verses,
  ]);

  const currentVisibleVerse = useMemo(
    () => verses.find((v) => v.verseNumber === currentReadingVerseNumber) ?? verses[0] ?? null,
    [verses, currentReadingVerseNumber]
  );

  const handleSingleTap = useCallback(() => {
    if (selectedVerseRef.current) {
      setSelectedVerse(null);
    } else {
      setControlsVisible((v) => !v);
    }
  }, []);

  const handleAyahNumberTap = useCallback((v: VerseData) => {
    setSelectedVerse((prev) => (prev?.verseKey === v.verseKey ? null : v));
  }, []);

  const handleLongPressVerse = useCallback((v: VerseData) => {
    setSelectedVerse(v);
  }, []);

  const handleVoiceToggleClick = async () => {
    const isVoiceActive = tilawaState.isListening || tilawaState.isInitializing;
    if (isVoiceActive) {
      await tilawaEngine.stopListening();
      return;
    }
    setAutoScrollActive(false);
    const maxAyah = verses[verses.length - 1]?.verseNumber ?? surah.versesCount;
    const startAyah = Math.max(1, Math.min(maxAyah, currentReadingVerseNumber - 1));

    if (!tilawaState.isModelDownloaded) {
      onShowToast(strings.voiceDownloadFirstToast);
      tilawaEngine.downloadFullModel((ok) => {
        if (ok) {
          tilawaEngine.startListening(surahId, startAyah, maxAyah);
        }
      });
    } else {
      await tilawaEngine.startListening(surahId, startAyah, maxAyah);
    }
  };

  const hasVoiceError = Boolean(tilawaState.engineError) && !tilawaState.isListening;
  const showVoiceOverlay =
    voiceFollowEnabled &&
    (tilawaState.isInitializing || tilawaState.isDownloadingModel || hasVoiceError);

  const speedFormatted =
    autoScrollSpeed % 1 === 0
      ? `${autoScrollSpeed}x`
      : `${autoScrollSpeed.toFixed(2).replace(/\.00$/, "").replace(/\.50$/, ".5")}x`;

  const surahMistakeCount =
    tilawaState.mistakes.filter((m) => m.surah === surahId).length +
    Object.keys(jumpedSkippedWords).length;
  const activeAyah =
    tilawaState.activeWord?.surah === surahId ? tilawaState.activeWord.ayah : null;

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        backgroundColor: colors.background,
        overflow: "hidden",
      }}
    >
      {/* Main Virtualized Scroll Container */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onWheel={() => {
          markUserActed();
          if (!autoScrollActive && controlsVisible) setControlsVisible(false);
        }}
        onTouchStart={(e) => {
          touchStartYRef.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchMove={(e) => {
          const startY = touchStartYRef.current;
          const curY = e.touches[0]?.clientY;
          if (startY !== null && curY !== undefined && Math.abs(curY - startY) > 14) {
            markUserActed();
            if (!autoScrollActive && controlsVisible) setControlsVisible(false);
            touchStartYRef.current = null;
          }
        }}
        onTouchEnd={() => {
          touchStartYRef.current = null;
        }}
        style={{
          width: "100%",
          height: "100%",
          overflowY: "auto",
          overflowX: "hidden",
          paddingTop: "calc(8px + env(safe-area-inset-top, 0px))",
          paddingLeft: "calc(12px + env(safe-area-inset-left, 0px))",
          paddingRight: "calc(12px + env(safe-area-inset-right, 0px))",
          paddingBottom: "calc(160px + env(safe-area-inset-bottom, 0px))",
        }}
      >
        <div
          ref={contentWrapperRef}
          style={{
            width: "100%",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* 0: Surah Ornamental Header */}
          <SurahOrnamentHeaderBanner
            surah={surah}
            availableWidthPx={containerWidth}
            isDarkTheme={colors.isDark}
            onTap={handleSingleTap}
          />

          {/* 1: Bismillah Banner */}
          {hasBismillah ? (
            <div style={{ paddingTop: 18, paddingBottom: 20 }}>
              <BismillahOrnamentBanner
                surahId={surahId}
                availableWidthPx={containerWidth}
                isDarkTheme={colors.isDark}
                onTap={handleSingleTap}
              />
            </div>
          ) : (
            <div style={{ height: 20 }} />
          )}

          {/* 2: Virtualized Quran Lines */}
          {!fontsReady ? (
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                padding: "64px 0",
              }}
            >
              <div className="qt-spinner" />
            </div>
          ) : (
            <div
              style={{
                position: "relative",
                width: "100%",
                height: `${totalLinesHeight}px`,
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: `${firstVisibleLine * lineHeightPx}px`,
                  left: 0,
                  right: 0,
                }}
              >
                {visibleLines.map((line) => (
                  <TajweedCenteredLineRow
                    key={`line_${surahId}_${line.lineIndex}`}
                    line={line}
                    widthPx={containerWidth}
                    fontSizePx={fontSizeSp}
                    selectedVerseKey={selectedVerse?.verseKey ?? null}
                    bookmarkedVerseNums={bookmarkedSet}
                    isDarkTheme={colors.isDark}
                    isTajweedEnabled={isTajweedEnabled}
                    activeVoiceWordKey={activeVoiceKey}
                    mistakeWordKeys={mistakeWordMap}
                    voiceHighlightOpacity={voiceHighlightOpacity}
                    onSingleTapEmptyOrWord={handleSingleTap}
                    onAyahNumberTap={handleAyahNumberTap}
                    onLongPressVerse={handleLongPressVerse}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Subtle loader when fetching the next progressive chunk */}
          {isLoadingMoreChunk && (
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                padding: "20px 0",
              }}
            >
              <div className="qt-spinner" style={{ width: 24, height: 24 }} />
            </div>
          )}

          {/* 3: Footer Prev / Next Surah Navigation (shown once all chunks are loaded) */}
          {readyChunks >= totalChunks && (
          <div
            dir="rtl"
            style={{
              width: "100%",
              maxWidth: 860,
              margin: "0 auto",
              display: "flex",
              gap: 12,
              padding: "28px 12px 40px 12px",
            }}
          >
            <button
              disabled={surahId <= 1}
              onClick={() => {
                setAutoScrollActive(false);
                onNavigateToSurah(surahId - 1, 1);
              }}
              style={{
                flex: 1,
                minWidth: 0,
                borderRadius: 999,
                backgroundColor:
                  surahId > 1 ? `${colors.accentEmerald}1f` : colors.cardSurface,
                border: `1.5px solid ${
                  surahId > 1 ? `${colors.accentEmerald}73` : colors.cardBorder
                }`,
                color: surahId > 1 ? colors.accentEmerald : `${colors.textSubtle}66`,
                fontSize: 13.5,
                fontWeight: 700,
                padding: "13px 10px",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {strings.prevSurahButton(
                surahId > 1
                  ? strings.surahTitlePrefix(strings.surahName(quranRepo.getSurah(surahId - 1)))
                  : strings.surahStartLabel
              )}
            </button>

            <button
              disabled={surahId >= 114}
              onClick={() => {
                setAutoScrollActive(false);
                onNavigateToSurah(surahId + 1, 1);
              }}
              style={{
                flex: 1,
                minWidth: 0,
                borderRadius: 999,
                backgroundColor:
                  surahId < 114 ? `${colors.accentEmerald}1f` : colors.cardSurface,
                border: `1.5px solid ${
                  surahId < 114 ? `${colors.accentEmerald}73` : colors.cardBorder
                }`,
                color: surahId < 114 ? colors.accentEmerald : `${colors.textSubtle}66`,
                fontSize: 13.5,
                fontWeight: 700,
                padding: "13px 10px",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {strings.nextSurahButton(
                surahId < 114
                  ? strings.surahTitlePrefix(strings.surahName(quranRepo.getSurah(surahId + 1)))
                  : strings.surahEndLabel
              )}
            </button>
          </div>
          )}
        </div>
      </div>

      {/* Floating Top Bar */}
      <div
        dir={strings.isArabic ? "rtl" : "ltr"}
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 40,
          backgroundColor: `${colors.background}f0`,
          backdropFilter: "blur(10px)",
          borderBottom: `1px solid ${colors.cardBorder}`,
          transform: controlsVisible ? "translateY(0)" : "translateY(-110%)",
          opacity: controlsVisible ? 1 : 0,
          transition: "transform 0.22s ease, opacity 0.22s ease",
          pointerEvents: controlsVisible ? "auto" : "none",
          display: "flex",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 860,
            paddingTop: "calc(10px + env(safe-area-inset-top, 0px))",
            paddingBottom: 10,
            paddingLeft: "calc(14px + env(safe-area-inset-left, 0px))",
            paddingRight: "calc(14px + env(safe-area-inset-right, 0px))",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          {/* Back to Surahs */}
          <button
            onClick={() => {
              setAutoScrollActive(false);
              onBackToHome();
            }}
            style={{
              borderRadius: 999,
              backgroundColor: colors.pillBackground,
              border: `1px solid ${colors.pillBorder}`,
              padding: "7px 13px",
              display: "flex",
              alignItems: "center",
              gap: 6,
              flexShrink: 0,
            }}
          >
            <span style={{ color: colors.accentEmerald, fontSize: 12 }}>
              {strings.isArabic ? "▶" : "◀"}
            </span>
            <span style={{ color: colors.textPrimary, fontSize: 13.5, fontWeight: 700 }}>
              {strings.surahsBackButton}
            </span>
          </button>

          {/* Center Surah Title + Info (Opens Quick Jump) */}
          <button
            onClick={() => setShowQuickJumpModal(true)}
            style={{
              flex: 1,
              minWidth: 0,
              borderRadius: 12,
              padding: "4px 8px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 5, maxWidth: "100%" }}>
              <span
                style={{
                  color: colors.textPrimary,
                  fontSize: 16,
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {strings.readerTopSurahTitle(surah.id, strings.surahName(surah))}
              </span>
              <span style={{ color: colors.accentEmerald, fontSize: 10 }}>▼</span>
            </div>
            {currentVisibleVerse && (
              <div style={{ color: colors.textSubtle, fontSize: 11.5 }}>
                {strings.readerTopSubinfo(
                  currentVisibleVerse.page,
                  currentVisibleVerse.juz,
                  currentVisibleVerse.verseNumber
                )}
              </div>
            )}
          </button>

          {/* Settings */}
          <button
            onClick={onOpenSettings}
            style={{
              width: 38,
              height: 38,
              borderRadius: "50%",
              backgroundColor: colors.pillBackground,
              border: `1px solid ${colors.pillBorder}`,
              color: colors.textPrimary,
              fontSize: 18,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            ⚙
          </button>
        </div>
      </div>

      {/* Minimal Voice Loading/Error Top Pill */}
      {showVoiceOverlay && (
        <div
          dir={strings.isArabic ? "rtl" : "ltr"}
          style={{
            position: "fixed",
            top: controlsVisible
              ? "calc(74px + env(safe-area-inset-top, 0px))"
              : "calc(12px + env(safe-area-inset-top, 0px))",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 45,
            borderRadius: 999,
            backgroundColor: `${colors.cardSurface}f5`,
            border: `1px solid ${
              hasVoiceError ? "rgba(239, 68, 68, 0.7)" : `${colors.accentEmerald}8c`
            }`,
            padding: "7px 14px",
            display: "flex",
            alignItems: "center",
            gap: 8,
            boxShadow: "0 6px 20px rgba(0,0,0,0.4)",
            transition: "top 0.2s ease",
            maxWidth: "90vw",
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "50%",
              backgroundColor: hasVoiceError ? "#EF4444" : colors.accentGold,
              flexShrink: 0,
            }}
          />
          <span
            style={{
              color: hasVoiceError ? "#F87171" : colors.textPrimary,
              fontSize: 12.5,
              fontWeight: 600,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {hasVoiceError
              ? tilawaState.engineError
              : tilawaState.isDownloadingModel
                ? strings.voiceModelDownloading(Math.round(tilawaState.downloadProgress * 100))
                : strings.voiceInitializing}
          </span>
          <button
            onClick={() => {
              if (tilawaState.isDownloadingModel) tilawaEngine.cancelDownload();
              else tilawaEngine.stopListening();
            }}
            style={{ color: colors.textSubtle, fontSize: 12, padding: "0 4px" }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Floating Bookmark Bar */}
      {selectedVerse && (
        <div
          dir={strings.isArabic ? "rtl" : "ltr"}
          style={{
            position: "fixed",
            bottom: controlsVisible
              ? "calc(156px + env(safe-area-inset-bottom, 0px))"
              : "calc(20px + env(safe-area-inset-bottom, 0px))",
            left: 12,
            right: 12,
            margin: "0 auto",
            width: "fit-content",
            maxWidth: "calc(100vw - 24px)",
            zIndex: 46,
            borderRadius: 24,
            backgroundColor: colors.cardSurface,
            border: `1.5px solid ${colors.accentEmerald}a6`,
            padding: "8px 14px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            boxShadow: "0 10px 30px rgba(0,0,0,0.5)",
            transition: "bottom 0.2s ease",
          }}
        >
          <span
            style={{
              color: colors.textPrimary,
              fontSize: 14.5,
              fontWeight: 700,
              whiteSpace: "nowrap",
            }}
          >
            {strings.ayahModalTitle(strings.surahName(surah), selectedVerse.verseNumber)}
          </span>

          {(() => {
            const isSaved = bookmarkedSet.has(selectedVerse.verseNumber);
            const bg = isSaved
              ? colors.isDark
                ? "#3F1D24"
                : "#FEE2E2"
              : colors.accentEmerald;
            const fg = isSaved
              ? colors.isDark
                ? "#FCA5A5"
                : "#DC2626"
              : colors.isDark
                ? "#000000"
                : "#FFFFFF";
            return (
              <button
                onClick={() => {
                  onToggleBookmark(selectedVerse.surahId, selectedVerse.verseNumber);
                  setSelectedVerse(null);
                }}
                style={{
                  borderRadius: 999,
                  backgroundColor: bg,
                  color: fg,
                  fontSize: 13.5,
                  fontWeight: 700,
                  padding: "8px 16px",
                  whiteSpace: "nowrap",
                }}
              >
                {isSaved ? strings.removeBookmarkAction : strings.saveBookmarkAction}
              </button>
            );
          })()}

          <button
            onClick={() => setSelectedVerse(null)}
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              backgroundColor: colors.pillBackground,
              border: `1px solid ${colors.pillBorder}`,
              color: colors.textPrimary,
              fontSize: 13,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Floating Bottom Controls Pill */}
      <div
        dir="rtl"
        style={{
          position: "fixed",
          bottom: "calc(14px + env(safe-area-inset-bottom, 0px))",
          left: "calc(12px + env(safe-area-inset-left, 0px))",
          right: "calc(12px + env(safe-area-inset-right, 0px))",
          margin: "0 auto",
          maxWidth: 480,
          transform: controlsVisible ? "translateY(0)" : "translateY(140%)",
          opacity: controlsVisible ? 1 : 0,
          transition: "transform 0.22s ease, opacity 0.22s ease",
          pointerEvents: controlsVisible ? "auto" : "none",
          zIndex: 40,
          borderRadius: 24,
          backgroundColor: `${colors.cardSurface}f5`,
          backdropFilter: "blur(12px)",
          border: `1px solid ${colors.cardBorder}`,
          padding: "10px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          boxShadow: "0 10px 32px rgba(0,0,0,0.45)",
        }}
      >
        {/* Sub-row 1: Voice Follow OR Classic Auto-Scroll */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
          }}
        >
          {voiceFollowEnabled ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button
                  onClick={handleVoiceToggleClick}
                  style={{
                    borderRadius: 999,
                    backgroundColor:
                      tilawaState.isListening || tilawaState.isInitializing
                        ? `${colors.accentEmerald}3d`
                        : colors.pillBackground,
                    border: `1px solid ${
                      tilawaState.isListening || tilawaState.isInitializing
                        ? colors.accentEmerald
                        : colors.pillBorder
                    }`,
                    color:
                      tilawaState.isListening || tilawaState.isInitializing
                        ? colors.accentEmerald
                        : colors.textPrimary,
                    fontSize: 13,
                    fontWeight: 700,
                    padding: "6px 14px",
                  }}
                >
                  {tilawaState.isDownloadingModel
                    ? strings.voiceModelDownloading(Math.round(tilawaState.downloadProgress * 100))
                    : tilawaState.isInitializing
                      ? strings.voiceInitializing
                      : tilawaState.isListening
                        ? strings.voiceStopBtn
                        : strings.voiceStartBtn}
                </button>

                <button
                  onClick={toggleFullscreen}
                  style={{
                    borderRadius: 999,
                    backgroundColor: isFullscreen
                      ? `${colors.accentEmerald}38`
                      : colors.pillBackground,
                    border: `1px solid ${
                      isFullscreen ? colors.accentEmerald : colors.pillBorder
                    }`,
                    color: isFullscreen ? colors.accentEmerald : colors.textPrimary,
                    fontSize: 13,
                    fontWeight: 700,
                    padding: "6px 12px",
                    whiteSpace: "nowrap",
                  }}
                >
                  {isFullscreen ? strings.fullscreenExitBtn : strings.fullscreenEnterBtn}
                </button>
              </div>

              {voiceMistakesEnabled && surahMistakeCount > 0 ? (
                <button
                  onClick={() => {
                    tilawaEngine.clearMistakes();
                    setJumpedSkippedWords({});
                  }}
                  style={{
                    borderRadius: 999,
                    backgroundColor: "rgba(239, 68, 68, 0.16)",
                    border: "1px solid rgba(239, 68, 68, 0.45)",
                    color: "#F87171",
                    fontSize: 12,
                    fontWeight: 700,
                    padding: "4px 10px",
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <span>{strings.voiceMistakesCount(surahMistakeCount)}</span>
                  <span>✕</span>
                </button>
              ) : tilawaState.isListening ? (
                <span style={{ color: colors.accentEmerald, fontSize: 12.5, fontWeight: 600 }}>
                  {activeAyah !== null
                    ? strings.voiceTrackingAyah(activeAyah)
                    : strings.voiceListening}
                </span>
              ) : null}
            </>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button
                  onClick={() => setAutoScrollActive((a) => !a)}
                  style={{
                    borderRadius: 999,
                    backgroundColor: autoScrollActive
                      ? `${colors.accentEmerald}38`
                      : colors.pillBackground,
                    border: `1px solid ${
                      autoScrollActive ? colors.accentEmerald : colors.pillBorder
                    }`,
                    color: autoScrollActive ? colors.accentEmerald : colors.textPrimary,
                    fontSize: 13,
                    fontWeight: 700,
                    padding: "6px 14px",
                  }}
                >
                  {autoScrollActive ? strings.autoScrollPause : strings.autoScrollStart}
                </button>

                <button
                  onClick={toggleFullscreen}
                  title={isFullscreen ? strings.fullscreenExitBtn : strings.fullscreenEnterBtn}
                  style={{
                    borderRadius: 999,
                    backgroundColor: isFullscreen
                      ? `${colors.accentEmerald}38`
                      : colors.pillBackground,
                    border: `1px solid ${
                      isFullscreen ? colors.accentEmerald : colors.pillBorder
                    }`,
                    color: isFullscreen ? colors.accentEmerald : colors.textPrimary,
                    fontSize: 13,
                    fontWeight: 700,
                    padding: "6px 10px",
                    whiteSpace: "nowrap",
                  }}
                >
                  ⛶
                </button>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button
                  onClick={() => {
                    const next = Math.max(0.25, Math.round((autoScrollSpeed - 0.25) * 4) / 4);
                    onAutoScrollSpeedChange(next);
                  }}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: "50%",
                    backgroundColor: colors.pillBackground,
                    border: `1px solid ${colors.pillBorder}`,
                    color: colors.textPrimary,
                    fontSize: 16,
                    fontWeight: 700,
                  }}
                >
                  −
                </button>
                <span style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 600 }}>
                  {strings.speedLabel(speedFormatted)}
                </span>
                <button
                  onClick={() => {
                    const next = Math.min(8.0, Math.round((autoScrollSpeed + 0.25) * 4) / 4);
                    onAutoScrollSpeedChange(next);
                  }}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: "50%",
                    backgroundColor: colors.pillBackground,
                    border: `1px solid ${colors.pillBorder}`,
                    color: colors.textPrimary,
                    fontSize: 16,
                    fontWeight: 700,
                  }}
                >
                  +
                </button>
              </div>
            </>
          )}
        </div>

        {/* Subtle Divider */}
        <div style={{ width: "100%", height: 1, backgroundColor: colors.cardBorder }} />

        {/* Sub-row 2: Prev Surah | A+ Size A- | Next Surah */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <button
            disabled={surahId <= 1}
            onClick={() => {
              setAutoScrollActive(false);
              onNavigateToSurah(surahId - 1, 1);
            }}
            style={{
              width: 40,
              height: 36,
              color: surahId > 1 ? colors.textPrimary : `${colors.textSubtle}40`,
              fontSize: 18,
              fontWeight: 700,
            }}
          >
            ▶
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              onClick={() => onFontSizeChange(Math.min(maxFontSize, fontSizeSp + 2))}
              style={{
                color: colors.accentEmerald,
                fontSize: 16,
                fontWeight: 700,
                padding: "6px 10px",
              }}
            >
              A+
            </button>
            <button
              onClick={onOpenSettings}
              style={{
                borderRadius: 999,
                backgroundColor: colors.pillBackground,
                color: colors.textPrimary,
                fontSize: 14,
                fontWeight: 700,
                padding: "6px 14px",
              }}
            >
              {toArabicDigits(Math.round(fontSizeSp))}
            </button>
            <button
              onClick={() => onFontSizeChange(Math.max(18, fontSizeSp - 2))}
              style={{
                color: colors.textPrimary,
                fontSize: 15,
                fontWeight: 700,
                padding: "6px 10px",
              }}
            >
              A-
            </button>
          </div>

          <button
            disabled={surahId >= 114}
            onClick={() => {
              setAutoScrollActive(false);
              onNavigateToSurah(surahId + 1, 1);
            }}
            style={{
              width: 40,
              height: 36,
              color: surahId < 114 ? colors.textPrimary : `${colors.textSubtle}40`,
              fontSize: 18,
              fontWeight: 700,
            }}
          >
            ◀
          </button>
        </div>
      </div>

      {/* Quick Jump Modal */}
      {showQuickJumpModal && (
        <QuickJumpModal
          currentSurah={surah}
          strings={strings}
          colors={colors}
          onDismiss={() => setShowQuickJumpModal(false)}
          onSelectSurahAndVerse={(targetSurahId, targetVerseNum) => {
            setShowQuickJumpModal(false);
            setControlsVisible(false);
            if (targetSurahId === surahId) {
              if (targetVerseNum <= 1) {
                scrollToLineIndex(0, "smooth", 0.38);
              } else {
                const neededChunk = getChunkForVerse(targetVerseNum);
                if (neededChunk > readyChunks) {
                  pendingJumpVerseRef.current = targetVerseNum;
                  setRequestedChunks((curr) => Math.max(curr, neededChunk));
                } else {
                  const idx = centeredLines.findIndex((l) =>
                    l.tokens.some((t) => t.verse.verseNumber === targetVerseNum)
                  );
                  scrollToLineIndex(Math.max(0, idx), "smooth", 0.38);
                }
              }
            } else {
              setAutoScrollActive(false);
              onNavigateToSurah(targetSurahId, targetVerseNum);
            }
          }}
        />
      )}
    </div>
  );
};
