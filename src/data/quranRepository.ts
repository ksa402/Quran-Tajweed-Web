import { ENGLISH_SURAH_NAMES } from "./strings";
import type { AppLanguageCode } from "./strings";
import type { AppThemeId } from "./themes";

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
}

export interface LastReadPosition {
  surahId: number;
  verseNumber: number;
}

const STORAGE_PREFIX = "quran_tajweed_web_";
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

  saveLastReadPosition(surahId: number, verseNumber: number): void {
    if (surahId < 1 || surahId > 114) return;
    this.setItem("last_surah_id", String(surahId));
    this.setItem("last_verse_num", String(Math.max(1, verseNumber)));
  }

  getBookmarks(): BookmarkEntry[] {
    const raw = this.getItem("bookmarks_v2") ?? "";
    if (!raw.trim()) return [];
    const list: BookmarkEntry[] = [];
    for (const token of raw.split(";")) {
      const p = token.split(",");
      if (p.length >= 3) {
        const s = parseInt(p[0], 10);
        const v = parseInt(p[1], 10);
        const t = parseInt(p[2], 10);
        if (s >= 1 && s <= 114 && v >= 1 && Number.isFinite(t)) {
          list.push({ surahId: s, verseNumber: v, timestamp: t, verseKey: `${s}:${v}` });
        }
      }
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  }

  toggleBookmark(surahId: number, verseNumber: number): boolean {
    const current = this.getBookmarks();
    const idx = current.findIndex((b) => b.surahId === surahId && b.verseNumber === verseNumber);
    let added = false;
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      current.unshift({
        surahId,
        verseNumber,
        timestamp: Date.now(),
        verseKey: `${surahId}:${verseNumber}`,
      });
      added = true;
    }
    this.saveBookmarksList(current);
    return added;
  }

  removeBookmark(surahId: number, verseNumber: number): void {
    const next = this.getBookmarks().filter(
      (b) => !(b.surahId === surahId && b.verseNumber === verseNumber)
    );
    this.saveBookmarksList(next);
  }

  private saveBookmarksList(list: BookmarkEntry[]): void {
    const serialized = list.map((b) => `${b.surahId},${b.verseNumber},${b.timestamp}`).join(";");
    this.setItem("bookmarks_v2", serialized);
  }

  generateBackupFileName(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    return `Quran-Tajweed_${stamp}.xml`;
  }

  exportReadingHistoryXml(appVersion = "2.7.2"): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const exportedAt = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const lastRead = this.getLastReadPosition();
    const bookmarks = this.getBookmarks();

    const lines: string[] = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<quran_tajweed_backup app="Quran Tajweed" appArabic="القرآن الكريم بالتجويد الملون" package="com.qurantajweed.app" version="${escapeXmlAttr(appVersion)}" exportedAt="${escapeXmlAttr(exportedAt)}">`,
    ];

    if (lastRead) {
      const sName = this.surahMap.get(lastRead.surahId)?.nameArabic ?? "";
      lines.push(
        `  <lastRead surah="${lastRead.surahId}" surahName="${escapeXmlAttr(sName)}" verse="${lastRead.verseNumber}" />`
      );
    }

    lines.push(`  <bookmarks count="${bookmarks.length}">`);
    for (const bm of bookmarks) {
      const sName = this.surahMap.get(bm.surahId)?.nameArabic ?? "";
      lines.push(
        `    <bookmark surah="${bm.surahId}" surahName="${escapeXmlAttr(sName)}" verse="${bm.verseNumber}" timestamp="${bm.timestamp}" />`
      );
    }
    lines.push(`  </bookmarks>`);
    lines.push(`</quran_tajweed_backup>\n`);
    return lines.join("\n");
  }

  importReadingHistoryXml(xmlContent: string): { lastRead: LastReadPosition | null; bookmarkCount: number } {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlContent, "application/xml");
    if (doc.querySelector("parsererror")) {
      throw new Error("Invalid XML");
    }

    let restoredLastRead: LastReadPosition | null = null;
    const lastReadEl = doc.querySelector("lastRead");
    if (lastReadEl) {
      const s = parseInt(lastReadEl.getAttribute("surah") ?? "", 10);
      const v = parseInt(lastReadEl.getAttribute("verse") ?? "", 10);
      if (s >= 1 && s <= 114 && v >= 1) {
        restoredLastRead = { surahId: s, verseNumber: v };
      }
    }

    const importedBookmarks: BookmarkEntry[] = [];
    doc.querySelectorAll("bookmark").forEach((el) => {
      const s = parseInt(el.getAttribute("surah") ?? "", 10);
      const v = parseInt(el.getAttribute("verse") ?? "", 10);
      const ts = parseInt(el.getAttribute("timestamp") ?? "", 10) || Date.now();
      if (s >= 1 && s <= 114 && v >= 1) {
        importedBookmarks.push({ surahId: s, verseNumber: v, timestamp: ts, verseKey: `${s}:${v}` });
      }
    });

    if (restoredLastRead) {
      this.saveLastReadPosition(restoredLastRead.surahId, restoredLastRead.verseNumber);
    }
    if (importedBookmarks.length > 0) {
      const merged = new Map<string, BookmarkEntry>();
      for (const bm of importedBookmarks) merged.set(bm.verseKey, bm);
      for (const existing of this.getBookmarks()) {
        if (!merged.has(existing.verseKey)) merged.set(existing.verseKey, existing);
      }
      this.saveBookmarksList(Array.from(merged.values()).sort((a, b) => b.timestamp - a.timestamp));
    }

    return { lastRead: restoredLastRead, bookmarkCount: importedBookmarks.length };
  }
}

export const quranRepo = new QuranRepository();
