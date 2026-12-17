import React, { useEffect, useState } from "react";
import { quranRepo } from "../data/quranRepository";
import type { AppLanguageCode, AppStrings } from "../data/strings";
import {
  APP_THEMES,
  getThemeColors,
  TAJWEED_RULE_COLORS,
} from "../data/themes";
import type { AppThemeId, ThemeColors } from "../data/themes";
import { tilawaEngine, useTilawaState } from "../engine/tilawaWebEngine";
import { AUTO, modelLabel, sizeMb } from "../engine/modelCatalog";
import { offlineManager, useOfflineState } from "../data/offlineManager";
import { preloadCloud, setAutoSync, signInWithGoogle, signOutOfCloud, syncNow, useCloudSync } from "../data/cloudSync";

interface SettingsModalProps {
  strings: AppStrings;
  colors: ThemeColors;
  currentTheme: AppThemeId;
  onThemeSelect: (theme: AppThemeId) => void;
  currentLanguage: AppLanguageCode;
  onLanguageSelect: (lang: AppLanguageCode) => void;
  isTajweedEnabled: boolean;
  onTajweedEnabledChange: (enabled: boolean) => void;
  fontSizeSp: number;
  maxFontSize: number;
  onFontSizeChange: (size: number) => void;
  autoScrollSpeed: number;
  onAutoScrollSpeedChange: (speed: number) => void;
  voiceFollowEnabled: boolean;
  onVoiceFollowEnabledChange: (enabled: boolean) => void;
  voiceMistakesEnabled: boolean;
  onVoiceMistakesEnabledChange: (enabled: boolean) => void;
  voiceHighlightOpacity: number;
  onVoiceHighlightOpacityChange: (opacity: number) => void;
  voiceVibrateEnabled: boolean;
  onVoiceVibrateEnabledChange: (enabled: boolean) => void;
  voiceVibrateStrength: number;
  onVoiceVibrateStrengthChange: (strength: number) => void;
  onPreviewVibration: (strength: number) => void;
  onExportBackupXml: () => void;
  onImportBackupXml: () => void;
  onDismiss: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  strings,
  colors,
  currentTheme,
  onThemeSelect,
  currentLanguage,
  onLanguageSelect,
  isTajweedEnabled,
  onTajweedEnabledChange,
  fontSizeSp,
  maxFontSize,
  onFontSizeChange,
  autoScrollSpeed,
  onAutoScrollSpeedChange,
  voiceFollowEnabled,
  onVoiceFollowEnabledChange,
  voiceMistakesEnabled,
  onVoiceMistakesEnabledChange,
  voiceHighlightOpacity,
  onVoiceHighlightOpacityChange,
  voiceVibrateEnabled,
  onVoiceVibrateEnabledChange,
  voiceVibrateStrength,
  onVoiceVibrateStrengthChange,
  onPreviewVibration,
  onExportBackupXml,
  onImportBackupXml,
  onDismiss,
}) => {
  const tilawaState = useTilawaState();
  const offlineState = useOfflineState();
  const [showTajweedGuide, setShowTajweedGuide] = useState(false);
  const [autoNextSurah, setAutoNextSurah] = useState(() => quranRepo.isAutoNextSurahEnabled());

  useEffect(() => {
    tilawaEngine.refreshModelStatus();
    offlineManager.refreshStatus();
  }, []);

  const sectionStyle: React.CSSProperties = {
    width: "100%",
    borderRadius: 18,
    backgroundColor: `${colors.pillBackground}99`,
    border: `1px solid ${colors.cardBorder}`,
    padding: 14,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  };

  const dividerStyle: React.CSSProperties = {
    width: "100%",
    height: 1,
    backgroundColor: colors.cardBorder,
  };

  const wantedModel = tilawaState.models.find((m) => m.id === tilawaState.selectedModel) ?? tilawaState.models[0];
  const shownModel = tilawaState.installedModel ?? wantedModel;
  const canToggleVoice = tilawaState.isModelDownloaded;
  const canToggleMistakes = tilawaState.isModelDownloaded && voiceFollowEnabled;
  const canToggleVibrate =
    tilawaState.isModelDownloaded && voiceFollowEnabled && voiceMistakesEnabled;

  const pctOpacity = Math.max(15, Math.min(100, Math.round(voiceHighlightOpacity * 100)));
  const pctVib = Math.max(15, Math.min(100, Math.round(voiceVibrateStrength * 100)));
  const fillA = Math.max(0.1, Math.min(0.92, 0.82 * voiceHighlightOpacity));
  const borderA = Math.max(0.25, Math.min(1.0, voiceHighlightOpacity + 0.25));

  return (
    <>
      <div
        className="qt-settings-page"
        dir={strings.isArabic ? "rtl" : "ltr"}
        style={{ backgroundColor: colors.background }}
      >
        {/* Top bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "calc(12px + env(safe-area-inset-top, 0px)) 16px 12px",
            flexShrink: 0,
            backgroundColor: colors.cardSurface,
            borderBottom: `1px solid ${colors.cardBorder}`,
          }}
        >
          <button
            onClick={onDismiss}
            aria-label={strings.settingsBack}
            style={{
              width: 40,
              height: 40,
              borderRadius: "50%",
              backgroundColor: colors.pillBackground,
              border: `1px solid ${colors.pillBorder}`,
              color: colors.textPrimary,
              fontSize: 18,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            {strings.isArabic ? "→" : "←"}
          </button>
          <div style={{ minWidth: 0 }}>
            <div style={{ color: colors.textPrimary, fontSize: 19, fontWeight: 800 }}>
              {strings.settingsTitle}
            </div>
            <div style={{ color: colors.textSubtle, fontSize: 12 }}>{strings.settingsSubtitle}</div>
          </div>
        </div>

        {/* Page body: two columns on wide screens, one column on phones */}
        <div className="qt-settings-body">
          <div className="qt-settings-grid">
            <div className="qt-settings-col">
            <div className="qt-settings-group-title" style={{ color: colors.textSubtle }}>
              {strings.settingsGroupAccount}
            </div>

            <CloudAccountSection strings={strings} colors={colors} sectionStyle={sectionStyle} />

            <div className="qt-settings-group-title" style={{ color: colors.textSubtle }}>
              {strings.settingsGroupDisplay}
            </div>

            {/* SECTION 2: APPEARANCE (2x2 Grid) */}
            <div style={sectionStyle}>
              <div style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700 }}>
                {strings.appearanceSectionTitle}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {APP_THEMES.map((t) => {
                  const sel = t.id === currentTheme;
                  const tc = getThemeColors(t.id);
                  return (
                    <button
                      key={t.id}
                      onClick={() => onThemeSelect(t.id)}
                      style={{
                        borderRadius: 12,
                        backgroundColor: sel ? `${colors.accentEmerald}24` : colors.cardSurface,
                        border: `${sel ? "1.5px" : "1px"} solid ${
                          sel ? colors.accentEmerald : colors.pillBorder
                        }`,
                        padding: "10px 10px",
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        textAlign: "start",
                      }}
                    >
                      <span
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: "50%",
                          backgroundColor: tc.background,
                          border: `1.5px solid ${sel ? colors.accentEmerald : colors.cardBorder}`,
                          flexShrink: 0,
                        }}
                      />
                      <span
                        style={{
                          color: sel ? colors.accentEmerald : colors.textPrimary,
                          fontSize: 12.5,
                          fontWeight: sel ? 700 : 500,
                        }}
                      >
                        {strings.themeTitle(t.id)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* SECTION 1: LANGUAGE */}
            <div style={sectionStyle}>
              <div style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700 }}>
                {strings.languageSectionTitle}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {(
                  [
                    ["system", strings.langSystem],
                    ["ar", strings.langArabic],
                    ["en", strings.langEnglish],
                  ] as [AppLanguageCode, string][]
                ).map(([code, label]) => {
                  const sel = code === currentLanguage;
                  return (
                    <button
                      key={code}
                      onClick={() => onLanguageSelect(code)}
                      style={{
                        flex: 1,
                        borderRadius: 12,
                        backgroundColor: sel ? `${colors.accentEmerald}2e` : colors.cardSurface,
                        border: `${sel ? "1.5px" : "1px"} solid ${
                          sel ? colors.accentEmerald : colors.pillBorder
                        }`,
                        color: sel ? colors.accentEmerald : colors.textPrimary,
                        fontSize: 12.5,
                        fontWeight: sel ? 700 : 500,
                        padding: "9px 6px",
                        textAlign: "center",
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="qt-settings-group-title" style={{ color: colors.textSubtle }}>
              {strings.settingsGroupReading}
            </div>

            {/* SECTION 3: MUSHAF & READING */}
            <div style={sectionStyle}>
              <div style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700 }}>
                {strings.mushafSectionTitle}
              </div>

              {/* Tajweed vs Standard */}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <RadioModeCard
                  selected={isTajweedEnabled}
                  title={strings.tajweedModeTitle}
                  desc={strings.tajweedModeDesc}
                  colors={colors}
                  onClick={() => onTajweedEnabledChange(true)}
                />
                <RadioModeCard
                  selected={!isTajweedEnabled}
                  title={strings.normalModeTitle}
                  desc={strings.normalModeDesc}
                  colors={colors}
                  onClick={() => onTajweedEnabledChange(false)}
                />
              </div>

              {/* Tajweed Guide Button */}
              {isTajweedEnabled && (
                <button
                  onClick={() => setShowTajweedGuide(true)}
                  style={{
                    width: "100%",
                    borderRadius: 12,
                    backgroundColor: colors.cardSurface,
                    border: `1px solid ${colors.accentEmerald}59`,
                    padding: "10px 12px",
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
                    }}
                  >
                    <span style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 600 }}>
                      {strings.tajweedGuideButton}
                    </span>
                    <span style={{ color: colors.accentEmerald, fontSize: 12, fontWeight: 700 }}>
                      {strings.viewArrow}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {TAJWEED_RULE_COLORS.map((dotCol, idx) => (
                      <span
                        key={idx}
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: "50%",
                          backgroundColor: dotCol,
                        }}
                      />
                    ))}
                  </div>
                </button>
              )}

              <div style={dividerStyle} />

              {/* Font Size + Uthmani Preview */}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ color: colors.textPrimary, fontSize: 13.5, fontWeight: 600 }}>
                    {strings.fontSizeTitle}
                  </span>
                  <span style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700 }}>
                    {strings.fontSizeUnit(Math.round(fontSizeSp))}
                  </span>
                </div>

                <div
                  dir="rtl"
                  style={{
                    width: "100%",
                    borderRadius: 12,
                    backgroundColor: colors.cardSurface,
                    border: `1px solid ${colors.pillBorder}`,
                    padding: "10px 8px",
                    textAlign: "center",
                    fontFamily: '"QuranUthmani", serif',
                    color: colors.textPrimary,
                    fontSize: Math.max(16, Math.min(44, fontSizeSp * 0.55)),
                  }}
                >
                  بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <CircleStepBtn
                    label="−"
                    colors={colors}
                    onClick={() => onFontSizeChange(Math.max(18, fontSizeSp - 2))}
                  />
                  <div style={{ flex: 1, display: "flex", alignItems: "center" }}>
                    <input
                      type="range"
                      className="qt-slider"
                      min={18}
                      max={maxFontSize}
                      step={1}
                      value={fontSizeSp}
                      onChange={(e) => onFontSizeChange(Number(e.target.value))}
                    />
                  </div>
                  <CircleStepBtn
                    label="+"
                    colors={colors}
                    onClick={() => onFontSizeChange(Math.min(maxFontSize, fontSizeSp + 2))}
                  />
                </div>
              </div>

              <div style={dividerStyle} />

              {/* Auto-Scroll Speed */}
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ color: colors.textPrimary, fontSize: 13.5, fontWeight: 600 }}>
                    {strings.autoScrollSpeedTitle}
                  </span>
                  <span style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700 }}>
                    {autoScrollSpeed}x
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <CircleStepBtn
                    label="−"
                    colors={colors}
                    onClick={() =>
                      onAutoScrollSpeedChange(
                        Math.max(0.5, Math.round((autoScrollSpeed - 0.25) * 4) / 4)
                      )
                    }
                  />
                  <div style={{ flex: 1, display: "flex", alignItems: "center" }}>
                    <input
                      type="range"
                      className="qt-slider"
                      min={0.5}
                      max={6.0}
                      step={0.25}
                      value={autoScrollSpeed}
                      onChange={(e) => onAutoScrollSpeedChange(Number(e.target.value))}
                    />
                  </div>
                  <CircleStepBtn
                    label="+"
                    colors={colors}
                    onClick={() =>
                      onAutoScrollSpeedChange(
                        Math.min(6.0, Math.round((autoScrollSpeed + 0.25) * 4) / 4)
                      )
                    }
                  />
                </div>
              </div>
            </div>
            </div>
            <div className="qt-settings-col">
            <div className="qt-settings-group-title" style={{ color: colors.textSubtle }}>
              {strings.settingsGroupVoice}
            </div>

            {/* SECTION 3.5: LOCAL AI VOICE RECITATION TRACKING */}
            <div style={sectionStyle}>
              <div style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700 }}>
                {strings.voiceSectionTitle}
              </div>

              {/* 1. Offline Model Status & Download Card */}
              <div
                style={{
                  borderRadius: 12,
                  backgroundColor: colors.cardSurface,
                  border: `1px solid ${
                    tilawaState.isModelDownloaded ? `${colors.accentEmerald}73` : colors.cardBorder
                  }`,
                  padding: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ color: colors.textPrimary, fontSize: 13.5, fontWeight: 700 }}>
                  {strings.voiceModelTitle(modelLabel(shownModel), sizeMb(shownModel))}
                </div>
                <div
                  style={{
                    color: tilawaState.isModelDownloaded ? colors.accentEmerald : colors.textSubtle,
                    fontSize: 11.5,
                    lineHeight: 1.45,
                  }}
                >
                  {tilawaState.isModelDownloaded
                    ? strings.voiceModelReady
                    : strings.voiceModelOfflineDesc}
                </div>

                {tilawaState.downloadError &&
                  !tilawaState.isDownloadingModel &&
                  !tilawaState.isModelDownloaded && (
                    <div style={{ color: "#F87171", fontSize: 12, fontWeight: 500 }}>
                      {tilawaState.downloadError === "NO_INTERNET"
                        ? strings.voiceNoInternetError
                        : strings.voiceDownloadFailedError}
                    </div>
                  )}

                {tilawaState.isDownloadingModel ? (
                  <>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <span style={{ color: colors.accentEmerald, fontSize: 12, fontWeight: 600 }}>
                        {strings.voiceModelDownloading(
                          Math.max(0, Math.min(100, Math.round(tilawaState.downloadProgress * 100)))
                        )}
                      </span>
                      <button
                        onClick={() => tilawaEngine.cancelDownload()}
                        style={{
                          borderRadius: 10,
                          backgroundColor: colors.pillBackground,
                          border: `1px solid ${colors.cardBorder}`,
                          color: colors.textSubtle,
                          fontSize: 12,
                          fontWeight: 700,
                          padding: "5px 10px",
                        }}
                      >
                        {strings.voiceModelCancelBtn}
                      </button>
                    </div>
                    <div
                      style={{
                        width: "100%",
                        height: 6,
                        borderRadius: 999,
                        backgroundColor: colors.cardBorder,
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.round(tilawaState.downloadProgress * 100)}%`,
                          height: "100%",
                          backgroundColor: colors.accentEmerald,
                          transition: "width 0.15s ease",
                        }}
                      />
                    </div>
                  </>
                ) : tilawaState.isModelDownloaded ? (
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <button
                      onClick={() => {
                        tilawaEngine.deleteModel();
                        onVoiceFollowEnabledChange(false);
                      }}
                      style={{
                        borderRadius: 10,
                        backgroundColor: "rgba(239, 68, 68, 0.14)",
                        border: "1px solid rgba(239, 68, 68, 0.4)",
                        color: "#F87171",
                        fontSize: 12,
                        fontWeight: 700,
                        padding: "6px 12px",
                      }}
                    >
                      {strings.voiceModelDeleteBtn}
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      tilawaEngine.downloadFullModel((ok) => {
                        if (ok) onVoiceFollowEnabledChange(true);
                      });
                    }}
                    style={{
                      width: "100%",
                      borderRadius: 12,
                      backgroundColor: `${colors.accentEmerald}2e`,
                      border: `1px solid ${colors.accentEmerald}`,
                      color: colors.accentEmerald,
                      fontSize: 13,
                      fontWeight: 700,
                      padding: "10px 14px",
                      textAlign: "center",
                    }}
                  >
                    {strings.voiceModelDownloadBtn(sizeMb(wantedModel))}
                  </button>
                )}

                {tilawaState.isUpdatingModel && (
                  <div style={{ color: colors.accentEmerald, fontSize: 11.5, lineHeight: 1.45 }}>
                    {strings.voiceModelUpdating(Math.round(tilawaState.downloadProgress * 100))}
                  </div>
                )}

                {/* Version: automatic (newest) or one the reader picks */}
                <div style={{ color: colors.textPrimary, fontSize: 12.5, fontWeight: 600 }}>
                  {strings.voiceModelVersionTitle}
                </div>
                <div style={{ color: colors.textSubtle, fontSize: 11, lineHeight: 1.4 }}>
                  {strings.voiceModelVersionDesc}
                </div>
                {[
                  { id: AUTO, label: strings.voiceModelAuto(tilawaState.models[0].name) },
                  ...tilawaState.models.map((m) => ({ id: m.id, label: `${m.name} • ${sizeMb(m)} MB` })),
                ].map(({ id, label }) => {
                  const on = tilawaState.selectedModel === id;
                  return (
                    <button
                      key={id}
                      aria-pressed={on}
                      onClick={() => !on && tilawaEngine.selectModel(id)}
                      style={{
                        width: "100%",
                        borderRadius: 12,
                        backgroundColor: on ? `${colors.accentEmerald}2e` : colors.pillBackground,
                        border: `1px solid ${on ? colors.accentEmerald : colors.cardBorder}`,
                        color: on ? colors.accentEmerald : colors.textPrimary,
                        fontSize: 12,
                        fontWeight: on ? 700 : 500,
                        padding: "9px 12px",
                        textAlign: "start",
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div style={dividerStyle} />

              {/* 2. Voice-Driven Scrolling Toggle */}
              <ToggleRow
                title={strings.voiceFollowTitle}
                desc={canToggleVoice ? strings.voiceFollowDesc : strings.voiceModelRequiredHint}
                checked={canToggleVoice && voiceFollowEnabled}
                disabled={!canToggleVoice}
                colors={colors}
                onToggle={() => {
                  if (canToggleVoice) onVoiceFollowEnabledChange(!voiceFollowEnabled);
                }}
              />

              <div style={dividerStyle} />

              {/* 3. Mistake Alerts Toggle */}
              <ToggleRow
                title={strings.voiceMistakesTitle}
                desc={strings.voiceMistakesDesc}
                checked={canToggleMistakes && voiceMistakesEnabled}
                disabled={!canToggleMistakes}
                colors={colors}
                onToggle={() => {
                  if (canToggleMistakes) onVoiceMistakesEnabledChange(!voiceMistakesEnabled);
                }}
              />

              <div style={dividerStyle} />

              {/* 4. Highlight Opacity Slider + Live Preview */}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 600 }}>
                    {strings.voiceHighlightOpacityTitle}
                  </span>
                  <span style={{ color: colors.accentEmerald, fontSize: 12.5, fontWeight: 700 }}>
                    {strings.formatNumber(pctOpacity)}%
                  </span>
                </div>
                <div>
                  <input
                    type="range"
                    className="qt-slider"
                    min={0.15}
                    max={1.0}
                    step={0.05}
                    value={voiceHighlightOpacity}
                    onChange={(e) => onVoiceHighlightOpacityChange(Number(e.target.value))}
                  />
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {[
                    { label: strings.voiceLegendTrack, rgb: "16, 185, 129" },
                    { label: strings.voiceLegendSkip, rgb: "250, 204, 21" },
                    { label: strings.voiceLegendWrong, rgb: "239, 68, 68" },
                  ].map((item) => (
                    <div
                      key={item.label}
                      style={{
                        flex: 1,
                        borderRadius: 10,
                        backgroundColor: `rgba(${item.rgb}, ${fillA})`,
                        border: `1.2px solid rgba(${item.rgb}, ${borderA})`,
                        padding: "6px 6px",
                        color: colors.textPrimary,
                        fontSize: 11.5,
                        fontWeight: 700,
                        textAlign: "center",
                      }}
                    >
                      {item.label}
                    </div>
                  ))}
                </div>
              </div>

              <div style={dividerStyle} />

              <ToggleRow
                title={strings.voiceAutoSurahTitle}
                desc={strings.voiceAutoSurahDesc}
                checked={autoNextSurah}
                disabled={false}
                colors={colors}
                onToggle={() => {
                  quranRepo.saveAutoNextSurahEnabled(!autoNextSurah);
                  setAutoNextSurah(!autoNextSurah);
                }}
              />

              <div style={dividerStyle} />

              {/* 5. Vibration Toggle + Strength */}
              <ToggleRow
                title={strings.voiceVibrateToggleTitle}
                desc={strings.voiceVibrateToggleDesc}
                checked={canToggleVibrate && voiceVibrateEnabled}
                disabled={!canToggleVibrate}
                colors={colors}
                onToggle={() => {
                  if (canToggleVibrate) onVoiceVibrateEnabledChange(!voiceVibrateEnabled);
                }}
              />

              {canToggleVibrate && voiceVibrateEnabled && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 600 }}>
                      {strings.voiceVibrateStrengthTitle}
                    </span>
                    <span style={{ color: colors.accentEmerald, fontSize: 12.5, fontWeight: 700 }}>
                      {strings.formatNumber(pctVib)}%
                    </span>
                  </div>
                  <div>
                    <input
                      type="range"
                      className="qt-slider"
                      min={0.15}
                      max={1.0}
                      step={0.05}
                      value={voiceVibrateStrength}
                      onChange={(e) => onVoiceVibrateStrengthChange(Number(e.target.value))}
                      onMouseUp={() => onPreviewVibration(voiceVibrateStrength)}
                      onTouchEnd={() => onPreviewVibration(voiceVibrateStrength)}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="qt-settings-group-title" style={{ color: colors.textSubtle }}>
              {strings.settingsGroupData}
            </div>

            {/* SECTION 3.7: OFFLINE MUSHAF DOWNLOAD (PWA) */}
            <div style={sectionStyle}>
              <div style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700 }}>
                {strings.offlineSectionTitle}
              </div>

              <div
                style={{
                  borderRadius: 12,
                  backgroundColor: colors.cardSurface,
                  border: `1px solid ${
                    offlineState.isDownloaded ? `${colors.accentEmerald}73` : colors.cardBorder
                  }`,
                  padding: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ color: colors.textPrimary, fontSize: 13.5, fontWeight: 700 }}>
                  {strings.offlineTitle}
                </div>
                <div
                  style={{
                    color: offlineState.isDownloaded ? colors.accentEmerald : colors.textSubtle,
                    fontSize: 11.5,
                    lineHeight: 1.45,
                  }}
                >
                  {offlineState.isDownloaded ? strings.offlineReady : strings.offlineDesc}
                </div>

                {offlineState.error && !offlineState.isDownloading && !offlineState.isDownloaded && (
                  <div style={{ color: "#F87171", fontSize: 12, fontWeight: 500 }}>
                    {offlineState.error === "NO_INTERNET"
                      ? strings.offlineNoInternetError
                      : strings.offlineDownloadFailedError}
                  </div>
                )}

                {offlineState.isDownloading ? (
                  <>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <span style={{ color: colors.accentEmerald, fontSize: 12, fontWeight: 600 }}>
                        {strings.offlineDownloading(
                          Math.round(offlineState.progress * 100),
                          offlineState.downloadedFiles,
                          offlineState.totalFiles
                        )}
                      </span>
                      <button
                        onClick={() => offlineManager.cancelDownload()}
                        style={{
                          borderRadius: 10,
                          backgroundColor: colors.pillBackground,
                          border: `1px solid ${colors.cardBorder}`,
                          color: colors.textSubtle,
                          fontSize: 12,
                          fontWeight: 700,
                          padding: "5px 10px",
                          flexShrink: 0,
                        }}
                      >
                        {strings.voiceModelCancelBtn}
                      </button>
                    </div>
                    <div
                      style={{
                        width: "100%",
                        height: 6,
                        borderRadius: 999,
                        backgroundColor: colors.cardBorder,
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.round(offlineState.progress * 100)}%`,
                          height: "100%",
                          backgroundColor: colors.accentEmerald,
                          transition: "width 0.15s ease",
                        }}
                      />
                    </div>
                  </>
                ) : offlineState.isDownloaded ? (
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                    <button
                      onClick={() => offlineManager.deleteOfflineCache()}
                      style={{
                        borderRadius: 10,
                        backgroundColor: "rgba(239, 68, 68, 0.14)",
                        border: "1px solid rgba(239, 68, 68, 0.4)",
                        color: "#F87171",
                        fontSize: 12,
                        fontWeight: 700,
                        padding: "6px 12px",
                      }}
                    >
                      {strings.offlineDeleteBtn}
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => offlineManager.downloadAllForOffline()}
                    style={{
                      width: "100%",
                      borderRadius: 12,
                      backgroundColor: `${colors.accentEmerald}2e`,
                      border: `1px solid ${colors.accentEmerald}`,
                      color: colors.accentEmerald,
                      fontSize: 13,
                      fontWeight: 700,
                      padding: "10px 14px",
                      textAlign: "center",
                    }}
                  >
                    {strings.offlineDownloadBtn}
                  </button>
                )}

                {offlineState.canInstallPwa && (
                  <button
                    onClick={() => offlineManager.promptInstallPwa()}
                    style={{
                      width: "100%",
                      borderRadius: 12,
                      backgroundColor: `${colors.accentGold}24`,
                      border: `1px solid ${colors.accentGold}80`,
                      color: colors.accentGold,
                      fontSize: 13,
                      fontWeight: 700,
                      padding: "9px 14px",
                      textAlign: "center",
                    }}
                  >
                    {strings.offlineInstallPwaBtn}
                  </button>
                )}
              </div>
            </div>

            {/* SECTION 3.8: XML BACKUP */}
            <div style={sectionStyle}>
              <div style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700 }}>
                {strings.backupSectionTitle}
              </div>
              <div style={{ color: colors.textSubtle, fontSize: 11.5, lineHeight: 1.45 }}>
                {strings.backupSectionDesc}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={onExportBackupXml}
                  style={{
                    flex: 1,
                    borderRadius: 12,
                    backgroundColor: `${colors.accentEmerald}2e`,
                    border: `1px solid ${colors.accentEmerald}`,
                    color: colors.accentEmerald,
                    fontSize: 12.5,
                    fontWeight: 700,
                    padding: "10px 10px",
                  }}
                >
                  {strings.backupExportBtn}
                </button>
                <button
                  onClick={onImportBackupXml}
                  style={{
                    flex: 1,
                    borderRadius: 12,
                    backgroundColor: colors.cardSurface,
                    border: `1px solid ${colors.pillBorder}`,
                    color: colors.textPrimary,
                    fontSize: 12.5,
                    fontWeight: 700,
                    padding: "10px 10px",
                  }}
                >
                  {strings.backupImportBtn}
                </button>
              </div>
            </div>

            <div className="qt-settings-group-title" style={{ color: colors.textSubtle }}>
              {strings.settingsGroupAbout}
            </div>

            {/* SECTION 4: KEEP SCREEN ON */}
            <div
              style={{
                borderRadius: 18,
                backgroundColor: `${colors.accentEmerald}14`,
                border: `1px solid ${colors.accentEmerald}40`,
                padding: 12,
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <span style={{ fontSize: 17 }}>💡</span>
              <div style={{ flex: 1 }}>
                <div style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 700 }}>
                  {strings.keepScreenOnTitle}
                </div>
                <div style={{ color: colors.textSubtle, fontSize: 11 }}>
                  {strings.keepScreenOnDesc}
                </div>
              </div>
              <span style={{ color: colors.accentEmerald, fontSize: 12, fontWeight: 700 }}>
                {strings.enabledBadge}
              </span>
            </div>

            {/* SECTION 4.5: PRIVACY */}
            <a
              href="https://ksa402.github.io/Quran-Tajweed-Android/privacy.html"
              target="_blank"
              rel="noreferrer"
              style={{
                ...sectionStyle,
                textDecoration: "none",
                gap: 6,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 700 }}>
                  🔒 {strings.privacyPolicyTitle}
                </span>
                <span style={{ color: colors.accentEmerald, fontSize: 11.5, fontWeight: 600 }}>
                  {strings.privacyPolicyOpenBtn}
                </span>
              </div>
              <div style={{ color: colors.textSubtle, fontSize: 11.5, lineHeight: 1.45 }}>
                {strings.privacyPolicyDesc}
              </div>
            </a>

            {/* SECTION 5: SUPPORT */}
            <a
              href="https://buymeacoffee.com/ksa402"
              target="_blank"
              rel="noreferrer"
              style={{
                borderRadius: 18,
                backgroundColor: `${colors.accentGold}17`,
                border: `1px solid ${colors.accentGold}59`,
                padding: "12px 14px",
                display: "flex",
                alignItems: "center",
                gap: 12,
                textDecoration: "none",
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: "50%",
                  backgroundColor: `${colors.accentGold}2e`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 16,
                  flexShrink: 0,
                }}
              >
                ☕
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ color: colors.accentGold, fontSize: 13, fontWeight: 700 }}>
                  {strings.buyMeACoffeeTitle}
                </div>
                <div style={{ color: colors.textSubtle, fontSize: 11 }}>
                  {strings.buyMeACoffeeSubtitle}
                </div>
              </div>
              <span style={{ color: colors.accentGold, fontSize: 12, fontWeight: 700 }}>
                {strings.isArabic ? "◀" : "▶"}
              </span>
            </a>
            </div>
          </div>
          <div style={{ width: "100%", maxWidth: 520, margin: "22px auto 0" }}>
            <button
              onClick={onDismiss}
              style={{
                width: "100%",
                height: 48,
                borderRadius: 999,
                backgroundColor: colors.accentEmerald,
                color: colors.isDark ? "#000000" : "#FFFFFF",
                fontSize: 15,
                fontWeight: 700,
              }}
            >
              {strings.saveAndBackButton}
            </button>
          </div>
        </div>
      </div>

      {showTajweedGuide && (
        <TajweedGuideModal
          strings={strings}
          colors={colors}
          onDismiss={() => setShowTajweedGuide(false)}
        />
      )}
    </>
  );
};


