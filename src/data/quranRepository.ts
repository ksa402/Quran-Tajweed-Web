import { ENGLISH_SURAH_NAMES } from "./strings";
import type { AppLanguageCode } from "./strings";
import type { AppThemeId } from "./themes";
import * as readingLog from "./readingLog";
import type { ReadingSession, BookmarkSync, DevicePos, PendingChanges } from "./readingLog";
import { SRC_WEB } from "./readingLog";

export interface SurahInfo {
  id: number;
  nameArabic: string;
  isMeccan: boolean;
  versesCount: number;
  startPage: number;
  endPage: number;
  iconChar: string;
  headerChar: string;
  normalizedName: string;
}

export interface VerseData {
  surahId: number;
  verseNumber: number;
  page: number;
  juz: number;
  hizb: number;
  words: string[];
  endGlyph: string;
  uthmaniText: string;
  normalizedText: string;
  verseKey: string;
}

export interface BookmarkEntry {
  surahId: number;
  verseNumber: number;
  timestamp: number;
  verseKey: string;
  /** Where it was added: "a" (Android), "w" (web) or "" (unknown). */
  source: string;
}

interface BookmarkRecord extends BookmarkEntry {
  /** A removed bookmark, kept (dated) so that the removal reaches the other devices. */
  deleted: boolean;
}

export interface LastReadPosition {
  surahId: number;
  verseNumber: number;
}

const STORAGE_PREFIX = "quran_tajweed_web_";
const APP_VERSION = "2.10.7";
const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 3600 * 1000;
const BASE_URL = import.meta.env.BASE_URL;

export function normalizeArabic(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    // Strip tashkeel / harakat / Quranic annotation marks / tatweel
    if (
      (code >= 0x0610 && code <= 0x061a) ||
      (code >= 0x064b && code <= 0x065f) ||
      code === 0x0670 ||
      (code >= 0x06d6 && code <= 0x06ed) ||
      code === 0x0640
    ) {
      continue;
    }
    const ch = input[i];
    if (ch === "أ" || ch === "إ" || ch === "آ" || ch === "ٱ") {
      out += "ا";
    } else if (ch === "ؤ") {
      out += "و";
    } else if (ch === "ئ" || ch === "ى") {
      out += "ي";
    } else {
      out += ch;
    }
  }
  return out.toLowerCase().trim();
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

class QuranRepository {
  surahs: SurahInfo[] = [];
  private surahMap = new Map<number, SurahInfo>();
  private versesBySurah = new Map<number, VerseData[]>();
  allVerses: VerseData[] = [];

  // fontId (1..604 = page fonts, 605 = bismillah, 606 = chapter_headers) -> Map<baseCodepoint, Int32Array of packed (layerCp << 8) | colorId>
  private colrLayersByFont: Array<Map<number, Int32Array> | null> = new Array(607).fill(null);

  // Loaded FontFace promises keyed by fontId (1..604, 605=bismillah, 606=chapter_headers)
  private fontPromises = new Map<number, Promise<string>>();
  private loadedFonts = new Set<number>();

  isLoaded = false;
  private loadPromise: Promise<void> | null = null;

  async ensureLoaded(): Promise<void> {
    if (this.isLoaded) return;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = (async () => {
      const [surahsText, versesText, colrBuf] = await Promise.all([
        fetch(`${BASE_URL}assets/data/surahs.tsv`).then((r) => r.text()),
        fetch(`${BASE_URL}assets/data/verses.tsv`).then((r) => r.text()),
        fetch(`${BASE_URL}assets/data/colr_layers.bin`).then((r) => r.arrayBuffer()),
      ]);
      this.parseSurahs(surahsText);
      this.parseVerses(versesText);
      this.parseColrLayers(colrBuf);

      // Load UI fonts (surah_icons, uthmani, bismillah, chapter_headers) in parallel
      await Promise.all([
        this.loadNamedFont("QuranUthmani", `${BASE_URL}assets/fonts/uthmani.ttf`),
        this.loadNamedFont("QuranSurahIcons", `${BASE_URL}assets/fonts/surah_icons.ttf`),
        this.ensureFontLoaded(605),
        this.ensureFontLoaded(606),
      ]);

      this.isLoaded = true;
    })();
    return this.loadPromise;
  }

  private async loadNamedFont(family: string, url: string): Promise<void> {
    try {
      const face = new FontFace(family, `url(${url})`);
      const loaded = await face.load();
      document.fonts.add(loaded);
    } catch (err) {
      console.warn(`Failed to load font ${family}:`, err);
    }
  }

  getFontFamilyForId(fontId: number): string {
    if (fontId === 605) return "QuranBismillah";
    if (fontId === 606) return "QuranChapterHeaders";
    const p = Math.max(1, Math.min(604, fontId));
    return `QuranPage${String(p).padStart(3, "0")}`;
  }

  isFontLoaded(fontId: number): boolean {
    return this.loadedFonts.has(fontId);
  }

