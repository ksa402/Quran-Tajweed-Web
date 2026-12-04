import { useSyncExternalStore } from "react";
import * as ort from "onnxruntime-web";
import { createEngine, loadReferenceIndex } from "./tilawa-core/index";
import { MODEL_REGISTRY } from "./tilawa-core/registry";
import { BUNDLED_PHRASES } from "./tilawa-core/tilawa";
import { Resampler } from "./tilawa-core/runtime/audio";
import { ortBackend } from "./tilawa-core/runtime/ort";
import type { OrtModule } from "./tilawa-core/runtime/ort";
import type { InferenceBackend, LoadedModel } from "./tilawa-core/runtime/model";
import type { TilawaSession } from "./tilawa-core/session";
import type { EngineEvent, ReferenceIndex } from "./tilawa-core/engine/index";
import { RecitationGuard } from "./recitation-guard";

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
}

/**
 * Where the model comes from, in order: this site's own copy (a mirror of the Tilawa model, CC BY 4.0, put next to the
 * site when it is deployed from GitHub), then the Tilawa server. A source that fails or gives a wrong file is skipped.
 */
const FULL_MODEL_URLS = [
  `${import.meta.env.BASE_URL}model/tilawa-v2-full-c16-l128-int8-v1.onnx`,
  "https://tilawa.dev/v2/models/tilawa-v2-full-c16-l128-int8/1/model.onnx",
];
const FULL_MODEL_CACHE_KEY = "https://tilawa.models/tilawa-v2-full-c16-l128-int8-v1.onnx";
const FULL_MODEL_BYTES = 67_805_289;
const FULL_MODEL_SHA256 =
  "755f72bd74d7a1867823ad1a5849c04439454a0fbf571713a49168a01c157f8a";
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
  };

  private listeners = new Set<() => void>();
  private downloadAbort: AbortController | null = null;

  private engine: ReturnType<typeof createEngine> | null = null;
  private referenceIndex: ReferenceIndex | null = null;
  private backend: InferenceBackend | null = null;
  private initPromise: Promise<void> | null = null;

  private session: TilawaSession | null = null;
  private unsubSession: (() => void) | null = null;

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

  async refreshModelStatus(): Promise<boolean> {
    try {
      if (typeof caches === "undefined") return false;
      const cache = await caches.open(CACHE_NAME);
      const match = await cache.match(FULL_MODEL_CACHE_KEY);
      const ready = Boolean(match);
      this.updateState((s) => ({ ...s, isModelDownloaded: ready }));
      return ready;
    } catch {
      return false;
    }
  }

  private async readCachedModelBytes(): Promise<Uint8Array | null> {
    if (typeof caches === "undefined") return null;
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(FULL_MODEL_CACHE_KEY);
    if (!match) return null;
    const buf = await match.arrayBuffer();
    if (buf.byteLength < 10_000_000) return null;
    return new Uint8Array(buf);
  }

  async downloadFullModel(onComplete?: (ok: boolean) => void): Promise<boolean> {
    if (this._state.isDownloadingModel) return false;
    const already = await this.refreshModelStatus();
    if (already) {
      this.updateState((s) => ({
        ...s,
        isModelDownloaded: true,
        downloadProgress: 1,
        downloadError: null,
      }));
      onComplete?.(true);
      return true;
    }

    this.downloadAbort?.abort();
    const abort = new AbortController();
    this.downloadAbort = abort;

    this.updateState((s) => ({
      ...s,
      isDownloadingModel: true,
      downloadProgress: 0,
      downloadError: null,
    }));

    try {
      // Try each source in turn (with a few retries each); the first one that gives the right file wins.
      let fullBytes: Uint8Array<ArrayBuffer> | null = null;
      let lastErr: unknown = null;
      for (const url of FULL_MODEL_URLS) {
        for (let attempt = 1; attempt <= 3 && !fullBytes; attempt++) {
          try {
            const resp = await fetch(url, { signal: abort.signal });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const ctype = resp.headers.get("content-type") ?? "";
            if (ctype.includes("text/html")) throw new Error("Not a model file"); // e.g. a dev server answering with the page
            const totalBytes = Number(resp.headers.get("content-length")) || FULL_MODEL_BYTES;
            const reader = resp.body?.getReader();
            if (!reader) throw new Error("Streaming not supported");

            const chunks: Uint8Array[] = [];
            let received = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                chunks.push(value);
                received += value.byteLength;
                const fraction = Math.max(0, Math.min(1, received / totalBytes));
                this.updateState((s) => ({ ...s, downloadProgress: fraction }));
              }
            }
            const bytes = new Uint8Array(new ArrayBuffer(received));
            let offset = 0;
            for (const c of chunks) {
              bytes.set(c, offset);
              offset += c.byteLength;
            }
            const hex = await sha256Hex(bytes);
            if (hex.toLowerCase() !== FULL_MODEL_SHA256.toLowerCase()) {
              lastErr = new Error("SHA-256 checksum mismatch");
              break; // this source gives a wrong file: next source
            }
            fullBytes = bytes;
          } catch (e) {
            if (e instanceof DOMException && e.name === "AbortError") throw e;
            lastErr = e;
            if (e instanceof Error && (e.message === "Not a model file" || e.message.startsWith("HTTP 404"))) break; // not here: next source
            this.updateState((st) => ({ ...st, downloadProgress: 0 }));
            await new Promise((r) => setTimeout(r, 1200 * attempt));
          }
        }
        if (fullBytes) break;
      }
      if (!fullBytes) throw lastErr ?? new Error("DOWNLOAD_FAILED");

      const cache = await caches.open(CACHE_NAME);
      await cache.put(
        FULL_MODEL_CACHE_KEY,
        new Response(fullBytes, {
          headers: {
            "content-type": "application/octet-stream",
            "content-length": String(fullBytes.byteLength),
          },
        })
      );

      this.downloadAbort = null;
      this.updateState((s) => ({
        ...s,
        isModelDownloaded: true,
        isDownloadingModel: false,
        downloadProgress: 1,
        downloadError: null,
      }));
      onComplete?.(true);
      return true;
    } catch (err: unknown) {
      this.downloadAbort = null;
      const isAbort = err instanceof DOMException && err.name === "AbortError";
      if (isAbort) {
        this.updateState((s) => ({
          ...s,
          isDownloadingModel: false,
          downloadProgress: 0,
        }));
        onComplete?.(false);
        return false;
      }
      const isOffline =
        typeof navigator !== "undefined" && !navigator.onLine
          ? true
          : err instanceof TypeError;
      this.updateState((s) => ({
        ...s,
        isDownloadingModel: false,
        downloadProgress: 0,
        downloadError: isOffline ? "NO_INTERNET" : err instanceof Error ? err.message : "DOWNLOAD_FAILED",
      }));
      onComplete?.(false);
      return false;
    }
  }

  cancelDownload(): void {
    this.downloadAbort?.abort();
    this.downloadAbort = null;
    this.updateState((s) => ({
      ...s,
      isDownloadingModel: false,
      downloadProgress: 0,
    }));
  }

  async deleteModel(): Promise<void> {
    await this.stopListening();
    if (this.backend) {
      try {
        await this.backend.release();
      } catch {
        // ignore
      }
      this.backend = null;
    }
    this.engine = null;
    this.initPromise = null;
    try {
      if (typeof caches !== "undefined") {
        const cache = await caches.open(CACHE_NAME);
        await cache.delete(FULL_MODEL_CACHE_KEY);
      }
    } catch {
      // ignore
    }
    this.updateState((s) => ({
      ...s,
      isModelDownloaded: false,
      downloadProgress: 0,
      downloadError: null,
    }));
  }

  dismissLatestAlert(): void {
    this.updateState((s) => ({ ...s, latestAlert: null }));
  }

  clearMistakes(): void {
    this.updateState((s) => ({ ...s, mistakes: [], latestAlert: null }));
  }

  private async ensureEngineInitialized(): Promise<void> {
    if (this.engine && this.referenceIndex) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const modelBytes = await this.readCachedModelBytes();
      if (!modelBytes) {
        throw new Error("Model not downloaded");
      }

      const tier =
        MODEL_REGISTRY.tiers.find((t) => t.tier === "full") ?? MODEL_REGISTRY.tiers[0];
      if (!tier) {
        throw new Error("Unknown Tilawa model tier");
      }

      // Load & gunzip ref-v3.bin in parallel with ORT initialization
      const baseUrl = import.meta.env.BASE_URL;
      const refPromise = (async () => {
        if (this.referenceIndex) return this.referenceIndex;
        const resp = await fetch(`${baseUrl}assets/tilawa/ref-v3.bin`);
        if (!resp.ok || !resp.body) throw new Error("Failed to fetch ref-v3.bin");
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
      await warmupBackend(backend, tier.manifest);
      this.backend = backend;

      const reference = await refPromise;

      const model: LoadedModel = {
        manifest: tier.manifest,
        backend,
        supported: tier.supported,
      };

      this.engine = createEngine({
        reference,
        phrases: BUNDLED_PHRASES,
        model,
        info: {
          modelRelease: tier.version,
          modelSha256: tier.sha256,
          tier: tier.tier,
          backend: "onnxruntime-web/wasm",
        },
      });
    })().catch((err) => {
      this.initPromise = null;
      throw err;
    });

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
        }
      );
      this.session = sess;
      const guard = new RecitationGuard(this.referenceIndex.words, { surah: surahId });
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
      });
      this.session = sess;
      const guard = new RecitationGuard(this.referenceIndex.words, { surah: null });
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
    if (this.unsubSession) {
      this.unsubSession();
      this.unsubSession = null;
    }
    if (this.session) {
      const s = this.session;
      this.session = null;
      try {
        await s.end();
      } catch {
        // ignore
      }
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
