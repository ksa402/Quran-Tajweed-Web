import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { quranRepo } from "./data/quranRepository";
import type { BookmarkEntry, LastReadPosition } from "./data/quranRepository";
import {
  ArabicStrings,
  EnglishStrings,
  resolveIsArabic,
} from "./data/strings";
import type { AppLanguageCode } from "./data/strings";
import { getThemeColors } from "./data/themes";
import type { AppThemeId } from "./data/themes";
import { tilawaEngine } from "./engine/tilawaWebEngine";
import { HomeScreen } from "./components/HomeScreen";
import { ContinuousReaderScreen } from "./components/ContinuousReaderScreen";
import { SettingsModal } from "./components/SettingsModal";
import { ReadingHistoryPage } from "./components/ReadingHistoryPage";
import { startCloudSync } from "./data/cloudSync";

export const App: React.FC = () => {
  const [isReady, setIsReady] = useState(quranRepo.isLoaded);
  const [activeSurahId, setActiveSurahId] = useState(0); // 0 = Home
  const [activeInitialVerse, setActiveInitialVerse] = useState(1);

  const [currentTheme, setCurrentTheme] = useState<AppThemeId>(() => quranRepo.getAppTheme());
  const [currentLanguage, setCurrentLanguage] = useState<AppLanguageCode>(() =>
    quranRepo.getAppLanguage()
  );
  const [isTajweedEnabled, setIsTajweedEnabled] = useState<boolean>(() =>
    quranRepo.isTajweedEnabled()
  );
  const [fontSizeSp, setFontSizeSp] = useState<number>(() => quranRepo.getFontSizeSp());
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth <= 768 : false
  );
  const maxFontSize = isMobileViewport ? 70 : 120;
  const effectiveFontSize = Math.min(fontSizeSp, maxFontSize);

  useEffect(() => {
    void tilawaEngine.checkForNewModel();
  }, []);

  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth <= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState<number>(() =>
    quranRepo.getAutoScrollSpeed()
  );
  const [voiceFollowEnabled, setVoiceFollowEnabled] = useState<boolean>(() =>
    quranRepo.isVoiceFollowEnabled()
  );
  const [voiceMistakesEnabled, setVoiceMistakesEnabled] = useState<boolean>(() =>
    quranRepo.isVoiceMistakesEnabled()
  );
  const [voiceHighlightOpacity, setVoiceHighlightOpacity] = useState<number>(() =>
    quranRepo.getVoiceHighlightOpacity()
  );
  const [voiceVibrateEnabled, setVoiceVibrateEnabled] = useState<boolean>(() =>
    quranRepo.isVoiceVibrateEnabled()
  );
  const [voiceVibrateStrength, setVoiceVibrateStrength] = useState<number>(() =>
    quranRepo.getVoiceVibrateStrength()
  );

  const [lastRead, setLastRead] = useState<LastReadPosition | null>(() =>
    quranRepo.getLastReadPosition()
  );
  const [otherLastRead, setOtherLastRead] = useState(() => quranRepo.getOtherLastRead());
  const [bookmarks, setBookmarks] = useState<BookmarkEntry[]>(() => quranRepo.getBookmarks());
  const [showSettingsDialog, setShowSettingsDialog] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  // Cloud sync: restore the Google sign-in (if any) and sync on start; refresh the screen when another device's data arrives.
  useEffect(() => {
    tilawaEngine.checkPronunciation = voiceMistakesEnabled;
  }, [voiceMistakesEnabled]);

  useEffect(() => {
    void startCloudSync();
    return quranRepo.onRemoteApplied(() => {
      setLastRead(quranRepo.getLastReadPosition());
      setOtherLastRead(quranRepo.getOtherLastRead());
      setBookmarks(quranRepo.getBookmarks());
      setHistoryRefreshKey((k) => k + 1);
    });
  }, []);

  // Settings and the reading history are full pages: the browser/phone Back button closes them instead of leaving the app.
  useEffect(() => {
    if (!showSettingsDialog && !showHistory) return;
    window.history.pushState({ qtSettings: true }, "");
    const onPop = () => {
      setShowSettingsDialog(false);
      setShowHistory(false);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (window.history.state?.qtSettings) window.history.back();
    };
  }, [showSettingsDialog, showHistory]);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isArabic = resolveIsArabic(currentLanguage);
  const strings = isArabic ? ArabicStrings : EnglishStrings;
  const colors = useMemo(() => getThemeColors(currentTheme), [currentTheme]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  // Load Quran data & fonts + check cached Tilawa model
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await quranRepo.ensureLoaded();
      const modelReady = await tilawaEngine.refreshModelStatus();
      if (!cancelled) {
        if (!modelReady && quranRepo.isVoiceFollowEnabled()) {
          setVoiceFollowEnabled(false);
        }
        setLastRead(quranRepo.getLastReadPosition());
        setBookmarks(quranRepo.getBookmarks());
        setIsReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync theme CSS variables & document dir/lang
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--bg", colors.background);
    root.style.setProperty("--card", colors.cardSurface);
    root.style.setProperty("--border", colors.cardBorder);
    root.style.setProperty("--text", colors.textPrimary);
    root.style.setProperty("--subtle", colors.textSubtle);
    root.style.setProperty("--emerald", colors.accentEmerald);
    root.style.setProperty("--gold", colors.accentGold);
    root.style.setProperty("--pill", colors.pillBackground);
    root.style.setProperty("--pill-border", colors.pillBorder);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", colors.background);

    root.lang = isArabic ? "ar" : "en";
    root.dir = isArabic ? "rtl" : "ltr";
  }, [colors, isArabic]);

  // Keep Screen Awake via Web Wake Lock API
  useEffect(() => {
    let wakeLock: WakeLockSentinel | null = null;
    const requestWakeLock = async () => {
      try {
        if ("wakeLock" in navigator && document.visibilityState === "visible") {
          wakeLock = await navigator.wakeLock.request("screen");
        }
      } catch {
        // Ignore browsers that reject wake lock without user gesture
      }
    };
    requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === "visible") requestWakeLock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      wakeLock?.release().catch(() => {});
    };
  }, []);

  // Browser back button returns from Reader to Home
  useEffect(() => {
    const onPopState = () => {
      setActiveSurahId((curr) => {
        if (curr !== 0) {
          tilawaEngine.stopListening();
          return 0;
        }
        return curr;
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const triggerMistakeVibration = useCallback((strength: number) => {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        const s = Math.max(0.15, Math.min(1.0, strength));
        const durationMs = Math.round(45 + 135 * s);
        navigator.vibrate(durationMs);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleOpenSurah = useCallback((surahId: number, initialVerse: number) => {
    tilawaEngine.stopListening();
    setActiveInitialVerse(initialVerse);
    setActiveSurahId(surahId);
    quranRepo.saveLastReadPosition(surahId, initialVerse);
    setLastRead({ surahId, verseNumber: initialVerse });
    try {
      window.history.pushState({ surahId }, "", `#surah-${surahId}`);
    } catch {
      // ignore
    }
  }, []);

  const handleOpenSurahFromVoice = useCallback(
    (surahId: number, initialVerse: number) => {
      if (!voiceFollowEnabled) {
        setVoiceFollowEnabled(true);
        quranRepo.saveVoiceFollowEnabled(true);
      }
      setActiveInitialVerse(initialVerse);
      setActiveSurahId(surahId);
      quranRepo.saveLastReadPosition(surahId, initialVerse);
      setLastRead({ surahId, verseNumber: initialVerse });
      try {
        window.history.pushState({ surahId }, "", `#surah-${surahId}`);
      } catch {
        // ignore
      }
    },
    [voiceFollowEnabled]
  );

  const handleNavigateToSurah = useCallback((targetSurahId: number, targetVerse: number) => {
    setActiveInitialVerse(targetVerse);
    setActiveSurahId(targetSurahId);
    quranRepo.saveLastReadPosition(targetSurahId, targetVerse);
    setLastRead({ surahId: targetSurahId, verseNumber: targetVerse });
  }, []);

  const handleSaveReadingPosition = useCallback((surahId: number, verseNum: number) => {
    quranRepo.saveLastReadPosition(surahId, verseNum);
    setLastRead({ surahId, verseNumber: verseNum });
  }, []);

  const handleBackToHome = useCallback(() => {
    tilawaEngine.stopListening();
    setActiveSurahId(0);
    if (window.location.hash) {
      try {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch {
        // ignore
      }
    }
  }, []);

  const handleToggleBookmark = useCallback(
    (surahId: number, verseNumber: number) => {
      try {
        navigator.vibrate?.(18);
      } catch {
        // ignore
      }
      const added = quranRepo.toggleBookmark(surahId, verseNumber);
      setBookmarks(quranRepo.getBookmarks());
      showToast(added ? strings.bookmarkAddedToast : strings.bookmarkRemovedToast);
      return added;
    },
    [strings.bookmarkAddedToast, strings.bookmarkRemovedToast, showToast]
  );

  const handleRemoveBookmark = useCallback(
    (surahId: number, verseNumber: number) => {
      quranRepo.removeBookmark(surahId, verseNumber);
      setBookmarks(quranRepo.getBookmarks());
      showToast(strings.bookmarkRemovedToast);
    },
    [strings.bookmarkRemovedToast, showToast]
  );

  const handleExportXml = useCallback(() => {
    try {
      const xml = quranRepo.exportReadingHistoryXml("2.7.2");
      const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = quranRepo.generateBackupFileName();
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(strings.backupExportSuccessToast);
    } catch {
      showToast(strings.backupExportErrorToast);
    }
  }, [strings.backupExportSuccessToast, strings.backupExportErrorToast, showToast]);

  const handleImportXmlFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const { bookmarkCount } = quranRepo.importReadingHistoryXml(text);
        setLastRead(quranRepo.getLastReadPosition());
        setBookmarks(quranRepo.getBookmarks());
        showToast(strings.backupImportSuccessToast(bookmarkCount));
      } catch {
        showToast(strings.backupImportErrorToast);
      }
    },
    [strings, showToast]
  );

  if (!isReady) {
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          backgroundColor: colors.background,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
        }}
      >
        <div className="qt-spinner" />
        <div style={{ color: colors.textSubtle, fontSize: 14, fontWeight: 600 }}>
          {strings.appTitle}
        </div>
      </div>
    );
  }

  return (
    <>
      {activeSurahId === 0 ? (
        <HomeScreen
          strings={strings}
          colors={colors}
          isTajweedEnabled={isTajweedEnabled}
          lastRead={lastRead}
          otherLastRead={otherLastRead}
          bookmarks={bookmarks}
          onOpenSurah={handleOpenSurah}
          onOpenSurahFromVoice={handleOpenSurahFromVoice}
          onRemoveBookmark={handleRemoveBookmark}
          onOpenHistory={() => setShowHistory(true)}
          onOpenSettings={() => setShowSettingsDialog(true)}
          onShowToast={showToast}
        />
      ) : (
        <ContinuousReaderScreen
          surahId={activeSurahId}
          initialVerse={activeInitialVerse}
          fontSizeSp={effectiveFontSize}
          maxFontSize={maxFontSize}
          onFontSizeChange={(newSize) => {
            const clamped = Math.max(18, Math.min(maxFontSize, newSize));
            setFontSizeSp(clamped);
            quranRepo.saveFontSizeSp(clamped);
          }}
          autoScrollSpeed={autoScrollSpeed}
          onAutoScrollSpeedChange={(newSpeed) => {
            setAutoScrollSpeed(newSpeed);
            quranRepo.saveAutoScrollSpeed(newSpeed);
          }}
          strings={strings}
          colors={colors}
          isTajweedEnabled={isTajweedEnabled}
          bookmarks={bookmarks}
          onToggleBookmark={handleToggleBookmark}
          onNavigateToSurah={handleNavigateToSurah}
          onSaveReadingPosition={handleSaveReadingPosition}
          onBackToHome={handleBackToHome}
          onOpenSettings={() => setShowSettingsDialog(true)}
          voiceFollowEnabled={voiceFollowEnabled}
          voiceMistakesEnabled={voiceMistakesEnabled}
          voiceHighlightOpacity={voiceHighlightOpacity}
          voiceVibrateEnabled={voiceVibrateEnabled}
          voiceVibrateStrength={voiceVibrateStrength}
          onVibrateAlert={triggerMistakeVibration}
          onShowToast={showToast}
        />
      )}

      {showHistory && (
        <ReadingHistoryPage
          strings={strings}
          colors={colors}
          refreshKey={historyRefreshKey}
          onOpen={(surahId, verse) => {
            setShowHistory(false);
            handleOpenSurah(surahId, verse);
          }}
          onDismiss={() => setShowHistory(false)}
        />
      )}

      {showSettingsDialog && (
        <SettingsModal
          strings={strings}
          colors={colors}
          currentTheme={currentTheme}
          onThemeSelect={(t) => {
            setCurrentTheme(t);
            quranRepo.saveAppTheme(t);
          }}
          currentLanguage={currentLanguage}
          onLanguageSelect={(l) => {
            setCurrentLanguage(l);
            quranRepo.saveAppLanguage(l);
          }}
          isTajweedEnabled={isTajweedEnabled}
          onTajweedEnabledChange={(en) => {
            setIsTajweedEnabled(en);
            quranRepo.saveTajweedEnabled(en);
          }}
          fontSizeSp={effectiveFontSize}
          maxFontSize={maxFontSize}
          onFontSizeChange={(sz) => {
            const clamped = Math.max(18, Math.min(maxFontSize, sz));
            setFontSizeSp(clamped);
            quranRepo.saveFontSizeSp(clamped);
          }}
          autoScrollSpeed={autoScrollSpeed}
          onAutoScrollSpeedChange={(spd) => {
            setAutoScrollSpeed(spd);
            quranRepo.saveAutoScrollSpeed(spd);
          }}
          voiceFollowEnabled={voiceFollowEnabled}
          onVoiceFollowEnabledChange={(en) => {
            setVoiceFollowEnabled(en);
            quranRepo.saveVoiceFollowEnabled(en);
            if (!en) tilawaEngine.stopListening();
          }}
          voiceMistakesEnabled={voiceMistakesEnabled}
          onVoiceMistakesEnabledChange={(en) => {
            setVoiceMistakesEnabled(en);
            quranRepo.saveVoiceMistakesEnabled(en);
          }}
          voiceHighlightOpacity={voiceHighlightOpacity}
          onVoiceHighlightOpacityChange={(op) => {
            setVoiceHighlightOpacity(op);
            quranRepo.saveVoiceHighlightOpacity(op);
          }}
          voiceVibrateEnabled={voiceVibrateEnabled}
          onVoiceVibrateEnabledChange={(en) => {
            setVoiceVibrateEnabled(en);
            quranRepo.saveVoiceVibrateEnabled(en);
            if (en) triggerMistakeVibration(voiceVibrateStrength);
          }}
          voiceVibrateStrength={voiceVibrateStrength}
          onVoiceVibrateStrengthChange={(st) => {
            setVoiceVibrateStrength(st);
            quranRepo.saveVoiceVibrateStrength(st);
          }}
          onPreviewVibration={triggerMistakeVibration}
          onExportBackupXml={handleExportXml}
          onImportBackupXml={() => fileInputRef.current?.click()}
          onDismiss={() => setShowSettingsDialog(false)}
        />
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".xml,text/xml,application/xml"
        style={{ display: "none" }}
        onChange={handleImportXmlFile}
      />

      {toastMsg && <div className="qt-toast">{toastMsg}</div>}
    </>
  );
};