  ensureFontLoaded(fontId: number): Promise<string> {
    const family = this.getFontFamilyForId(fontId);
    if (this.loadedFonts.has(fontId)) {
      return Promise.resolve(family);
    }
    const existing = this.fontPromises.get(fontId);
    if (existing) return existing;

    const url =
      fontId === 605
        ? `${BASE_URL}assets/fonts/bismillah.ttf`
        : fontId === 606
          ? `${BASE_URL}assets/fonts/chapter_headers.ttf`
          : `${BASE_URL}assets/fonts/pages/p${String(Math.max(1, Math.min(604, fontId))).padStart(3, "0")}.ttf`;

    const promise = (async () => {
      const face = new FontFace(family, `url(${url})`);
      const loaded = await face.load();
      document.fonts.add(loaded);
      this.loadedFonts.add(fontId);
      return family;
    })();
    this.fontPromises.set(fontId, promise);
    return promise;
  }

  async ensureFontsForVerses(verses: VerseData[]): Promise<void> {
    const pages = new Set<number>();
    for (const v of verses) {
      if (!this.loadedFonts.has(v.page)) {
        pages.add(v.page);
      }
    }
    const pageList = Array.from(pages);
    if (pageList.length === 0) return;
    const batchSize = 8;
    for (let i = 0; i < pageList.length; i += batchSize) {
      const batch = pageList.slice(i, i + batchSize);
      await Promise.all(batch.map((p) => this.ensureFontLoaded(p)));
    }
  }

  async ensureFontsForSurah(surahId: number): Promise<void> {
    return this.ensureFontsForVerses(this.getVersesForSurah(surahId));
  }