const CloudAccountSection: React.FC<{
  strings: AppStrings;
  colors: ThemeColors;
  sectionStyle: React.CSSProperties;
}> = ({ strings, colors, sectionStyle }) => {
  const cloud = useCloudSync();
  useEffect(() => {
    preloadCloud();
  }, []);
  const busy = cloud.status === "signingIn" || cloud.status === "syncing";
  const time = cloud.lastSyncAt
    ? new Date(cloud.lastSyncAt).toLocaleTimeString(strings.isArabic ? "ar" : "en", { hour: "2-digit", minute: "2-digit" })
    : "";
  let statusText = "";
  let statusColor = colors.textSubtle;
  if (cloud.status === "signingIn") statusText = strings.cloudSigningIn;
  else if (cloud.status === "syncing") statusText = strings.cloudSyncing;
  else if (cloud.status === "synced" && time) statusText = strings.cloudSyncedAt(time);
  else if (cloud.status === "error" && cloud.error) {
    statusText = cloud.error === "offline" ? strings.cloudErrorOffline : strings.cloudErrorGeneric(cloud.error);
    statusColor = "#F87171";
  } else if (cloud.status === "signedOut" && cloud.error) {
    statusText = strings.cloudErrorGeneric(cloud.error);
    statusColor = "#F87171";
  }
  const btn = (primary: boolean): React.CSSProperties => ({
    flex: 1,
    borderRadius: 12,
    backgroundColor: primary ? `${colors.accentEmerald}2e` : colors.cardSurface,
    border: `1px solid ${primary ? colors.accentEmerald : colors.pillBorder}`,
    color: primary ? colors.accentEmerald : colors.textPrimary,
    fontSize: 12.5,
    fontWeight: 700,
    padding: "10px 10px",
    opacity: busy ? 0.6 : 1,
  });
  return (
    <div style={sectionStyle}>
      <div style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 700 }}>{strings.cloudSectionTitle}</div>
      {cloud.user ? (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {cloud.user.photoURL ? (
              <img
                src={cloud.user.photoURL}
                alt=""
                referrerPolicy="no-referrer"
                style={{ width: 40, height: 40, borderRadius: "50%", flexShrink: 0 }}
              />
            ) : (
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: "50%",
                  flexShrink: 0,
                  backgroundColor: `${colors.accentEmerald}29`,
                  color: colors.accentEmerald,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 800,
                }}
              >
                {(cloud.user.name || cloud.user.email || "?").charAt(0).toUpperCase()}
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ color: colors.textPrimary, fontSize: 13.5, fontWeight: 700 }}>{cloud.user.name}</div>
              <div style={{ color: colors.textSubtle, fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis" }} dir="ltr">
                {cloud.user.email}
              </div>
            </div>
          </div>
          {statusText && <div style={{ color: statusColor, fontSize: 12, lineHeight: 1.45 }}>{statusText}</div>}
          <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 700 }}>{strings.cloudAutoSync}</div>
              <div style={{ color: colors.textSubtle, fontSize: 11, lineHeight: 1.4 }}>
                {cloud.autoSync ? strings.cloudAutoSyncOn : strings.cloudAutoSyncOff}
              </div>
            </div>
            <input
              type="checkbox"
              checked={cloud.autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              style={{ width: 20, height: 20, accentColor: colors.accentEmerald, flexShrink: 0 }}
            />
          </label>
          <div style={{ color: cloud.pending > 0 ? colors.accentGold : colors.textSubtle, fontSize: 11.5, fontWeight: 600 }}>
            {cloud.pending > 0 ? strings.cloudPending(cloud.pending) : strings.cloudAllSynced}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button disabled={busy} onClick={() => void syncNow()} style={btn(true)}>
              {strings.cloudSyncNowBtn}
            </button>
            <button disabled={busy} onClick={() => void signOutOfCloud()} style={btn(false)}>
              {strings.cloudSignOutBtn}
            </button>
          </div>
          <div style={{ color: colors.textSubtle, fontSize: 11, lineHeight: 1.45 }}>{strings.cloudSignedOutNote}</div>
        </>
      ) : (
        <>
          <div style={{ color: colors.textSubtle, fontSize: 11.5, lineHeight: 1.45 }}>{strings.cloudSectionDesc}</div>
          {statusText && <div style={{ color: statusColor, fontSize: 12 }}>{statusText}</div>}
          <button disabled={busy} onClick={() => void signInWithGoogle()} style={{ ...btn(true), flex: "none", width: "100%", padding: "12px 10px", fontSize: 13.5 }}>
            {strings.cloudSignInBtn}
          </button>
        </>
      )}
    </div>
  );
};

