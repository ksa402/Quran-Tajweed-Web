import { useSyncExternalStore } from "react";

export const OFFLINE_CACHE_NAME = "quran-tajweed-offline-v1";
const COMPLETE_MARKER_KEY = "quran_tajweed_offline_complete_v1";

export interface OfflineState {
  isDownloaded: boolean;
  isDownloading: boolean;
  progress: number; // 0..1
  downloadedFiles: number;
  totalFiles: number;
  error: string | null;
  canInstallPwa: boolean;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

class OfflineMushafManager {
  private _state: OfflineState = {
    isDownloaded: false,
    isDownloading: false,
    progress: 0,
    downloadedFiles: 0,
    totalFiles: 618,
    error: null,
    canInstallPwa: false,
  };

  private listeners = new Set<() => void>();
  private abortController: AbortController | null = null;
  private deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        this.deferredInstallPrompt = e as BeforeInstallPromptEvent;
        this.updateState((s) => ({ ...s, canInstallPwa: true }));
      });
      window.addEventListener("appinstalled", () => {
        this.deferredInstallPrompt = null;
        this.updateState((s) => ({ ...s, canInstallPwa: false }));
      });
    }
  }

  getState = (): OfflineState => this._state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private updateState(updater: (prev: OfflineState) => OfflineState): void {
    this._state = updater(this._state);
    this.listeners.forEach((l) => l());
  }

  private buildAssetList(): string[] {
    const base = import.meta.env.BASE_URL;
    const urls = new Set<string>([
      `${base}`,
      `${base}index.html`,
      `${base}manifest.json`,
      `${base}icon-512.png`,
      `${base}assets/data/surahs.tsv`,
      `${base}assets/data/verses.tsv`,
      `${base}assets/data/colr_layers.bin`,
      `${base}assets/tilawa/ref-v3-2.bin`,
      `${base}assets/fonts/uthmani.ttf`,
      `${base}assets/fonts/surah_icons.ttf`,
      `${base}assets/fonts/bismillah.ttf`,
      `${base}assets/fonts/chapter_headers.ttf`,
      `${base}ort/ort-wasm-simd-threaded.jsep.mjs`,
      `${base}ort/ort-wasm-simd-threaded.jsep.wasm`,
      `${base}ort/ort-wasm-simd-threaded.mjs`,
      `${base}ort/ort-wasm-simd-threaded.wasm`,
    ]);

    // Include currently loaded JS/CSS bundle files from DOM
    if (typeof document !== "undefined") {
      document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((s) => {
        if (s.src && s.src.startsWith(window.location.origin)) {
          urls.add(s.src);
        }
      });
      document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]').forEach((l) => {
        if (l.href && l.href.startsWith(window.location.origin)) {
          urls.add(l.href);
        }
      });
    }

    // All 604 Madinah Mushaf page fonts
    for (let p = 1; p <= 604; p++) {
      urls.add(`${base}assets/fonts/pages/p${String(p).padStart(3, "0")}.ttf`);
    }

    return Array.from(urls);
  }

  async refreshStatus(): Promise<boolean> {
    try {
      if (typeof caches === "undefined") return false;
      const marked = localStorage.getItem(COMPLETE_MARKER_KEY) === "true";
      if (!marked) {
        this.updateState((s) => ({ ...s, isDownloaded: false }));
        return false;
      }
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const base = import.meta.env.BASE_URL;
      const check1 = await cache.match(`${base}assets/fonts/pages/p001.ttf`);
      const check604 = await cache.match(`${base}assets/fonts/pages/p604.ttf`);
      const ok = Boolean(check1 && check604);
      if (!ok) {
        localStorage.removeItem(COMPLETE_MARKER_KEY);
      }
      this.updateState((s) => ({ ...s, isDownloaded: ok }));
      return ok;
    } catch {
      return false;
    }
  }

  async downloadAllForOffline(): Promise<boolean> {
    if (this._state.isDownloading) return false;
    if (typeof caches === "undefined") {
      this.updateState((s) => ({ ...s, error: "CACHE_UNSUPPORTED" }));
      return false;
    }

    // Request persistent storage so mobile OS won't evict the offline Mushaf
    try {
      await navigator.storage?.persist?.();
    } catch {
      // ignore
    }

    // Ensure Service Worker is registered
    try {
      if ("serviceWorker" in navigator) {
        await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
      }
    } catch {
      // ignore
    }

    const urls = this.buildAssetList();
    const total = urls.length;

    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;

    this.updateState((s) => ({
      ...s,
      isDownloading: true,
      progress: 0,
      downloadedFiles: 0,
      totalFiles: total,
      error: null,
    }));

    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      let completed = 0;
      const concurrency = 8;
      let cursor = 0;

      const worker = async () => {
        while (cursor < urls.length) {
          if (controller.signal.aborted) return;
          const idx = cursor++;
          const url = urls[idx];

          // Skip if already cached (resume-friendly!)
          const existing = await cache.match(url);
          if (!existing) {
            const resp = await fetch(url, { signal: controller.signal });
            if (resp.ok) {
              await cache.put(url, resp.clone());
            } else if (!url.includes("/ort/")) {
              // Ignore optional ORT variants if missing, fail on core Mushaf assets
              throw new Error(`HTTP ${resp.status} for ${url}`);
            }
          }

          completed++;
          if (completed % 4 === 0 || completed === total) {
            this.updateState((s) => ({
              ...s,
              downloadedFiles: completed,
              progress: Math.min(1, completed / total),
            }));
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (controller.signal.aborted) {
        this.updateState((s) => ({ ...s, isDownloading: false, progress: 0 }));
        return false;
      }

      localStorage.setItem(COMPLETE_MARKER_KEY, "true");
      this.abortController = null;
      this.updateState((s) => ({
        ...s,
        isDownloaded: true,
        isDownloading: false,
        progress: 1,
        downloadedFiles: total,
        totalFiles: total,
        error: null,
      }));
      return true;
    } catch (err: unknown) {
      this.abortController = null;
      const isAbort = err instanceof DOMException && err.name === "AbortError";
      if (isAbort) {
        this.updateState((s) => ({ ...s, isDownloading: false, progress: 0 }));
        return false;
      }
      const isOffline =
        typeof navigator !== "undefined" && !navigator.onLine ? true : err instanceof TypeError;
      this.updateState((s) => ({
        ...s,
        isDownloading: false,
        error: isOffline ? "NO_INTERNET" : "DOWNLOAD_FAILED",
      }));
      return false;
    }
  }

  cancelDownload(): void {
    this.abortController?.abort();
    this.abortController = null;
    this.updateState((s) => ({ ...s, isDownloading: false, progress: 0 }));
  }

  async deleteOfflineCache(): Promise<void> {
    this.cancelDownload();
    try {
      localStorage.removeItem(COMPLETE_MARKER_KEY);
      if (typeof caches !== "undefined") {
        await caches.delete(OFFLINE_CACHE_NAME);
      }
    } catch {
      // ignore
    }
    this.updateState((s) => ({
      ...s,
      isDownloaded: false,
      progress: 0,
      downloadedFiles: 0,
      error: null,
    }));
  }

  async promptInstallPwa(): Promise<boolean> {
    if (!this.deferredInstallPrompt) return false;
    try {
      await this.deferredInstallPrompt.prompt();
      const choice = await this.deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") {
        this.deferredInstallPrompt = null;
        this.updateState((s) => ({ ...s, canInstallPwa: false }));
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }
}

export const offlineManager = new OfflineMushafManager();

export function useOfflineState(): OfflineState {
  return useSyncExternalStore(offlineManager.subscribe, offlineManager.getState);
}
