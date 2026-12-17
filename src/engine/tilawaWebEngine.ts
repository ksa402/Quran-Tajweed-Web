import { useSyncExternalStore } from "react";
import * as ort from "onnxruntime-web";
import { createEngine, loadReferenceIndex } from "./tilawa-core/index";
import { BUNDLED_PHRASES } from "./tilawa-core/tilawa";
import { Resampler } from "./tilawa-core/runtime/audio";
import { ortBackend } from "./tilawa-core/runtime/ort";
import type { OrtModule } from "./tilawa-core/runtime/ort";
import type { InferenceBackend, LoadedModel } from "./tilawa-core/runtime/model";
import type { TilawaSession } from "./tilawa-core/session";
import type { EngineEvent, ReferenceIndex } from "./tilawa-core/engine/index";
import { RecitationGuard } from "./recitation-guard";
import { createWordVerifier } from "./tilawa-core/runtime/word-verifier";
import { pronunciationPolicy } from "./pronunciation-policy";
import { AUTO, catalog, modelFile, refreshCatalog, saveSelectedId, selectedId, verifierFile, wantedModel } from "./modelCatalog";
import type { CatalogModel, ModelFile } from "./modelCatalog";

export interface TilawaWordPosition {
  surah: number;
  ayah: number;
  word: number;
  confidence: number;
  timestampMs: number;
  wordKey: string;
}

export interface TilawaMistake {
  id: string;
  errorClass: string; // wrong_word, omitted_word, added_word, skipped_passage
  surah: number;
  ayah: number;
  word: number;
  endAyah: number;
  endWord: number;
  isConfirmed: boolean;
  timestampMs: number;
  wordKey: string;
  isSkip: boolean;
}

export interface TilawaUiState {
  isModelDownloaded: boolean;
  isDownloadingModel: boolean;
  downloadProgress: number;
  downloadError: string | null;
  isInitializing: boolean;
  isListening: boolean;
  isFreeMode: boolean;
  trackingState: string; // idle, acquiring, locked, ambiguous, lost
  micLevel: number;
  activeWord: TilawaWordPosition | null;
  lastHoldOrLossMs: number;
  mistakes: TilawaMistake[];
  latestAlert: TilawaMistake | null;
  engineError: string | null;
  /** Every Tilawa version, newest first. */
  models: CatalogModel[];
  /** "auto" (always the newest) or the id of the version the reader chose. */
  selectedModel: string;
  /** The version in this browser, the one that runs. */
  installedModel: CatalogModel | null;
  /** Another version is being downloaded while the installed one keeps working. */
  isUpdatingModel: boolean;
}

/** This site serves every version itself (copied from the project's GitHub releases when it is deployed). */
const fileUrl = (f: ModelFile) => `${import.meta.env.BASE_URL}model/${f.name}`;
const cacheKey = (f: ModelFile) => `https://tilawa.models/${f.name}`;
const CACHE_NAME = "tilawa-models-v1";
const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 2560; // 160 ms at 16 kHz

const WORKLET_CODE = `
registerProcessor("tilawa-tap", class extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
});
`;

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hashBuf = await crypto.subtle.digest("SHA-256", bytes.buffer as ArrayBuffer);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function warmupBackend(backend: InferenceBackend, manifest: LoadedModel["manifest"]) {
  const feeds: Parameters<InferenceBackend["run"]>[0] = {
    x: {
      type: "float32",
      data: new Float32Array(manifest.window * manifest.fbank.mels).fill(manifest.fbank.padValue),
      dims: [1, manifest.window, manifest.fbank.mels],
    },
  };
  for (const s of manifest.states) {
    const n = s.shape.reduce((a, b) => a * b, 1);
    feeds[s.name] = {
      type: s.dtype,
      data: s.dtype === "int64" ? new BigInt64Array(n) : new Float32Array(n),
      dims: s.shape,
    };
  }
  await backend.run(feeds);
}

class TilawaWebEngine {
  private _state: TilawaUiState = {
    isModelDownloaded: false,
    isDownloadingModel: false,
    downloadProgress: 0,
    downloadError: null,
    isInitializing: false,
    isListening: false,
    isFreeMode: false,
    trackingState: "idle",
    micLevel: 0,
    activeWord: null,
    lastHoldOrLossMs: 0,
    mistakes: [],
    latestAlert: null,
    engineError: null,
    models: catalog,
    selectedModel: AUTO,
    installedModel: null,
    isUpdatingModel: false,
  };