  private parseSurahs(text: string): void {
    this.surahs = [];
    this.surahMap.clear();
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      const parts = line.split("\t");
      if (parts.length < 8) continue;
      const id = parseInt(parts[0], 10);
      const nameArabic = parts[1];
      const isMeccan = parseInt(parts[2], 10) === 1;
      const versesCount = parseInt(parts[3], 10);
      const startPage = parseInt(parts[4], 10);
      const endPage = parseInt(parts[5], 10);
      const iconChar = parts[6];
      const headerChar = parts[7];
      const info: SurahInfo = {
        id,
        nameArabic,
        isMeccan,
        versesCount,
        startPage,
        endPage,
        iconChar,
        headerChar,
        normalizedName: normalizeArabic(`سورة ${nameArabic}`),
      };
      this.surahs.push(info);
      this.surahMap.set(id, info);
    }
  }

  private parseVerses(text: string): void {
    this.versesBySurah.clear();
    this.allVerses = [];
    for (let i = 1; i <= 114; i++) {
      this.versesBySurah.set(i, []);
    }
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      const parts = line.split("\t");
      if (parts.length < 8) continue;
      const surahId = parseInt(parts[0], 10);
      const verseNumber = parseInt(parts[1], 10);
      const page = parseInt(parts[2], 10);
      const juz = parseInt(parts[3], 10);
      const hizb = parseInt(parts[4], 10);
      const words = parts[5] ? parts[5].split("|") : [];
      const endGlyph = parts[6];
      const uthmaniText = parts[7];
      const verse: VerseData = {
        surahId,
        verseNumber,
        page,
        juz,
        hizb,
        words,
        endGlyph,
        uthmaniText,
        normalizedText: normalizeArabic(uthmaniText),
        verseKey: `${surahId}:${verseNumber}`,
      };
      this.versesBySurah.get(surahId)?.push(verse);
      this.allVerses.push(verse);
    }
  }

  private parseColrLayers(buffer: ArrayBuffer): void {
    const view = new DataView(buffer);
    let offset = 0;
    const numFonts = view.getUint16(offset, true);
    offset += 2;
    for (let f = 0; f < numFonts; f++) {
      const fontId = view.getUint16(offset, true);
      offset += 2;
      const numGlyphs = view.getUint16(offset, true);
      offset += 2;
      const map = new Map<number, Int32Array>();
      for (let g = 0; g < numGlyphs; g++) {
        const baseCp = view.getUint16(offset, true);
        offset += 2;
        const numLayers = view.getUint8(offset);
        offset += 1;
        const packed = new Int32Array(numLayers);
        for (let l = 0; l < numLayers; l++) {
          const layerCp = view.getUint16(offset, true);
          offset += 2;
          const colorId = view.getUint8(offset);
          offset += 1;
          packed[l] = (layerCp << 8) | colorId;
        }
        map.set(baseCp, packed);
      }
      if (fontId >= 0 && fontId < this.colrLayersByFont.length) {
        this.colrLayersByFont[fontId] = map;
      }
    }
  }

  getSurah(surahId: number): SurahInfo {
    return this.surahMap.get(surahId) ?? this.surahs[0];
  }

  getVersesForSurah(surahId: number): VerseData[] {
    return this.versesBySurah.get(surahId) ?? [];
  }

  getColrLayers(fontId: number, baseCodepoint: number): Int32Array | null {
    if (fontId < 0 || fontId >= this.colrLayersByFont.length) return null;
    return this.colrLayersByFont[fontId]?.get(baseCodepoint) ?? null;
  }

  getBismillahText(surahId: number): string {
    if (surahId === 2) return "\uFC9A\uFC9B\uFC9E\uFCA4";
    if (surahId === 95 || surahId === 97) return "\uFB57\uFCAB\uFCAE\uFCB4";
    return "\uFCAA\uFCAB\uFCAE\uFCB4";
  }

  searchSurahs(query: string): SurahInfo[] {
    const trimmed = query.trim();
    if (!trimmed) return this.surahs;
    const norm = normalizeArabic(trimmed);
    const lower = trimmed.toLowerCase();
    const numQuery = /^\d+$/.test(trimmed) ? parseInt(trimmed, 10) : null;
    return this.surahs.filter((s) => {
      const enName = (ENGLISH_SURAH_NAMES[s.id - 1] ?? "").toLowerCase();
      return (
        (numQuery !== null && (s.id === numQuery || (numQuery >= s.startPage && numQuery <= s.endPage))) ||
        s.normalizedName.includes(norm) ||
        s.nameArabic.includes(trimmed) ||
        enName.includes(lower)
      );
    });
  }

  searchVerses(query: string, limit = 150): VerseData[] {
    const trimmed = query.trim();
    if (!trimmed) return [];

    // Convert Arabic-Indic digits to Western digits for key search like ٢:٢٥٥
    const asciiDigits = trimmed.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    const keyMatch = /^(\d{1,3})\s*[:/\s]\s*(\d{1,3})$/.exec(asciiDigits);
    if (keyMatch) {
      const sid = parseInt(keyMatch[1], 10);
      const vid = parseInt(keyMatch[2], 10);
      const found = this.versesBySurah.get(sid)?.find((v) => v.verseNumber === vid);
      if (found) return [found];
    }

    const norm = normalizeArabic(trimmed);
    if (!norm) return [];

    const results: VerseData[] = [];
    for (const v of this.allVerses) {
      if (v.normalizedText.includes(norm) || v.uthmaniText.includes(trimmed)) {
        results.push(v);
        if (results.length >= limit) break;
      }
    }
    return results;
  }

  // --- Persistence via localStorage ---
  private getItem(key: string): string | null {
    try {
      return localStorage.getItem(STORAGE_PREFIX + key);
    } catch {
      return null;
    }
  }

  private setItem(key: string, value: string): void {
    try {
      localStorage.setItem(STORAGE_PREFIX + key, value);
    } catch {
      // ignore quota errors
    }
  }

  getAppLanguage(): AppLanguageCode {
    const v = this.getItem("app_language");
    if (v === "ar" || v === "en" || v === "system") return v;
    return "system";
  }

  saveAppLanguage(lang: AppLanguageCode): void {
    this.setItem("app_language", lang);
  }

  getAppTheme(): AppThemeId {
    const v = this.getItem("app_theme");
    if (v === "oled" || v === "dark" || v === "sepia" || v === "light") return v;
    return "oled";
  }

  saveAppTheme(theme: AppThemeId): void {
    this.setItem("app_theme", theme);
  }

  isTajweedEnabled(): boolean {
    const v = this.getItem("tajweed_enabled");
    return v === null ? true : v === "true";
  }

  saveTajweedEnabled(enabled: boolean): void {
    this.setItem("tajweed_enabled", String(enabled));
  }

  getFontSizeSp(): number {
    const v = parseFloat(this.getItem("font_size_sp") ?? "30");
    return Number.isFinite(v) ? Math.max(18, Math.min(120, v)) : 30;
  }

  saveFontSizeSp(size: number): void {
    this.setItem("font_size_sp", String(Math.max(18, Math.min(120, size))));
  }

  getAutoScrollSpeed(): number {
    const v = parseFloat(this.getItem("auto_scroll_speed") ?? "1.5");
    return Number.isFinite(v) ? Math.max(0.25, Math.min(8.0, v)) : 1.5;
  }

  saveAutoScrollSpeed(speed: number): void {
    this.setItem("auto_scroll_speed", String(Math.max(0.25, Math.min(8.0, speed))));
  }

  isVoiceFollowEnabled(): boolean {
    return this.getItem("voice_follow_enabled") === "true";
  }

  saveVoiceFollowEnabled(enabled: boolean): void {
    this.setItem("voice_follow_enabled", String(enabled));
  }

  isVoiceMistakesEnabled(): boolean {
    return this.getItem("voice_mistakes_enabled") === "true";
  }

  saveVoiceMistakesEnabled(enabled: boolean): void {
    this.setItem("voice_mistakes_enabled", String(enabled));
  }

  getVoiceHighlightOpacity(): number {
    const v = parseFloat(this.getItem("voice_highlight_opacity") ?? "0.40");
    return Number.isFinite(v) ? Math.max(0.15, Math.min(1.0, v)) : 0.4;
  }

  saveVoiceHighlightOpacity(opacity: number): void {
    this.setItem("voice_highlight_opacity", String(Math.max(0.15, Math.min(1.0, opacity))));
  }

  /** While following the voice: when the reader reaches the last words of the surah, open the next surah (on by default). */
  isAutoNextSurahEnabled(): boolean {
    return this.getItem("voice_auto_next_surah") !== "false";
  }

  saveAutoNextSurahEnabled(enabled: boolean): void {
    this.setItem("voice_auto_next_surah", enabled ? "true" : "false");
  }

  isVoiceVibrateEnabled(): boolean {
    return this.getItem("voice_vibrate_enabled") === "true";
  }

  saveVoiceVibrateEnabled(enabled: boolean): void {
    this.setItem("voice_vibrate_enabled", String(enabled));
  }

  getVoiceVibrateStrength(): number {
    const v = parseFloat(this.getItem("voice_vibrate_strength") ?? "0.65");
    return Number.isFinite(v) ? Math.max(0.15, Math.min(1.0, v)) : 0.65;
  }

  saveVoiceVibrateStrength(strength: number): void {
    this.setItem("voice_vibrate_strength", String(Math.max(0.15, Math.min(1.0, strength))));
  }

  getLastReadPosition(): LastReadPosition | null {
    const sid = parseInt(this.getItem("last_surah_id") ?? "0", 10);
    const vid = parseInt(this.getItem("last_verse_num") ?? "1", 10);
    if (sid < 1 || sid > 114) return null;
    return { surahId: sid, verseNumber: Math.max(1, vid) };
  }

  /** When the last-read position was last changed (ms). 1 for positions saved before sync existed: any real change wins. */
  private getLastReadTs(): number {
    const t = parseInt(this.getItem("last_read_ts") ?? "", 10);
    if (Number.isFinite(t) && t > 0) return t;
    return this.getLastReadPosition() ? 1 : 0;
  }

  saveLastReadPosition(surahId: number, verseNumber: number): void {
    if (surahId < 1 || surahId > 114) return;
    this.writeLastRead(surahId, verseNumber, Date.now());
    this.markDirty("d");
    this.notifyLocalChange();
  }

  /** The other device's (the Android app's) last position, as last seen in the cloud. */
  getOtherLastRead(): { surahId: number; verseNumber: number; ts: number } | null {
    const p = (this.getItem("other_last_read") ?? "").split(",").map((x) => parseInt(x, 10));
    if (p.length === 3 && p[0] >= 1 && p[0] <= 114 && p[1] >= 1 && Number.isFinite(p[2])) return { surahId: p[0], verseNumber: p[1], ts: p[2] };
    return null;
  }

  private saveOtherLastRead(surahId: number, verseNumber: number, ts: number): void {
    this.setItem("other_last_read", `${surahId},${verseNumber},${ts}`);
  }

  private writeLastRead(surahId: number, verseNumber: number, ts: number): void {
    this.setItem("last_surah_id", String(surahId));
    this.setItem("last_verse_num", String(Math.max(1, verseNumber)));
    this.setItem("last_read_ts", String(ts));
  }

  // --- Bookmarks (a removed bookmark stays as a dated tombstone so the removal syncs too) ---
  private readBookmarkRecords(): BookmarkRecord[] {
    const raw = this.getItem("bookmarks_v2") ?? "";
    if (!raw.trim()) return [];
    const list: BookmarkRecord[] = [];
    for (const token of raw.split(";")) {
      const p = token.split(",");
      if (p.length >= 3) {
        const s = parseInt(p[0], 10);
        const v = parseInt(p[1], 10);
        const t = parseInt(p[2], 10);
        if (s >= 1 && s <= 114 && v >= 1 && Number.isFinite(t)) {
          list.push({ surahId: s, verseNumber: v, timestamp: t, verseKey: `${s}:${v}`, deleted: p[3] === "1", source: p[4] ?? "" });
        }
      }
    }
    return list;
  }

  private writeBookmarkRecords(list: BookmarkRecord[]): void {
    const cutoff = Date.now() - TOMBSTONE_MAX_AGE_MS;
    const serialized = list
      .filter((b) => !b.deleted || b.timestamp > cutoff)
      .sort((a, b) => b.timestamp - a.timestamp)
      .map((b) => `${b.surahId},${b.verseNumber},${b.timestamp},${b.deleted ? 1 : 0},${b.source}`)
      .join(";");
    this.setItem("bookmarks_v2", serialized);
  }

  getBookmarks(): BookmarkEntry[] {
    return this.readBookmarkRecords()
      .filter((b) => !b.deleted)
      .map(({ deleted: _deleted, ...entry }) => entry)
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  toggleBookmark(surahId: number, verseNumber: number): boolean {
    const all = this.readBookmarkRecords();
    const key = `${surahId}:${verseNumber}`;
    const existing = all.find((b) => b.verseKey === key);
    const wasLive = !!existing && !existing.deleted;
    const rest = all.filter((b) => b.verseKey !== key);
    rest.push({ surahId, verseNumber, timestamp: Date.now(), verseKey: key, deleted: wasLive, source: SRC_WEB });
    this.writeBookmarkRecords(rest);
    this.markDirty(`b:${surahId}_${verseNumber}`);
    this.notifyLocalChange();
    return !wasLive;
  }

  removeBookmark(surahId: number, verseNumber: number): void {
    const key = `${surahId}:${verseNumber}`;
    const all = this.readBookmarkRecords();
    if (!all.some((b) => b.verseKey === key && !b.deleted)) return;
    const rest = all.filter((b) => b.verseKey !== key);
    rest.push({ surahId, verseNumber, timestamp: Date.now(), verseKey: key, deleted: true, source: SRC_WEB });
    this.writeBookmarkRecords(rest);
    this.markDirty(`b:${surahId}_${verseNumber}`);
    this.notifyLocalChange();
  }

  // --- Automatic reading history (see readingLog.ts) ---
  private readingLogCache: ReadingSession[] | null = null;
  /** The session this page is extending (null until the first verse is credited). */
  private activeReadingSessionId: string | null = null;

  private readReadingLog(): ReadingSession[] {
    if (this.readingLogCache) return this.readingLogCache;
    const raw = this.getItem("reading_log_v1") ?? "";
    const list: ReadingSession[] = [];
    if (raw.trim()) {
      for (const token of raw.split(";")) {
        const p = token.split(",");
        if (p.length >= 6) {
          const surah = parseInt(p[1], 10), from = parseInt(p[2], 10), to = parseInt(p[3], 10);
          const startMs = parseInt(p[4], 10), endMs = parseInt(p[5], 10);
          if (p[0] && surah >= 1 && surah <= 114 && from >= 1 && to >= from && Number.isFinite(startMs) && Number.isFinite(endMs)) {
            list.push({ id: p[0], surah, from, to, startMs, endMs, deleted: p[6] === "1", src: p[7] ?? "" });
          }
        }
      }
    }
    this.readingLogCache = list;
    return list;
  }

  private writeReadingLog(list: ReadingSession[]): void {
    this.readingLogCache = list;
    this.setItem(
      "reading_log_v1",
      list.map((r) => `${r.id},${r.surah},${r.from},${r.to},${r.startMs},${r.endMs},${r.deleted ? 1 : 0},${r.src}`).join(";")
    );
  }

  /** The reading history, newest first. */
  getReadingSessions(): ReadingSession[] {
    return readingLog.live(this.readReadingLog());
  }

  /** `verse` of `surahId` was read (it stayed in front of the reader long enough). `startHint`: the topmost verse on screen. */
  recordReading(surahId: number, verse: number, startHint: number | null = null): void {
    if (surahId < 1 || surahId > 114 || verse < 1) return;
    const now = Date.now();
    const r = readingLog.credit(
      this.readReadingLog(),
      this.activeReadingSessionId,
      surahId,
      verse,
      now,
      () => now.toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, "0"),
      startHint,
      SRC_WEB
    );
    this.activeReadingSessionId = r.id;
    this.writeReadingLog(readingLog.prune(r.list, now));
    this.markDirty(`s:${r.id}`);
    this.notifyLocalChange();
  }

  deleteReadingSession(id: string): void {
    this.writeReadingLog(readingLog.remove(this.readReadingLog(), id, Date.now()));
    if (this.activeReadingSessionId === id) this.activeReadingSessionId = null;
    this.markDirty(`s:${id}`);
    this.notifyLocalChange();
  }

  clearReadingLog(): void {
    const before = this.readReadingLog();
    this.writeReadingLog(readingLog.clearAll(before, Date.now()));
    this.activeReadingSessionId = null;
    before.forEach((r) => this.markDirty(`s:${r.id}`));
    this.notifyLocalChange();
  }

  // --- Bookmark merge (order independent): live copies newer than the latest removal survive, the oldest keeps the add time ---
  private resolveBookmarks(all: BookmarkRecord[]): BookmarkRecord[] {
    const groups = new Map<string, BookmarkRecord[]>();
    for (const b of all) {
      const l = groups.get(b.verseKey);
      if (l) l.push(b);
      else groups.set(b.verseKey, [b]);
    }
    const cutoff = Date.now() - TOMBSTONE_MAX_AGE_MS;
    const out: BookmarkRecord[] = [];
    for (const list of groups.values()) {
      const removals = list.filter((b) => b.deleted);
      const lastRemoval = removals.length ? Math.max(...removals.map((b) => b.timestamp)) : -1;
      const alive = list.filter((b) => !b.deleted && b.timestamp > lastRemoval);
      if (alive.length) out.push(alive.reduce((x, y) => (y.timestamp < x.timestamp ? y : x)));
      else if (removals.length) {
        const t = removals.reduce((x, y) => (y.timestamp > x.timestamp ? y : x));
        if (t.timestamp > cutoff) out.push(t);
      }
    }
    return out;
  }

  // --- Delta sync with the cloud: one record per reading / bookmark / device position; only changes travel ---
  private dirty: Set<string> | null = null;
  private pendingListeners = new Set<() => void>();

  private loadDirty(): Set<string> {
    if (!this.dirty) this.dirty = new Set((this.getItem("sync_dirty") ?? "").split(";").filter(Boolean));
    return this.dirty;
  }
  private saveDirty(): void {
    this.setItem("sync_dirty", Array.from(this.loadDirty()).join(";"));
  }
  private markDirty(token: string): void {
    const d = this.loadDirty();
    if (!d.has(token)) {
      d.add(token);
      this.saveDirty();
    }
  }

  isAutoSyncEnabled(): boolean {
    return this.getItem("cloud_auto_sync") !== "0";
  }
  setAutoSyncEnabled(enabled: boolean): void {
    this.setItem("cloud_auto_sync", enabled ? "1" : "0");
  }
  /** Cloud time (as "seconds.nanos" in one string) of the newest change already pulled. */
  getSyncCursor(): { seconds: number; nanos: number } {
    const p = (this.getItem("sync_cursor") ?? "0.0").split(".");
    return { seconds: parseInt(p[0], 10) || 0, nanos: parseInt(p[1] ?? "0", 10) || 0 };
  }
  setSyncCursor(seconds: number, nanos: number): void {
    this.setItem("sync_cursor", `${seconds}.${nanos}`);
  }
  getPendingCount(): number {
    return this.loadDirty().size;
  }
  /** Everything on this device is sent once (data from before delta sync, or imported from the old cloud copy). */
  markEverythingDirty(): void {
    const d = this.loadDirty();
    this.readReadingLog().forEach((r) => d.add(`s:${r.id}`));
    this.readBookmarkRecords().forEach((b) => d.add(`b:${b.surahId}_${b.verseNumber}`));
    if (this.getLastReadPosition()) d.add("d");
    this.saveDirty();
    this.pendingListeners.forEach((cb) => cb());
  }
  isLegacyMigrated(uid: string): boolean { return this.getItem(`legacy_migrated_${uid}`) === "1"; }
  setLegacyMigrated(uid: string): void { this.setItem(`legacy_migrated_${uid}`, "1"); }
  isDeltaInitialized(): boolean { return this.getItem("delta_init") === "1"; }
  setDeltaInitialized(): void { this.setItem("delta_init", "1"); }

  getPendingChanges(): PendingChanges {
    const d = this.loadDirty();
    const sessions = this.readReadingLog().filter((r) => d.has(`s:${r.id}`));
    const bookmarks: BookmarkSync[] = this.readBookmarkRecords()
      .filter((b) => d.has(`b:${b.surahId}_${b.verseNumber}`))
      .map((b) => ({ surah: b.surahId, verse: b.verseNumber, ts: b.timestamp, deleted: b.deleted, src: b.source }));
    const pos = this.getLastReadPosition();
    const device: DevicePos | null = d.has("d") && pos ? { src: SRC_WEB, surah: pos.surahId, verse: pos.verseNumber, ts: this.getLastReadTs() } : null;
    return { sessions, bookmarks, device };
  }

  /** These were stored in the cloud: they are no longer pending (unless they changed again meanwhile). */
  markPushed(p: PendingChanges): void {
    const d = this.loadDirty();
    const sess = new Map(this.readReadingLog().map((r) => [r.id, r]));
    for (const r of p.sessions) {
      const cur = sess.get(r.id);
      if (cur && readingLog.signature([cur]) === readingLog.signature([r])) d.delete(`s:${r.id}`);
    }
    const bms = new Map(this.readBookmarkRecords().map((b) => [`${b.surahId}_${b.verseNumber}`, b]));
    for (const b of p.bookmarks) {
      const cur = bms.get(`${b.surah}_${b.verse}`);
      if (cur && cur.timestamp === b.ts && cur.deleted === b.deleted && cur.source === b.src) d.delete(`b:${b.surah}_${b.verse}`);
    }
    if (p.device) {
      const pos = this.getLastReadPosition();
      if (pos && pos.surahId === p.device.surah && pos.verseNumber === p.device.verse && this.getLastReadTs() === p.device.ts) d.delete("d");
    }
    this.saveDirty();
    this.pendingListeners.forEach((cb) => cb());
  }

  /** Merges what was pulled from the cloud into this device. Returns whether anything on this device changed. */
  applyPulled(sessions: ReadingSession[], bookmarks: BookmarkSync[], devices: DevicePos[]): boolean {
    const now = Date.now();
    let changed = false;
    if (sessions.length) {
      const local = this.readReadingLog();
      const merged = readingLog.merge(local, sessions, now);
      if (readingLog.signature(merged) !== readingLog.signature(readingLog.prune(local, now))) {
        this.writeReadingLog(merged);
        changed = true;
      }
      const byId = new Map(merged.map((r) => [r.id, r]));
      for (const r of sessions) {
        const m = byId.get(r.id);
        if (m && readingLog.signature([m]) !== readingLog.signature([r])) this.markDirty(`s:${r.id}`);
      }
    }
    if (bookmarks.length) {
      const local = this.readBookmarkRecords();
      const remote: BookmarkRecord[] = bookmarks.map((b) => ({ surahId: b.surah, verseNumber: b.verse, timestamp: b.ts, verseKey: `${b.surah}:${b.verse}`, deleted: b.deleted, source: b.src }));
      const resolved = this.resolveBookmarks([...local, ...remote]);
      const sig = (l: BookmarkRecord[]) => l.map((b) => `${b.verseKey}|${b.timestamp}|${b.deleted ? 1 : 0}|${b.source}`).sort().join(";");
      if (sig(resolved) !== sig(local)) {
        this.writeBookmarkRecords(resolved);
        changed = true;
      }
      const byKey = new Map(resolved.map((b) => [b.verseKey, b]));
      for (const r of remote) {
        const m = byKey.get(r.verseKey);
        if (m && sig([m]) !== sig([r])) this.markDirty(`b:${r.surahId}_${r.verseNumber}`);
      }
    }
    for (const d of devices) {
      if (d.surah < 1 || d.surah > 114 || d.verse < 1) continue;
      if (d.src === SRC_WEB) {
        const localTs = this.getLastReadTs();
        if (d.ts > localTs) {
          this.writeLastRead(d.surah, d.verse, d.ts);
          changed = true;
        } else if (d.ts < localTs) this.markDirty("d");
      } else {
        const cur = this.getOtherLastRead();
        if (!cur || d.ts > cur.ts) {
          this.saveOtherLastRead(d.surah, d.verse, d.ts);
          changed = true;
        }
      }
    }
    if (changed) this.remoteAppliedListeners.forEach((cb) => cb());
    return changed;
  }

  onPendingChange(cb: () => void): () => void {
    this.pendingListeners.add(cb);
    return () => this.pendingListeners.delete(cb);
  }

  // --- Change notifications (cloud sync) ---
  private localChangeListeners = new Set<() => void>();
  private remoteAppliedListeners = new Set<() => void>();

  /** Called after the user changes the last-read position or a bookmark on this device. */
  onLocalChange(cb: () => void): () => void {
    this.localChangeListeners.add(cb);
    return () => this.localChangeListeners.delete(cb);
  }

  /** Called after data from another device was merged into this one. */
  onRemoteApplied(cb: () => void): () => void {
    this.remoteAppliedListeners.add(cb);
    return () => this.remoteAppliedListeners.delete(cb);
  }

  private notifyLocalChange(): void {
    this.localChangeListeners.forEach((cb) => cb());
    this.pendingListeners.forEach((cb) => cb());
  }

  generateBackupFileName(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    return `Quran-Tajweed_${stamp}.xml`;
  }

  /** The backup XML. `forCloud` adds removed-bookmark tombstones, which the cloud copy needs to sync removals. */
  private buildXml(appVersion: string, forCloud: boolean): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const exportedAt = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const lastRead = this.getLastReadPosition();
    const records = this.readBookmarkRecords()
      .filter((b) => forCloud || !b.deleted)
      .sort((a, b) => b.timestamp - a.timestamp);
    const live = records.filter((b) => !b.deleted).length;

    const lines: string[] = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<quran_tajweed_backup app="Quran Tajweed" appArabic="القرآن الكريم بالتجويد الملون" package="com.qurantajweed.app" version="${escapeXmlAttr(appVersion)}" format="2" exportedAt="${escapeXmlAttr(exportedAt)}">`,
    ];

    if (lastRead) {
      const sName = this.surahMap.get(lastRead.surahId)?.nameArabic ?? "";
      lines.push(
        `  <lastRead surah="${lastRead.surahId}" surahName="${escapeXmlAttr(sName)}" verse="${lastRead.verseNumber}" updatedAt="${this.getLastReadTs()}" src="${SRC_WEB}" />`
      );
    }

    lines.push(`  <bookmarks count="${live}">`);
    for (const bm of records) {
      const sName = this.surahMap.get(bm.surahId)?.nameArabic ?? "";
      lines.push(
        `    <bookmark surah="${bm.surahId}" surahName="${escapeXmlAttr(sName)}" verse="${bm.verseNumber}" timestamp="${bm.timestamp}"${bm.deleted ? ' deleted="1"' : ""}${bm.source ? ` o="${bm.source}"` : ""} />`
      );
    }
    lines.push(`  </bookmarks>`);
    const sessions = this.readReadingLog()
      .filter((r) => forCloud || !r.deleted)
      .sort((a, b) => b.startMs - a.startMs);
    lines.push(`  <readingLog count="${sessions.filter((r) => !r.deleted).length}">`);
    for (const r of sessions) {
      lines.push(
        `    <s i="${escapeXmlAttr(r.id)}" r="${r.surah}" f="${r.from}" t="${r.to}" a="${r.startMs}" e="${r.endMs}"${r.deleted ? ' d="1"' : ""}${r.src ? ` o="${r.src}"` : ""} />`
      );
    }
    lines.push(`  </readingLog>`);
    lines.push(`</quran_tajweed_backup>\n`);
    return lines.join("\n");
  }

  exportReadingHistoryXml(appVersion = APP_VERSION): string {
    return this.buildXml(appVersion, false);
  }

  /** The XML kept in the user's cloud copy. */
  exportCloudXml(): string {
    return this.buildXml(APP_VERSION, true);
  }

  private parseBackupXml(xmlContent: string): { lastRead: (LastReadPosition & { ts: number; src: string }) | null; bookmarks: BookmarkRecord[]; sessions: ReadingSession[] } {
    const doc = new DOMParser().parseFromString(xmlContent, "application/xml");
    if (doc.querySelector("parsererror")) {
      throw new Error("Invalid XML");
    }
    let lastRead: (LastReadPosition & { ts: number; src: string }) | null = null;
    const lastReadEl = doc.querySelector("lastRead");
    if (lastReadEl) {
      const s = parseInt(lastReadEl.getAttribute("surah") ?? "", 10);
      const v = parseInt(lastReadEl.getAttribute("verse") ?? "", 10);
      const ts = parseInt(lastReadEl.getAttribute("updatedAt") ?? "", 10);
      if (s >= 1 && s <= 114 && v >= 1) {
        lastRead = { surahId: s, verseNumber: v, ts: Number.isFinite(ts) && ts > 0 ? ts : 1, src: lastReadEl.getAttribute("src") ?? "" };
      }
    }
    const bookmarks: BookmarkRecord[] = [];
    doc.querySelectorAll("bookmark").forEach((el) => {
      const s = parseInt(el.getAttribute("surah") ?? "", 10);
      const v = parseInt(el.getAttribute("verse") ?? "", 10);
      const ts = parseInt(el.getAttribute("timestamp") ?? "", 10) || Date.now();
      if (s >= 1 && s <= 114 && v >= 1) {
        bookmarks.push({ surahId: s, verseNumber: v, timestamp: ts, verseKey: `${s}:${v}`, deleted: el.getAttribute("deleted") === "1", source: el.getAttribute("o") ?? "" });
      }
    });
    const sessions: ReadingSession[] = [];
    doc.querySelectorAll("readingLog s").forEach((el) => {
      const id = el.getAttribute("i") ?? "";
      const surah = parseInt(el.getAttribute("r") ?? "", 10);
      const from = parseInt(el.getAttribute("f") ?? "", 10);
      const to = parseInt(el.getAttribute("t") ?? "", 10);
      const startMs = parseInt(el.getAttribute("a") ?? "", 10);
      const endMs = parseInt(el.getAttribute("e") ?? "", 10);
      if (id && surah >= 1 && surah <= 114 && from >= 1 && to >= from && Number.isFinite(startMs) && Number.isFinite(endMs)) {
        sessions.push({ id, surah, from, to, startMs, endMs, deleted: el.getAttribute("d") === "1", src: el.getAttribute("o") ?? "" });
      }
    });
    return { lastRead, bookmarks, sessions };
  }

  /** Restore from a backup file: its last-read position and bookmarks are added to what this device has. */
  importReadingHistoryXml(xmlContent: string): { lastRead: LastReadPosition | null; bookmarkCount: number } {
    const parsed = this.parseBackupXml(xmlContent);
    const imported = parsed.bookmarks.filter((b) => !b.deleted);
    if (parsed.lastRead) {
      this.writeLastRead(parsed.lastRead.surahId, parsed.lastRead.verseNumber, Date.now());
    }
    if (imported.length > 0) {
      const merged = new Map<string, BookmarkRecord>();
      for (const bm of this.readBookmarkRecords()) merged.set(bm.verseKey, bm);
      const now = Date.now();
      for (const bm of imported) {
        // A bookmark removed after the backup was made is brought back by restoring it.
        const removed = merged.get(bm.verseKey);
        const stamp = removed && removed.deleted && removed.timestamp >= bm.timestamp ? now : bm.timestamp;
        merged.set(bm.verseKey, { ...bm, timestamp: stamp, deleted: false });
      }
      this.writeBookmarkRecords(Array.from(merged.values()));
    }
    const importedSessions = parsed.sessions.filter((r) => !r.deleted);
    if (importedSessions.length > 0) {
      this.writeReadingLog(readingLog.merge(this.readReadingLog(), importedSessions, Date.now()));
    }
    this.notifyLocalChange();
    return {
      lastRead: parsed.lastRead ? { surahId: parsed.lastRead.surahId, verseNumber: parsed.lastRead.verseNumber } : null,
      bookmarkCount: imported.length,
    };
  }

  /**
   * Merges the cloud copy into this device (the newest change to each bookmark / the last-read position wins).
   * Returns whether the cloud copy has to be updated with the merged result.
   */
  mergeCloudXml(remoteXml: string | null): { changedLocal: boolean; needsPush: boolean } {
    const remote = remoteXml ? this.parseBackupXml(remoteXml) : { lastRead: null, bookmarks: [] as BookmarkRecord[], sessions: [] as ReadingSession[] };
    const localRecords = this.readBookmarkRecords();
    const localLast = this.getLastReadPosition();
    const localTs = this.getLastReadTs();

    const merged = this.resolveBookmarks([...localRecords, ...remote.bookmarks]);

    // A position written by the Android app belongs to the Android card; the web keeps its own.
    let last: { surahId: number; verseNumber: number; ts: number } | null = localLast ? { ...localLast, ts: localTs } : null;
    let otherFromRemote: { surahId: number; verseNumber: number; ts: number } | null = null;
    if (remote.lastRead) {
      if (remote.lastRead.src === "a") otherFromRemote = remote.lastRead;
      else if (!last || remote.lastRead.ts > last.ts) last = remote.lastRead;
    }

    const sig = (list: BookmarkRecord[]) =>
      list.map((b) => `${b.verseKey}|${b.timestamp}|${b.deleted ? 1 : 0}|${b.source}`).sort().join(";");
    const lastSig = (l: { surahId: number; verseNumber: number; ts: number } | null) => (l ? `${l.surahId}:${l.verseNumber}@${l.ts}` : "");

    const nowMs = Date.now();
    const localSessions = this.readReadingLog();
    const mergedSessions = readingLog.merge(localSessions, remote.sessions, nowMs);
    const mergedSessionsSig = readingLog.signature(mergedSessions);

    const changedLocal =
      sig(merged) !== sig(localRecords) ||
      lastSig(last) !== lastSig(localLast ? { ...localLast, ts: localTs } : null) ||
      mergedSessionsSig !== readingLog.signature(readingLog.prune(localSessions, nowMs));
    const needsPush =
      !remoteXml ||
      sig(merged) !== sig(remote.bookmarks) ||
      lastSig(last) !== lastSig(remote.lastRead) ||
      mergedSessionsSig !== readingLog.signature(readingLog.prune(remote.sessions, nowMs));

    if (changedLocal) {
      this.writeBookmarkRecords(merged);
      this.writeReadingLog(mergedSessions);
      if (last) this.writeLastRead(last.surahId, last.verseNumber, last.ts);
      if (otherFromRemote) {
        const cur = this.getOtherLastRead();
        if (!cur || otherFromRemote.ts > cur.ts) this.saveOtherLastRead(otherFromRemote.surahId, otherFromRemote.verseNumber, otherFromRemote.ts);
      }
      this.remoteAppliedListeners.forEach((cb) => cb());
    }
    return { changedLocal, needsPush };
  }
}

export const quranRepo = new QuranRepository();
