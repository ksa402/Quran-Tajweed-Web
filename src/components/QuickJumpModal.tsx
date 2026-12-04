import React, { useMemo, useState } from "react";
import { quranRepo } from "../data/quranRepository";
import type { SurahInfo } from "../data/quranRepository";
import type { AppStrings } from "../data/strings";
import type { ThemeColors } from "../data/themes";

interface QuickJumpModalProps {
  currentSurah: SurahInfo;
  strings: AppStrings;
  colors: ThemeColors;
  onDismiss: () => void;
  onSelectSurahAndVerse: (surahId: number, verseNumber: number) => void;
}

export const QuickJumpModal: React.FC<QuickJumpModalProps> = ({
  currentSurah,
  strings,
  colors,
  onDismiss,
  onSelectSurahAndVerse,
}) => {
  const [selectedSurahId, setSelectedSurahId] = useState(currentSurah.id);
  const [filter, setFilter] = useState("");

  const selectedSurah = useMemo(() => quranRepo.getSurah(selectedSurahId), [selectedSurahId]);
  const filteredSurahs = useMemo(() => quranRepo.searchSurahs(filter), [filter]);
  const verseNumbers = useMemo(
    () => Array.from({ length: selectedSurah.versesCount }, (_, i) => i + 1),
    [selectedSurah.versesCount]
  );

  return (
    <div className="qt-modal-backdrop" onClick={onDismiss}>
      <div
        dir={strings.isArabic ? "rtl" : "ltr"}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 520,
          maxHeight: "calc(100dvh - 24px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))",
          borderRadius: 24,
          backgroundColor: colors.cardSurface,
          border: `1px solid ${colors.cardBorder}`,
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 12,
          overflow: "hidden",
          boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ color: colors.textPrimary, fontSize: 17, fontWeight: 700 }}>
            {strings.quickJumpTitle}
          </span>
          <button
            onClick={onDismiss}
            style={{
              width: 32,
              height: 32,
              borderRadius: "50%",
              backgroundColor: colors.pillBackground,
              border: `1px solid ${colors.pillBorder}`,
              color: colors.textPrimary,
              fontSize: 14,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ✕
          </button>
        </div>

        {/* Filter Input */}
        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={strings.quickJumpFilterPlaceholder}
          style={{
            width: "100%",
            borderRadius: 999,
            backgroundColor: colors.pillBackground,
            border: `1px solid ${colors.pillBorder}`,
            padding: "9px 14px",
            color: colors.textPrimary,
            fontSize: 13.5,
            outline: "none",
          }}
        />

        {/* Two Columns: Surahs + Verses */}
        <div style={{ display: "flex", gap: 10, flex: 1, minHeight: 180, maxHeight: 360, overflow: "hidden" }}>
          {/* Surahs Column */}
          <div
            style={{
              flex: 1.3,
              minWidth: 0,
              borderRadius: 14,
              backgroundColor: colors.pillBackground,
              border: `1px solid ${colors.pillBorder}`,
              padding: 6,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            {filteredSurahs.map((s) => {
              const isSel = s.id === selectedSurahId;
              return (
                <button
                  key={s.id}
                  onClick={() => setSelectedSurahId(s.id)}
                  style={{
                    width: "100%",
                    borderRadius: 10,
                    backgroundColor: isSel ? `${colors.accentEmerald}33` : "transparent",
                    padding: "8px 10px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 6,
                    textAlign: "start",
                  }}
                >
                  <span
                    style={{
                      color: isSel ? colors.accentEmerald : colors.textPrimary,
                      fontSize: 14,
                      fontWeight: isSel ? 700 : 400,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {strings.formatNumber(s.id)}. {strings.surahName(s)}
                  </span>
                  <span style={{ color: colors.textSubtle, fontSize: 11.5, flexShrink: 0 }}>
                    {strings.pageShort(s.startPage)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Verses Column */}
          <div
            style={{
              flex: 0.9,
              minWidth: 0,
              borderRadius: 14,
              backgroundColor: colors.pillBackground,
              border: `1px solid ${colors.pillBorder}`,
              padding: 6,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            {verseNumbers.map((vNum) => (
              <button
                key={vNum}
                onClick={() => onSelectSurahAndVerse(selectedSurahId, vNum)}
                className="qt-card-hover"
                style={{
                  width: "100%",
                  borderRadius: 10,
                  backgroundColor: colors.cardSurface,
                  border: `1px solid ${colors.cardBorder}`,
                  padding: "8px 6px",
                  color: colors.textPrimary,
                  fontSize: 13.5,
                  fontWeight: 500,
                  textAlign: "center",
                }}
              >
                {strings.verseNumberLabel(vNum)}
              </button>
            ))}
          </div>
        </div>

        {/* Direct Open Start of Surah Button */}
        <button
          onClick={() => onSelectSurahAndVerse(selectedSurahId, 1)}
          style={{
            width: "100%",
            borderRadius: 999,
            backgroundColor: colors.accentEmerald,
            color: colors.isDark ? "#000000" : "#FFFFFF",
            fontSize: 15,
            fontWeight: 700,
            padding: "12px 16px",
            textAlign: "center",
          }}
        >
          {strings.openSurahStart(strings.surahName(selectedSurah))}
        </button>
      </div>
    </div>
  );
};