  private listeners = new Set<() => void>();
  private downloadAbort: AbortController | null = null;

  private engine: ReturnType<typeof createEngine> | null = null;
  private referenceIndex: ReferenceIndex | null = null;
  private backend: InferenceBackend | null = null;
  private verifierBackend: InferenceBackend | null = null;
  /** The model (and verifier) `engine` was made for; it is rebuilt when the version changes. */
  private engineKey = "";
  private initPromise: Promise<void> | null = null;

  private session: TilawaSession | null = null;
  private unsubSession: (() => void) | null = null;
  private guard: RecitationGuard | null = null;

  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private tapNode: AudioWorkletNode | null = null;
  private pushQueue: Promise<unknown> = Promise.resolve();

  getState = (): TilawaUiState => this._state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private updateState(updater: (prev: TilawaUiState) => TilawaUiState): void {
    this._state = updater(this._state);
    this.listeners.forEach((l) => l());
  }

  /** Check letters and vowels with the word verifier (follows the "mistake alerts" setting). */
  checkPronunciation = false;

  private async has(f: ModelFile): Promise<boolean> {
    if (typeof caches === "undefined") return false;
    return Boolean(await (await caches.open(CACHE_NAME)).match(cacheKey(f)));
  }

  /** The version that can run now: the wanted one, or whatever is here until it has been downloaded. */
  private async installed(): Promise<CatalogModel | null> {
    for (const m of [wantedModel(), ...catalog]) if (await this.has(modelFile(m))) return m;
    return null;
  }

  async refreshModelStatus(): Promise<boolean> {
    try {
      const m = await this.installed();
      this.updateState((s) => ({ ...s, isModelDownloaded: Boolean(m), installedModel: m, models: catalog, selectedModel: selectedId() }));
      return Boolean(m);
    } catch {
      return false;
    }
  }

  /**
   * Looks for a new Tilawa version and, when the reader already uses voice tracking, downloads it quietly while the
   * current one keeps working (not on a connection marked as data-saving or cellular).
   */
  async checkForNewModel(): Promise<void> {
    await refreshCatalog();
    if (!(await this.refreshModelStatus())) return;
    const conn = (navigator as unknown as { connection?: { saveData?: boolean; type?: string } }).connection;
    if (conn?.saveData || conn?.type === "cellular") return;
    const w = wantedModel();
    const v = verifierFile(w);
    if (!(await this.has(modelFile(w))) || (v && !(await this.has(v)))) await this.downloadFullModel();
  }

  /** Uses `id` from now on ("auto": always the newest), downloading it if it is not here. */
  async selectModel(id: string): Promise<void> {
    saveSelectedId(id);
    this.cancelDownload();
    if (await this.refreshModelStatus()) await this.downloadFullModel();
  }

  private async readCached(f: ModelFile): Promise<Uint8Array | null> {
    if (typeof caches === "undefined") return null;
    const match = await (await caches.open(CACHE_NAME)).match(cacheKey(f));
    if (!match) return null;
    const buf = await match.arrayBuffer();
    return buf.byteLength === f.bytes ? new Uint8Array(buf) : null;
  }