const RadioModeCard: React.FC<{
  selected: boolean;
  title: string;
  desc: string;
  colors: ThemeColors;
  onClick: () => void;
}> = ({ selected, title, desc, colors, onClick }) => (
  <button
    onClick={onClick}
    style={{
      width: "100%",
      borderRadius: 12,
      backgroundColor: selected ? `${colors.accentEmerald}24` : colors.cardSurface,
      border: `${selected ? "1.5px" : "1px"} solid ${
        selected ? colors.accentEmerald : colors.pillBorder
      }`,
      padding: "10px 12px",
      display: "flex",
      alignItems: "center",
      gap: 10,
      textAlign: "start",
    }}
  >
    <span
      style={{
        width: 18,
        height: 18,
        borderRadius: "50%",
        backgroundColor: selected ? colors.accentEmerald : "transparent",
        border: `1.5px solid ${selected ? colors.accentEmerald : `${colors.textSubtle}80`}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      {selected && (
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: "50%",
            backgroundColor: "#FFFFFF",
          }}
        />
      )}
    </span>
    <div>
      <div
        style={{
          color: selected ? colors.accentEmerald : colors.textPrimary,
          fontSize: 13.5,
          fontWeight: 700,
        }}
      >
        {title}
      </div>
      <div style={{ color: colors.textSubtle, fontSize: 11.5 }}>{desc}</div>
    </div>
  </button>
);

const CircleStepBtn: React.FC<{
  label: string;
  colors: ThemeColors;
  onClick: () => void;
}> = ({ label, colors, onClick }) => (
  <button
    onClick={onClick}
    style={{
      width: 34,
      height: 34,
      borderRadius: "50%",
      backgroundColor: colors.cardSurface,
      border: `1px solid ${colors.pillBorder}`,
      color: colors.textPrimary,
      fontSize: 17,
      fontWeight: 700,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    }}
  >
    {label}
  </button>
);

const ToggleRow: React.FC<{
  title: string;
  desc: string;
  checked: boolean;
  disabled: boolean;
  colors: ThemeColors;
  onToggle: () => void;
}> = ({ title, desc, checked, disabled, colors, onToggle }) => (
  <div
    onClick={() => {
      if (!disabled) onToggle();
    }}
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
      cursor: disabled ? "not-allowed" : "pointer",
    }}
  >
    <div style={{ flex: 1 }}>
      <div
        style={{
          color: disabled ? colors.textSubtle : colors.textPrimary,
          fontSize: 13.5,
          fontWeight: 600,
        }}
      >
        {title}
      </div>
      <div style={{ color: colors.textSubtle, fontSize: 11.5, lineHeight: 1.4 }}>{desc}</div>
    </div>
    <div
      role="switch"
      aria-checked={checked}
      className={`qt-switch ${checked ? "checked" : ""} ${disabled ? "disabled" : ""}`}
    >
      <div className="qt-switch-thumb" />
    </div>
  </div>
);

const TajweedGuideModal: React.FC<{
  strings: AppStrings;
  colors: ThemeColors;
  onDismiss: () => void;
}> = ({ strings, colors, onDismiss }) => (
  <div className="qt-modal-backdrop" style={{ zIndex: 120 }} onClick={onDismiss}>
    <div
      dir={strings.isArabic ? "rtl" : "ltr"}
      onClick={(e) => e.stopPropagation()}
      style={{
        width: "100%",
        maxWidth: 480,
        height: "100%",
        maxHeight: "calc(100dvh - 24px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))",
        borderRadius: 24,
        backgroundColor: colors.cardSurface,
        border: `1px solid ${colors.cardBorder}`,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        boxShadow: "0 20px 60px rgba(0,0,0,0.6)",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "14px 20px",
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: `${colors.accentEmerald}29`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 18,
            }}
          >
            🎨
          </div>
          <div>
            <div style={{ color: colors.textPrimary, fontSize: 17, fontWeight: 700 }}>
              {strings.tajweedGuideHeader}
            </div>
            <div style={{ color: colors.textSubtle, fontSize: 11.5 }}>
              {strings.tajweedGuideSubheader}
            </div>
          </div>
        </div>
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
          }}
        >
          ✕
        </button>
      </div>

      <div style={{ height: 1, backgroundColor: colors.cardBorder }} />

      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "12px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {strings.tajweedRules.map((rule, index) => {
          const ruleColor = TAJWEED_RULE_COLORS[index] ?? "#FFFFFF";
          return (
            <div
              key={index}
              style={{
                borderRadius: 14,
                backgroundColor: colors.pillBackground,
                border: `1px solid ${colors.pillBorder}`,
                padding: "10px 12px",
                display: "flex",
                alignItems: "flex-start",
                gap: 10,
              }}
            >
              <span
                style={{
                  marginTop: 2,
                  width: 20,
                  height: 20,
                  borderRadius: "50%",
                  backgroundColor: ruleColor,
                  border: `2px solid ${colors.textPrimary}40`,
                  flexShrink: 0,
                }}
              />
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ color: colors.textPrimary, fontSize: 13.5, fontWeight: 700 }}>
                  {rule.title}
                </div>
                <div style={{ color: ruleColor, fontSize: 11, fontWeight: 600 }}>
                  {rule.subtitle}
                </div>
                <div style={{ color: colors.textSubtle, fontSize: 11.5, lineHeight: 1.45 }}>
                  {rule.description}
                </div>
                <div
                  style={{
                    alignSelf: "flex-start",
                    borderRadius: 6,
                    backgroundColor: `${ruleColor}1f`,
                    color: ruleColor,
                    fontSize: 12,
                    fontWeight: 700,
                    padding: "3px 8px",
                    marginTop: 2,
                  }}
                >
                  {rule.example}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ height: 1, backgroundColor: colors.cardBorder }} />

      <div style={{ padding: "12px 18px", flexShrink: 0 }}>
        <button
          onClick={onDismiss}
          style={{
            width: "100%",
            height: 44,
            borderRadius: 999,
            backgroundColor: colors.accentEmerald,
            color: colors.isDark ? "#000000" : "#FFFFFF",
            fontSize: 14.5,
            fontWeight: 700,
          }}
        >
          {strings.closeGuideButton}
        </button>
      </div>
    </div>
  </div>
);
