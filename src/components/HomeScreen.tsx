import { HistoryIcon } from "./ReadingHistoryPage";
import React, { useEffect, useMemo, useState } from "react";
import { quranRepo } from "../data/quranRepository";
import type { BookmarkEntry, LastReadPosition, SurahInfo } from "../data/quranRepository";
import { toArabicDigits } from "../data/strings";
import type { AppStrings } from "../data/strings";
import type { ThemeColors } from "../data/themes";
import { tilawaEngine, useTilawaState } from "../engine/tilawaWebEngine";

interface HomeScreenProps {
  strings: AppStrings;
  colors: ThemeColors;
  isTajweedEnabled: boolean;
  lastRead: LastReadPosition | null;
  /** The Android app's last position (from the cloud), when signed in. */
  otherLastRead: { surahId: number; verseNumber: number } | null;
  bookmarks: BookmarkEntry[];
  onOpenSurah: (surahId: number, initialVerse: number) => void;
  onOpenSurahFromVoice: (surahId: number, initialVerse: number) => void;
  onRemoveBookmark: (surahId: number, verseNumber: number) => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onShowToast: (msg: string) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  strings,
  colors,
  isTajweedEnabled,
  lastRead,
  otherLastRead,
  bookmarks,
  onOpenSurah,
  onOpenSurahFromVoice,
  onRemoveBookmark,
  onOpenHistory,
  onOpenSettings,
  onShowToast,
}) => {
  const tilawaState = useTilawaState();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTab, setSelectedTab] = useState<0 | 1>(0);

  useEffect(() => {
    tilawaEngine.refreshModelStatus();
  }, []);

  // Direct Recitation from Home: as soon as Tilawa identifies the recited Surah & Ayah, jump straight to it!
  useEffect(() => {
    if (!tilawaState.isListening || !tilawaState.isFreeMode) return;
    const pos = tilawaState.activeWord;
    if (!pos) return;
    if (
      pos.surah >= 1 &&
      pos.surah <= 114 &&
      pos.ayah > 0 &&
      (tilawaState.trackingState === "locked" || pos.confidence >= 0.45)
    ) {
      onOpenSurahFromVoice(pos.surah, pos.ayah);
    }
  }, [
    tilawaState.activeWord,
    tilawaState.trackingState,
    tilawaState.isListening,
    tilawaState.isFreeMode,
    onOpenSurahFromVoice,
  ]);

  const isFriday = useMemo(() => new Date().getDay() === 5, []);

  const matchingSurahs = useMemo(() => quranRepo.searchSurahs(searchQuery), [searchQuery]);
  const matchingVerses = useMemo(
    () => (searchQuery.trim() ? quranRepo.searchVerses(searchQuery, 150) : []),
    [searchQuery]
  );


  const isDirectActive =
    tilawaState.isFreeMode && (tilawaState.isListening || tilawaState.isInitializing);

  const handleDirectReciteClick = async () => {
    if (isDirectActive) {
      await tilawaEngine.stopListening();
    } else {
      try {
        await tilawaEngine.startFreeListening();
      } catch {
        onShowToast(strings.voiceMicPermissionRequired);
      }
    }
  };

  return (
    <div
      dir={strings.isArabic ? "rtl" : "ltr"}
      style={{
        height: "100%",
        width: "100%",
        backgroundColor: colors.background,
        display: "flex",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 760,
          height: "100%",
          display: "flex",
          flexDirection: "column",
          paddingTop: "calc(14px + env(safe-area-inset-top, 0px))",
          paddingLeft: "calc(14px + env(safe-area-inset-left, 0px))",
          paddingRight: "calc(14px + env(safe-area-inset-right, 0px))",
          paddingBottom: 0,
        }}
      >
        {/* Top App Bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "4px 4px 10px 4px",
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              backgroundColor: `${colors.accentEmerald}24`,
              border: `1px solid ${colors.accentEmerald}73`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: colors.accentEmerald,
              fontSize: 22,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            ۞
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                color: colors.textPrimary,
                fontSize: 21,
                fontWeight: 700,
                lineHeight: 1.25,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {strings.appTitle}
            </div>
          </div>
          <button
            onClick={onOpenHistory}
            aria-label={strings.historyTitle}
            title={strings.historyTitle}
            style={{
              width: 40,
              height: 40,
              borderRadius: "50%",
              backgroundColor: colors.pillBackground,
              border: `1px solid ${colors.pillBorder}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: colors.textPrimary,
              flexShrink: 0,
            }}
          >
            <HistoryIcon size={21} />
          </button>
          <button
            onClick={onOpenSettings}
            aria-label={strings.settingsTitle}
            title={strings.settingsTitle}
            style={{
              width: 40,
              height: 40,
              borderRadius: "50%",
              backgroundColor: colors.pillBackground,
              border: `1px solid ${colors.pillBorder}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: colors.textPrimary,
              fontSize: 20,
              flexShrink: 0,
            }}
          >
            ⚙
          </button>
        </div>

        {/* Friday Surah Al-Kahf Reminder Card */}
        {isFriday && (
          <button
            onClick={() => onOpenSurah(18, 1)}
            className="qt-card-hover"
            style={{
              width: "100%",
              marginBottom: 8,
              borderRadius: 20,
              backgroundColor: `${colors.accentGold}1f`,
              border: `1.2px solid ${colors.accentGold}8c`,
              padding: "11px 14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              textAlign: "start",
              flexShrink: 0,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: "50%",
                  backgroundColor: `${colors.accentGold}2e`,
                  border: `1px solid ${colors.accentGold}80`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 18,
                  flexShrink: 0,
                }}
              >
                🕌
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ color: colors.accentGold, fontSize: 14.5, fontWeight: 700 }}>
                  {strings.fridayKahfTitle}
                </div>
                <div style={{ color: colors.textSubtle, fontSize: 11.5 }}>
                  {strings.fridayKahfSubtitle}
                </div>
              </div>
            </div>
            <span style={{ color: colors.accentGold, fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
              {strings.readNowArrow}
            </span>
          </button>
        )}

        {/* Continue Reading: each device keeps its own place; when they differ the card splits in two halves */}
        {lastRead && otherLastRead && (lastRead.surahId !== otherLastRead.surahId || lastRead.verseNumber !== otherLastRead.verseNumber) ? (
          <div style={{ display: "flex", gap: 8, marginBottom: 8, flexShrink: 0, alignItems: "stretch" }}>
            {(
              [
                { pos: lastRead, icon: "🌐", color: "#60A5FA" },
                { pos: otherLastRead, icon: "📱", color: colors.accentEmerald },
              ] as const
            ).map(({ pos, icon, color }) => {
              const sInfo = quranRepo.getSurah(pos.surahId);
              const page =
                quranRepo.getVersesForSurah(pos.surahId).find((v) => v.verseNumber === pos.verseNumber)?.page ?? sInfo.startPage;
              return (
                <button
                  key={icon}
                  onClick={() => onOpenSurah(pos.surahId, pos.verseNumber)}
                  className="qt-card-hover"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    borderRadius: 18,
                    backgroundColor: `${color}21`,
                    border: `1.2px solid ${color}8c`,
                    padding: "10px 12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                    textAlign: "start",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <span style={{ fontSize: 15 }}>{icon}</span>
                    <span
                      style={{
                        color: colors.textPrimary,
                        fontSize: 14,
                        fontWeight: 700,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {strings.surahName(sInfo)}
                    </span>
                  </div>
                  <div style={{ color: colors.textSubtle, fontSize: 11.5, fontWeight: 600 }}>
                    {strings.continueSubtext(page, pos.verseNumber)}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          (lastRead || otherLastRead) &&
          (() => {
            const resume = lastRead ?? otherLastRead!;
            const sInfo = quranRepo.getSurah(resume.surahId);
            const page = quranRepo.getVersesForSurah(resume.surahId).find((v) => v.verseNumber === resume.verseNumber)?.page ?? sInfo.startPage;
            return (
              <button
                onClick={() => onOpenSurah(resume.surahId, resume.verseNumber)}
                className="qt-card-hover"
                style={{
                  width: "100%",
                  marginBottom: 8,
                  borderRadius: 20,
                  backgroundColor: `${colors.accentEmerald}1f`,
                  border: `1.2px solid ${colors.accentEmerald}80`,
                  padding: "11px 14px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  textAlign: "start",
                  flexShrink: 0,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: "50%",
                      backgroundColor: `${colors.accentEmerald}2e`,
                      border: `1px solid ${colors.accentEmerald}80`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 18,
                      flexShrink: 0,
                    }}
                  >
                    🔖
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ color: colors.accentEmerald, fontSize: 14.5, fontWeight: 700 }}>
                      {strings.continueReadingPrefix(strings.surahName(sInfo))}
                    </div>
                    <div style={{ color: colors.textSubtle, fontSize: 12, fontWeight: 600 }}>
                      {strings.continueSubtext(page, resume.verseNumber)}
                    </div>
                  </div>
                </div>
                <span style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
                  {strings.continueArrow}
                </span>
              </button>
            );
          })()
        )}

        {/* Search Bar + Direct Recitation Button */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 8,
            flexShrink: 0,
            width: "100%",
            minWidth: 0,
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 0,
              overflow: "hidden",
              display: "flex",
              alignItems: "center",
              gap: 6,
              borderRadius: 999,
              backgroundColor: colors.cardSurface,
              border: `1px solid ${searchQuery ? `${colors.accentEmerald}a6` : colors.cardBorder}`,
              padding: "9px 11px",
            }}
          >
            <span style={{ fontSize: 14, flexShrink: 0 }}>🔍</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={strings.searchPlaceholder}
              style={{
                flex: 1,
                width: "100%",
                minWidth: 0,
                border: "none",
                outline: "none",
                background: "transparent",
                color: colors.textPrimary,
                fontSize: 13.5,
                fontWeight: 500,
              }}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: "50%",
                  backgroundColor: colors.pillBackground,
                  color: colors.textPrimary,
                  fontSize: 11,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                ✕
              </button>
            )}
          </div>

          {tilawaState.isModelDownloaded && (
            <button
              onClick={handleDirectReciteClick}
              style={{
                borderRadius: 999,
                backgroundColor: isDirectActive
                  ? `${colors.accentEmerald}3d`
                  : `${colors.accentEmerald}24`,
                border: `${isDirectActive ? "1.5px" : "1px"} solid ${
                  isDirectActive ? colors.accentEmerald : `${colors.accentEmerald}8c`
                }`,
                padding: "9px 11px",
                display: "flex",
                alignItems: "center",
                gap: 5,
                color: colors.accentEmerald,
                fontSize: 12.5,
                fontWeight: 700,
                whiteSpace: "nowrap",
                flexShrink: 0,
                maxWidth: "46%",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {isDirectActive && (
                <span
                  style={{
                    width: 7 + tilawaState.micLevel * 5,
                    height: 7 + tilawaState.micLevel * 5,
                    borderRadius: "50%",
                    backgroundColor: tilawaState.isListening
                      ? colors.accentEmerald
                      : colors.accentGold,
                    transition: "width 0.08s, height 0.08s",
                  }}
                />
              )}
              <span>
                {tilawaState.isFreeMode && tilawaState.isInitializing
                  ? strings.directReciteStarting
                  : tilawaState.isFreeMode && tilawaState.isListening
                    ? strings.directReciteListening
                    : strings.directReciteBtn}
              </span>
            </button>
          )}
        </div>

        {/* Tabs */}
        {!searchQuery.trim() && (
          <div style={{ display: "flex", gap: 10, marginBottom: 8, flexShrink: 0 }}>
            <TabPill
              title={strings.surahsTabTitle(114)}
              selected={selectedTab === 0}
              colors={colors}
              onClick={() => setSelectedTab(0)}
            />
            <TabPill
              title={strings.bookmarksTabTitle(bookmarks.length)}
              selected={selectedTab === 1}
              colors={colors}
              onClick={() => setSelectedTab(1)}
            />
          </div>
        )}

        {/* Scrollable Content List */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            paddingTop: 4,
            paddingBottom: "calc(32px + env(safe-area-inset-bottom, 0px))",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {searchQuery.trim() ? (
            <>
              {matchingSurahs.length > 0 && (
                <>
                  <div
                    style={{
                      color: colors.accentEmerald,
                      fontSize: 14,
                      fontWeight: 700,
                      padding: "4px 4px",
                    }}
                  >
                    {strings.matchingSurahsTitle(matchingSurahs.length)}
                  </div>
                  {matchingSurahs.map((surah) => (
                    <SurahCardRow
                      key={surah.id}
                      surah={surah}
                      strings={strings}
                      colors={colors}
                      onClick={() => onOpenSurah(surah.id, 1)}
                    />
                  ))}
                </>
              )}

              <div
                style={{
                  color: colors.accentGold,
                  fontSize: 14,
                  fontWeight: 700,
                  padding: "6px 4px 2px 4px",
                }}
              >
                {strings.matchingVersesTitle(matchingVerses.length, matchingVerses.length >= 150)}
              </div>

              {matchingVerses.length === 0 && matchingSurahs.length === 0 ? (
                <div
                  style={{
                    textAlign: "center",
                    padding: "48px 16px",
                    color: colors.textSubtle,
                    fontSize: 16,
                  }}
                >
                  {strings.noSearchResults}
                </div>
              ) : (
                matchingVerses.map((verse) => {
                  const surah = quranRepo.getSurah(verse.surahId);
                  return (
                    <button
                      key={verse.verseKey}
                      onClick={() => onOpenSurah(verse.surahId, verse.verseNumber)}
                      className="qt-card-hover"
                      style={{
                        width: "100%",
                        flexShrink: 0,
                        borderRadius: 16,
                        backgroundColor: colors.cardSurface,
                        border: `1px solid ${colors.cardBorder}`,
                        padding: 14,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        textAlign: "start",
                      }}
                    >
                      <div
                        style={{
                          width: "100%",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <span
                          style={{
                            borderRadius: 8,
                            backgroundColor: `${colors.accentEmerald}29`,
                            color: colors.accentEmerald,
                            fontSize: 13,
                            fontWeight: 700,
                            padding: "4px 10px",
                          }}
                        >
                          {strings.searchVerseHeader(
                            surah.id,
                            strings.surahName(surah),
                            verse.verseNumber
                          )}
                        </span>
                        <span style={{ color: colors.textSubtle, fontSize: 12 }}>
                          {strings.searchVerseMeta(verse.page, verse.juz)}
                        </span>
                      </div>
                      <div
                        dir="rtl"
                        style={{
                          width: "100%",
                          fontFamily: '"QuranUthmani", serif',
                          color: colors.textPrimary,
                          fontSize: 22,
                          lineHeight: 1.75,
                          textAlign: "right",
                        }}
                      >
                        {verse.uthmaniText} ﴿{toArabicDigits(verse.verseNumber)}﴾
                      </div>
                    </button>
                  );
                })
              )}
            </>
          ) : selectedTab === 0 ? (
            quranRepo.surahs.map((surah) => (
              <SurahCardRow
                key={surah.id}
                surah={surah}
                strings={strings}
                colors={colors}
                onClick={() => onOpenSurah(surah.id, 1)}
              />
            ))
          ) : bookmarks.length === 0 ? (
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: 32,
                gap: 10,
                textAlign: "center",
              }}
            >
              <div style={{ fontSize: 38 }}>🔖</div>
              <div style={{ color: colors.textPrimary, fontSize: 17, fontWeight: 700 }}>
                {strings.noBookmarksTitle}
              </div>
              <div style={{ color: colors.textSubtle, fontSize: 13.5, maxWidth: 360 }}>
                {strings.noBookmarksHint}
              </div>
            </div>
          ) : (
            bookmarks.map((entry) => {
              const surah = quranRepo.getSurah(entry.surahId);
              const verse = quranRepo.getVersesForSurah(entry.surahId)[entry.verseNumber - 1];
              return (
                <div
                  key={entry.verseKey}
                  onClick={() => onOpenSurah(entry.surahId, entry.verseNumber)}
                  className="qt-card-hover"
                  style={{
                    width: "100%",
                    flexShrink: 0,
                    borderRadius: 16,
                    backgroundColor: colors.cardSurface,
                    border: `1px solid ${colors.cardBorder}`,
                    padding: 14,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    cursor: "pointer",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span
                        style={{
                          borderRadius: 8,
                          backgroundColor: `${colors.accentGold}29`,
                          color: colors.accentGold,
                          fontSize: 13.5,
                          fontWeight: 700,
                          padding: "4px 10px",
                        }}
                      >
                        {strings.bookmarkItemTitle(strings.surahName(surah), entry.verseNumber)}
                      </span>
                      {verse && (
                        <span style={{ color: colors.textSubtle, fontSize: 12.5 }}>
                          {strings.pageShort(verse.page)}
                        </span>
                      )}
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveBookmark(entry.surahId, entry.verseNumber);
                      }}
                      style={{
                        borderRadius: 8,
                        backgroundColor: colors.isDark ? "#2A1215" : "#FEE2E2",
                        color: colors.isDark ? "#F87171" : "#DC2626",
                        fontSize: 12,
                        fontWeight: 700,
                        padding: "4px 10px",
                      }}
                    >
                      {strings.removeLabel}
                    </button>
                  </div>
                  <div style={{ color: colors.textSubtle, fontSize: 11.5 }}>
                    {[
                      entry.source === "a" ? strings.sourceAndroid : entry.source === "w" ? strings.sourceWeb : "",
                      new Date(entry.timestamp).toLocaleString(strings.isArabic ? "ar" : "en", { dateStyle: "medium", timeStyle: "short" }),
                    ]
                      .filter(Boolean)
                      .join(" • ")}
                  </div>
                  {verse && (
                    <div
                      dir="rtl"
                      style={{
                        fontFamily: '"QuranUthmani", serif',
                        color: colors.textPrimary,
                        fontSize: 21,
                        lineHeight: 1.7,
                        textAlign: "right",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {verse.uthmaniText} ﴿{toArabicDigits(verse.verseNumber)}﴾
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

const TabPill: React.FC<{
  title: string;
  selected: boolean;
  colors: ThemeColors;
  onClick: () => void;
}> = ({ title, selected, colors, onClick }) => (
  <button
    onClick={onClick}
    style={{
      flex: 1,
      borderRadius: 999,
      backgroundColor: selected ? `${colors.accentEmerald}29` : colors.cardSurface,
      border: `1px solid ${selected ? `${colors.accentEmerald}a6` : colors.cardBorder}`,
      padding: "10px 12px",
      color: selected ? colors.accentEmerald : colors.textSubtle,
      fontSize: 13.5,
      fontWeight: 700,
      textAlign: "center",
    }}
  >
    {title}
  </button>
);

const SurahCardRow: React.FC<{
  surah: SurahInfo;
  strings: AppStrings;
  colors: ThemeColors;
  onClick: () => void;
}> = React.memo(({ surah, strings, colors, onClick }) => (
  <button
    onClick={onClick}
    className="qt-card-hover"
    style={{
      width: "100%",
      flexShrink: 0,
      minWidth: 0,
      overflow: "hidden",
      borderRadius: 20,
      backgroundColor: colors.cardSurface,
      border: `1px solid ${colors.cardBorder}`,
      padding: "11px 12px",
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      textAlign: "start",
    }}
  >
    <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: 14,
          backgroundColor: `${colors.accentEmerald}24`,
          border: `1px solid ${colors.accentEmerald}73`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: colors.accentEmerald,
          fontSize: 15,
          fontWeight: 700,
          flexShrink: 0,
        }}
      >
        {strings.formatNumber(surah.id)}
      </div>

      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        <div
          style={{
            color: colors.textPrimary,
            fontSize: 16,
            fontWeight: 700,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {strings.surahTitlePrefix(strings.surahName(surah))}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span
            style={{
              borderRadius: 999,
              backgroundColor: surah.isMeccan
                ? `${colors.accentGold}29`
                : `${colors.accentEmerald}29`,
              border: `0.5px solid ${
                surah.isMeccan ? `${colors.accentGold}66` : `${colors.accentEmerald}66`
              }`,
              color: surah.isMeccan ? colors.accentGold : colors.accentEmerald,
              fontSize: 11,
              fontWeight: 700,
              padding: "2px 8px",
              whiteSpace: "nowrap",
            }}
          >
            {surah.isMeccan ? strings.meccanLabel : strings.medinanLabel}
          </span>
          <span
            style={{
              color: colors.textSubtle,
              fontSize: 12,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {strings.versesAndPageMeta(surah.versesCount, surah.startPage)}
            {surah.startPage !== surah.endPage ? ` - ${strings.formatNumber(surah.endPage)}` : ""}
          </span>
        </div>
      </div>
    </div>

    <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
      <span
        style={{
          fontFamily: '"QuranSurahIcons", serif',
          color: colors.accentGold,
          fontSize: 30,
          lineHeight: 1,
        }}
      >
        {surah.iconChar}
      </span>
      <span
        style={{
          borderRadius: 999,
          backgroundColor: colors.pillBackground,
          border: `1px solid ${colors.pillBorder}`,
          padding: "5px 9px",
          color: colors.textPrimary,
          fontSize: 12,
          fontWeight: 600,
          whiteSpace: "nowrap",
        }}
      >
        {strings.pageShort(surah.startPage)}
      </span>
    </div>
  </button>
));