  async downloadFullModel(onComplete?: (ok: boolean) => void): Promise<boolean> {
    if (this._state.isDownloadingModel || (this.downloadAbort && this._state.isUpdatingModel)) return false;
    const abort = new AbortController();
    this.downloadAbort = abort;
    const model = wantedModel();
    const updating = await this.refreshModelStatus();
    const files: ModelFile[] = [];
    for (const f of [modelFile(model), verifierFile(model)]) if (f && !(await this.has(f))) files.push(f);
    if (files.length) {
      this.updateState((s) => ({ ...s, isDownloadingModel: !updating, isUpdatingModel: updating, downloadProgress: 0, downloadError: null }));
    }
    try {
      const total = files.reduce((n, f) => n + f.bytes, 0);
      let before = 0;
      for (const f of files) {
        try {
          const bytes = await this.fetchFile(f, abort.signal, (got) =>
            this.updateState((s) => ({ ...s, downloadProgress: Math.min(1, (before + got) / total) })));
          await (await caches.open(CACHE_NAME)).put(cacheKey(f), new Response(bytes, {
            headers: { "content-type": "application/octet-stream", "content-length": String(bytes.byteLength) },
          }));
        } catch (e) {
          // The verifier only adds letter checks: tracking works without it, and it is tried again next time.
          if (abort.signal.aborted || f.name === modelFile(model).name) throw e;
        }
        before += f.bytes;
      }
      // Only one version is kept.
      const keep = [modelFile(model), verifierFile(model)].filter((f) => f !== null).map(cacheKey);
      const cache = await caches.open(CACHE_NAME);
      for (const k of await cache.keys()) if (!keep.includes(k.url)) await cache.delete(k);
      this.downloadAbort = null;
      this.updateState((s) => ({ ...s, isDownloadingModel: false, isUpdatingModel: false, downloadProgress: 1, downloadError: null }));
      await this.refreshModelStatus();
      onComplete?.(true);
      return true;
    } catch (err: unknown) {
      if (abort.signal.aborted) {
        onComplete?.(false);
        return false; // cancelDownload() has already reset the state
      }
      this.downloadAbort = null;
      const offline = !navigator.onLine || err instanceof TypeError;
      this.updateState((s) => ({
        ...s,
        isDownloadingModel: false,
        isUpdatingModel: false,
        downloadProgress: 0,
        downloadError: offline ? "NO_INTERNET" : err instanceof Error ? err.message : "DOWNLOAD_FAILED",
      }));
      onComplete?.(false);
      return false;
    }
  }

