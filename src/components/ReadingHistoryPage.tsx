import React, { useMemo, useState } from "react";
import { group } from "../data/readingLog";
import type { HistoryRow } from "../data/readingLog";
import { quranRepo } from "../data/quranRepository";
import type { AppStrings } from "../data/strings";
import type { ThemeColors } from "../data/themes";

/** A clock with a looping arrow: the "reading history" icon. */
export const HistoryIcon: React.FC<{ size?: number }> = ({ size = 22 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l4 2" />
  </svg>
);

interface Props {
  strings: AppStrings;
  colors: ThemeColors;
  /** Changes when another device's data was merged in, so the list reloads. */
  refreshKey: number;
  onOpen: (surahId: number, verse: number) => void;
  onDismiss: () => void;
}

const dayKey = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** The automatic reading history as a full page: every reading session, newest first, grouped by day. */
export const ReadingHistoryPage: React.FC<Props> = ({ strings, colors, refreshKey, onOpen, onDismiss }) => {
  const [version, setVersion] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const locale = strings.isArabic ? "ar" : "en";

  const sessions = useMemo(() => group(quranRepo.getReadingSessions()), [version, refreshKey]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const sourceName = (src: string) => (src === "a" ? strings.sourceAndroid : src === "w" ? strings.sourceWeb : "");
  const timeText = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const today = dayKey(Date.now());
  const yesterday = dayKey(Date.now() - 24 * 3600 * 1000);

  const rows = useMemo(() => {
    let last = "";
    return sessions.map((s: HistoryRow) => {
      const k = dayKey(s.lastMs);
      let header: string | null = null;
      if (k !== last) {
        last = k;
        header =
          k === today
            ? strings.historyToday
            : k === yesterday
              ? strings.historyYesterday
              : new Date(s.lastMs).toLocaleDateString(locale, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
      }
      return { s, header };
    });
  }, [sessions, today, yesterday, strings, locale]);

  const pill: React.CSSProperties = {
    borderRadius: 12,
    border: `1px solid ${colors.pillBorder}`,
    backgroundColor: colors.cardSurface,
    color: colors.textPrimary,
    fontSize: 12.5,
    fontWeight: 700,
    padding: "8px 14px",
  };

  return (
    <div className="qt-settings-page" dir={strings.isArabic ? "rtl" : "ltr"} style={{ backgroundColor: colors.background }}>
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
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ color: colors.textPrimary, fontSize: 19, fontWeight: 800 }}>{strings.historyTitle}</div>
          <div style={{ color: colors.textSubtle, fontSize: 12 }}>{strings.historySubtitle}</div>
        </div>
        {sessions.length > 0 && !confirmClear && (
          <button onClick={() => setConfirmClear(true)} style={{ ...pill, color: colors.textSubtle }}>
            {strings.historyClearAll}
          </button>
        )}
      </div>

      {confirmClear && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 16px",
            backgroundColor: "rgba(248,113,113,0.14)",
            flexWrap: "wrap",
          }}
        >
          <span style={{ color: colors.textPrimary, fontSize: 13, flex: 1, minWidth: 180 }}>{strings.historyClearConfirm}</span>
          <button
            onClick={() => {
              quranRepo.clearReadingLog();
              setConfirmClear(false);
              setVersion((v) => v + 1);
            }}
            style={{ ...pill, backgroundColor: "#F87171", border: "none", color: "#000" }}
          >
            {strings.historyClearYes}
          </button>
          <button onClick={() => setConfirmClear(false)} style={pill}>
            {strings.historyCancel}
          </button>
        </div>
      )}

      <div className="qt-settings-body">
        {sessions.length === 0 ? (
          <div
            style={{
              maxWidth: 420,
              margin: "12vh auto 0",
              textAlign: "center",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 10,
              color: colors.textSubtle,
            }}
          >
            <HistoryIcon size={56} />
            <div style={{ color: colors.textPrimary, fontSize: 16, fontWeight: 700 }}>{strings.historyEmpty}</div>
            <div style={{ fontSize: 12.5, lineHeight: 1.6 }}>{strings.historyEmptyHint}</div>
          </div>
        ) : (
          <div style={{ width: "100%", maxWidth: 720, margin: "0 auto", display: "flex", flexDirection: "column", gap: 8 }}>
            {rows.map(({ s, header }, i) => {
              const surah = quranRepo.surahs.find((x) => x.id === s.surah);
              const name = surah ? strings.surahName(surah) : String(s.surah);
              const range = s.from === s.to ? strings.historyVerse(s.from) : strings.historyVerseRange(s.from, s.to);
              const key = s.ids[0];
              const multi = s.parts.length > 1;
              const open = multi && expanded.has(key);
              const toggle = () => {
                setExpanded((prev) => {
                  const n = new Set(prev);
                  if (n.has(key)) n.delete(key);
                  else n.add(key);
                  return n;
                });
              };
              // Opening a record goes to the last ayah the reader stopped at (for a joined card: in its latest reading).
              const openAtStop = () => onOpen(s.surah, multi ? [...s.parts].sort((a, b) => b.startMs - a.startMs)[0].to : s.to);
              const tags = s.sources.map(sourceName).filter(Boolean).join(" • ");
              const xBtn: React.CSSProperties = { width: 36, height: 36, borderRadius: "50%", color: colors.textSubtle, fontSize: 13, flexShrink: 0 };
              return (
                <React.Fragment key={key}>
                  {header && (
                    <div style={{ color: colors.textSubtle, fontSize: 12, fontWeight: 800, padding: "0 4px", marginTop: i === 0 ? 0 : 10 }}>
                      {header}
                    </div>
                  )}
                  <div
                    style={{
                      borderRadius: 16,
                      backgroundColor: `${colors.pillBackground}8c`,
                      border: `1px solid ${colors.cardBorder}`,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={openAtStop}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") openAtStop();
                      }}
                      className="qt-card-hover"
                      style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 6px 10px 14px", cursor: "pointer" }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ color: colors.textPrimary, fontSize: 15, fontWeight: 700 }}>{strings.surahTitlePrefix(name)}</div>
                        <div style={{ color: colors.accentEmerald, fontSize: 13, fontWeight: 600 }}>{range}</div>
                        {tags && <div style={{ color: colors.textSubtle, fontSize: 11.5 }}>{tags}</div>}
                        {multi && (
                          // A clear chip: this card joins several readings, tap to see each one.
                          <div
                            role="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggle();
                            }}
                            style={{
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              marginTop: 6,
                              borderRadius: 10,
                              backgroundColor: `${colors.accentEmerald}24`,
                              border: `1px solid ${colors.accentEmerald}8c`,
                              color: colors.accentEmerald,
                              fontSize: 12,
                              fontWeight: 700,
                              padding: "4px 10px",
                            }}
                          >
                            <span>{strings.historyParts(s.parts.length)}</span>
                            <span>{open ? "▲" : "▼"}</span>
                          </div>
                        )}
                      </div>
                      <div style={{ color: colors.textSubtle, fontSize: 12, whiteSpace: "nowrap" }}>{timeText(s.lastMs)}</div>
                      <button
                        aria-label={strings.historyDelete}
                        title={strings.historyDelete}
                        onClick={(e) => {
                          e.stopPropagation();
                          s.ids.forEach((id) => quranRepo.deleteReadingSession(id));
                          setVersion((v) => v + 1);
                        }}
                        style={xBtn}
                      >
                        ✕
                      </button>
                    </div>
                    {open &&
                      [...s.parts]
                        .sort((a, b) => b.startMs - a.startMs)
                        .map((part) => (
                          <div
                            key={part.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => onOpen(part.surah, part.to)}
                            className="qt-card-hover"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              padding: "7px 6px 7px 22px",
                              borderTop: `1px solid ${colors.cardBorder}`,
                              cursor: "pointer",
                            }}
                          >
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ color: colors.textPrimary, fontSize: 13, fontWeight: 600 }}>
                                {part.from === part.to ? strings.historyVerse(part.from) : strings.historyVerseRange(part.from, part.to)}
                              </div>
                              {sourceName(part.src) && <div style={{ color: colors.textSubtle, fontSize: 11.5 }}>{sourceName(part.src)}</div>}
                            </div>
                            <div style={{ color: colors.textSubtle, fontSize: 12, whiteSpace: "nowrap" }}>{timeText(part.startMs)}</div>
                            <button
                              aria-label={strings.historyDelete}
                              onClick={(e) => {
                                e.stopPropagation();
                                quranRepo.deleteReadingSession(part.id);
                                setVersion((v) => v + 1);
                              }}
                              style={{ ...xBtn, width: 32, height: 32, fontSize: 12 }}
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