  /** One file with a few retries, checked against its SHA-256. */
  private async fetchFile(f: ModelFile, signal: AbortSignal, onProgress: (bytes: number) => void): Promise<Uint8Array<ArrayBuffer>> {
    let lastErr: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const resp = await fetch(fileUrl(f), { signal });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const reader = resp.body?.getReader();
        if (!reader) throw new Error("Streaming not supported");
        const chunks: Uint8Array[] = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          received += value.byteLength;
          onProgress(received);
        }
        const bytes = new Uint8Array(new ArrayBuffer(received));
        let offset = 0;
        for (const c of chunks) {
          bytes.set(c, offset);
          offset += c.byteLength;
        }
        if ((await sha256Hex(bytes)) !== f.sha256.toLowerCase()) throw new Error("SHA-256 checksum mismatch");
        return bytes;
      } catch (e) {
        if (signal.aborted) throw e;
        lastErr = e;
        await new Promise((r) => setTimeout(r, 1200 * attempt));
      }
    }
    throw lastErr;
  }

  cancelDownload(): void {
    this.downloadAbort?.abort();
    this.downloadAbort = null;
    this.updateState((s) => ({ ...s, isDownloadingModel: false, isUpdatingModel: false, downloadProgress: 0 }));
  }

  private async releaseEngine(): Promise<void> {
    for (const b of [this.backend, this.verifierBackend]) await b?.release().catch(() => {});
    this.backend = null;
    this.verifierBackend = null;
    this.engine = null;
    this.engineKey = "";
  }

  async deleteModel(): Promise<void> {
    this.cancelDownload();
    await this.stopListening();
    await this.releaseEngine();
    try {
      if (typeof caches !== "undefined") await caches.delete(CACHE_NAME);
    } catch {
      // ignore
    }
    this.updateState((s) => ({ ...s, downloadProgress: 0, downloadError: null }));
    await this.refreshModelStatus();
  }

  dismissLatestAlert(): void {
    this.updateState((s) => ({ ...s, latestAlert: null }));
  }

  clearMistakes(): void {
    this.updateState((s) => ({ ...s, mistakes: [], latestAlert: null }));
  }

  private async ensureEngineInitialized(): Promise<void> {
    if (this.initPromise) await this.initPromise.catch(() => {});

    this.initPromise = (async () => {
      const entry = await this.installed();
      if (!entry) throw new Error("Model not downloaded");
      const vf = this.checkPronunciation ? verifierFile(entry) : null;
      const useVerifier = Boolean(vf && (await this.has(vf)));
      const key = `${modelFile(entry).name}+${useVerifier ? vf!.name : ""}`;
      if (this.engine && this.referenceIndex && this.engineKey === key) return;
      await this.releaseEngine();
      const modelBytes = await this.readCached(modelFile(entry));
      if (!modelBytes) throw new Error("Model not downloaded");

      // Load & gunzip ref-v3-2.bin in parallel with ORT initialization
      const baseUrl = import.meta.env.BASE_URL;
      const refPromise = (async () => {
        if (this.referenceIndex) return this.referenceIndex;
        const resp = await fetch(`${baseUrl}assets/tilawa/ref-v3-2.bin`);
        if (!resp.ok || !resp.body) throw new Error("Failed to fetch ref-v3-2.bin");
        const ds = new DecompressionStream("gzip");
        const text = await new Response(resp.body.pipeThrough(ds)).text();
        const refAsset = JSON.parse(text);
        const index = loadReferenceIndex(refAsset);
        this.referenceIndex = index;
        return index;
      })();

      // Configure self-hosted ORT WASM
      ort.env.wasm.wasmPaths = `${window.location.origin}${baseUrl}ort/`;
      ort.env.wasm.numThreads = 1;

      const backend = await ortBackend(
        ort as unknown as OrtModule,
        modelBytes,
        "onnxruntime-web/wasm",
        { executionProviders: ["wasm"] }
      );
      await warmupBackend(backend, entry.manifest);
      this.backend = backend;
      if (useVerifier) {
        const bytes = await this.readCached(vf!);
        if (bytes) this.verifierBackend = await ortBackend(ort as unknown as OrtModule, bytes, "onnxruntime-web/wasm", { executionProviders: ["wasm"] });
      }

      const reference = await refPromise;

      const model: LoadedModel = {
        manifest: entry.manifest,
        backend,
        supported: entry.supported,
        ...(this.verifierBackend && { wordVerifier: createWordVerifier(entry.verifier!, this.verifierBackend) }),
      };

      this.engine = createEngine({
        reference,
        phrases: BUNDLED_PHRASES,
        model,
        info: {
          modelRelease: entry.version,
          modelSha256: entry.sha256,
          tier: "full",
          backend: "onnxruntime-web/wasm",
        },
      });
      this.engineKey = key;
    })();

    return this.initPromise;
  }

  async startListening(surahId: number, fromAyah: number, toAyah: number): Promise<void> {
    const ready = await this.refreshModelStatus();
    if (!ready) {
      this.updateState((s) => ({ ...s, engineError: "Model not downloaded" }));
      return;
    }
    await this.stopListening();

    this.updateState((s) => ({
      ...s,
      isInitializing: true,
      isListening: false,
      isFreeMode: false,
      trackingState: "acquiring",
      activeWord: null,
      engineError: null,
      latestAlert: null,
    }));

    try {
      await this.ensureEngineInitialized();
      if (!this.engine || !this.referenceIndex) throw new Error("Engine not ready");

      const sess = this.engine.startMemorization(
        { surah: surahId, fromAyah, toAyah },
        {
          confirm: { after: "next-word" },
          minConfidence: 0.3,
          countSelfCorrections: false,
          ...(this.verifierBackend && { pronunciation: pronunciationPolicy }),
        }
      );
      this.session = sess;
      const guard = new RecitationGuard(this.referenceIndex.words, { surah: surahId, phonemes: this.referenceIndex.phonemes });
      this.guard = guard;
      this.unsubSession = sess.subscribe((ev) => this.handleGuardedEvent(guard, ev));

      await this.startMicCapture(sess);
    } catch (err: unknown) {
      await this.stopListening();
      this.updateState((s) => ({
        ...s,
        isInitializing: false,
        isListening: false,
        isFreeMode: false,
        trackingState: "idle",
        engineError: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  async startFreeListening(): Promise<void> {
    const ready = await this.refreshModelStatus();
    if (!ready) {
      this.updateState((s) => ({ ...s, engineError: "Model not downloaded" }));
      return;
    }
    await this.stopListening();

    this.updateState((s) => ({
      ...s,
      isInitializing: true,
      isListening: false,
      isFreeMode: true,
      trackingState: "acquiring",
      activeWord: null,
      mistakes: [],
      engineError: null,
      latestAlert: null,
    }));

    try {
      await this.ensureEngineInitialized();
      if (!this.engine || !this.referenceIndex) throw new Error("Engine not ready");

      const sess = this.engine.startFreeRecitation({
        confirm: { after: "next-word" },
        minConfidence: 0.3,
        countSelfCorrections: false,
        ...(this.verifierBackend && { pronunciation: pronunciationPolicy }),
      });
      this.session = sess;
      const guard = new RecitationGuard(this.referenceIndex.words, { surah: null, phonemes: this.referenceIndex.phonemes });
      this.guard = guard;
      this.unsubSession = sess.subscribe((ev) => this.handleGuardedEvent(guard, ev));

      await this.startMicCapture(sess);
    } catch (err: unknown) {
      await this.stopListening();
      this.updateState((s) => ({
        ...s,
        isInitializing: false,
        isListening: false,
        isFreeMode: false,
        trackingState: "idle",
        engineError: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  private async startMicCapture(sess: TilawaSession): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone API unavailable in this browser");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.micStream = stream;

    const ctx = new AudioContext();
    this.audioCtx = ctx;
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    const blobUrl = URL.createObjectURL(
      new Blob([WORKLET_CODE], { type: "application/javascript" })
    );
    await ctx.audioWorklet.addModule(blobUrl);
    URL.revokeObjectURL(blobUrl);

    const source = ctx.createMediaStreamSource(stream);
    const tap = new AudioWorkletNode(ctx, "tilawa-tap");
    this.tapNode = tap;

    const resampler = new Resampler(ctx.sampleRate, TARGET_SAMPLE_RATE);
    let pendingPcm = new Float32Array(0);
    this.pushQueue = Promise.resolve();

    tap.port.onmessage = (ev: MessageEvent<Float32Array>) => {
      if (this.session !== sess) return;
      const raw = ev.data;
      const resampled = resampler.push(raw);
      if (!resampled.length) return;

      const combined = new Float32Array(pendingPcm.length + resampled.length);
      combined.set(pendingPcm, 0);
      combined.set(resampled, pendingPcm.length);
      pendingPcm = combined;

      while (pendingPcm.length >= CHUNK_SAMPLES) {
        const chunk = pendingPcm.slice(0, CHUNK_SAMPLES);
        pendingPcm = pendingPcm.slice(CHUNK_SAMPLES);

        let sumSq = 0;
        for (let i = 0; i < chunk.length; i++) {
          sumSq += chunk[i] * chunk[i];
        }
        const rms = Math.sqrt(sumSq / chunk.length);
        const level = Math.max(0, Math.min(1, rms * 5.0));
        this.updateState((s) => ({ ...s, micLevel: level }));

        this.pushQueue = this.pushQueue
          .then(() => {
            if (this.session !== sess) return;
            return sess.pushAudio(chunk, TARGET_SAMPLE_RATE);
          })
          .catch((err) => {
            console.error("Tilawa pushAudio error:", err);
          });
      }
    };

    source.connect(tap);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    tap.connect(mute).connect(ctx.destination);

    this.updateState((s) => ({
      ...s,
      isInitializing: false,
      isListening: true,
      engineError: null,
    }));
  }

  async stopListening(): Promise<void> {
    if (this.tapNode) {
      this.tapNode.port.onmessage = null;
      try {
        this.tapNode.disconnect();
      } catch {
        // ignore
      }
      this.tapNode = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.audioCtx) {
      try {
        await this.audioCtx.close();
      } catch {
        // ignore
      }
      this.audioCtx = null;
    }
    if (this.session) {
      const s = this.session;
      const off = this.unsubSession;
      const guard = this.guard;
      this.session = null;
      this.unsubSession = null;
      this.guard = null;
      // end() decides every open mistake (the last words before the reader stopped), so keep listening until it is done.
      try {
        await s.end();
      } catch {
        // ignore
      }
      off?.();
      for (const ev of guard?.end() ?? []) this.processEvent(ev);
      try {
        s.dispose();
      } catch {
        // ignore
      }
    }

    this.updateState((s) => ({
      ...s,
      isInitializing: false,
      isListening: false,
      isFreeMode: false,
      trackingState: "idle",
      micLevel: 0,
    }));
  }

  private handleGuardedEvent(guard: RecitationGuard, rawEv: EngineEvent): void {
    let events: EngineEvent[];
    try {
      events = guard.push(rawEv);
    } catch {
      events = [rawEv];
    }
    for (const ev of events) {
      this.processEvent(ev);
    }
  }

  private processEvent(ev: EngineEvent): void {
    if (ev.type === "position") {
      const trState = ev.state ?? "acquiring";
      const hasHoldOrLoss = ev.hold === "start" || trState !== "locked";
      const nowMs = Date.now();
      let pos: TilawaWordPosition | null = null;

      if (trState === "locked") {
        if (ev.observed && ev.observed.length > 0 && ev.observed[0]?.word) {
          const top = ev.observed[0];
          const w = top.word;
          pos = {
            surah: w.surah,
            ayah: w.ayah,
            word: w.word,
            confidence: top.confidence ?? 0,
            timestampMs: nowMs,
            wordKey: `${w.surah}:${w.ayah}:${w.word}`,
          };
        } else if (ev.expected) {
          const w = ev.expected;
          pos = {
            surah: w.surah,
            ayah: w.ayah,
            word: w.word,
            confidence: 1,
            timestampMs: nowMs,
            wordKey: `${w.surah}:${w.ayah}:${w.word}`,
          };
        }
      }

      this.updateState((current) => ({
        ...current,
        trackingState: trState,
        lastHoldOrLossMs: hasHoldOrLoss ? nowMs : current.lastHoldOrLossMs,
        activeWord: pos && pos.surah >= 1 && pos.surah <= 114 && pos.ayah > 0 ? pos : current.activeWord,
      }));
    } else if (ev.type === "checker") {
      const id = ev.id ?? "";
      const stateStr = ev.state ?? "";
      const errorClass = ev.errorClass ?? "wrong_word";
      const confidence = ev.confidence ?? 0.5;
      if (!id) return;

      if (stateStr === "resolved") {
        this.updateState((current) => ({
          ...current,
          mistakes: current.mistakes.filter((m) => m.id !== id),
          latestAlert: current.latestAlert?.id === id ? null : current.latestAlert,
        }));
      } else if (
        stateStr === "suspected" ||
        stateStr === "confirmed" ||
        stateStr === "uncertain"
      ) {
        const loc = ev.location as unknown as {
          surah?: number;
          ayah?: number;
          word?: number;
          from?: { surah: number; ayah: number; word: number };
          to?: { surah: number; ayah: number; word: number };
        };
        const ref = loc?.from ?? loc;
        const toObj = loc?.to;
        const surah = ref?.surah ?? 0;
        const ayah = ref?.ayah ?? 0;
        const word = Math.max(1, ref?.word ?? 1);
        const endAyah = Math.max(ayah, toObj?.ayah ?? ayah);
        const endWord = Math.max(1, toObj?.word ?? word);

        if (surah >= 1 && surah <= 114 && ayah > 0) {
          const mistake: TilawaMistake = {
            id,
            errorClass,
            surah,
            ayah,
            word,
            endAyah,
            endWord,
            isConfirmed: stateStr === "confirmed",
            timestampMs: Date.now(),
            wordKey: `${surah}:${ayah}:${word}`,
            isSkip: errorClass === "omitted_word" || errorClass === "skipped_passage",
          };

          this.updateState((current) => {
            const alreadyPresent = current.mistakes.some((m) => m.id === id);
            if (stateStr === "uncertain" && !alreadyPresent && confidence < 0.28) {
              return current;
            }
            const filtered = current.mistakes.filter((m) => m.id !== id);
            return {
              ...current,
              mistakes: [...filtered, mistake],
              latestAlert:
                stateStr === "confirmed" || (!alreadyPresent && errorClass === "wrong_word")
                  ? mistake
                  : current.latestAlert,
            };
          });
        }
      }
    }
  }
}

export const tilawaEngine = new TilawaWebEngine();

export function useTilawaState(): TilawaUiState {
  return useSyncExternalStore(tilawaEngine.subscribe, tilawaEngine.getState);
}
