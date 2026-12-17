import packed from "./models.json";
import type { LoadedModel, ModelManifest } from "./tilawa-core/runtime/model";
import type { WordVerifierSpec } from "./tilawa-core/runtime/word-verifier";

/**
 * The Tilawa versions (models/models.json of the Android repository). The site is redeployed daily with the current list
 * and its files next to it (public/model), so a new version reaches readers by itself.
 */
export interface CatalogModel {
  id: string;
  name: string;
  engine: number;
  modelId: string;
  version: string;
  bytes: number;
  sha256: string;
  supported: LoadedModel["supported"];
  manifest: ModelManifest;
  verifier?: WordVerifierSpec & { name: string };
}

export interface ModelFile { name: string; bytes: number; sha256: string }

/** What this site's engine can run (the `engine` field of a catalog entry). */
const ENGINE_LEVEL = 1;
export const AUTO = "auto";
const SELECTED_KEY = "tilawa_selected_model";

const usable = (c: { latest: string; models: unknown }): CatalogModel[] => {
  const list = (c.models as CatalogModel[]).filter((m) => m.engine <= ENGINE_LEVEL);
  return [...list.filter((m) => m.id === c.latest), ...list.filter((m) => m.id !== c.latest)];
};

/** Newest first. */
export let catalog: CatalogModel[] = usable(packed as never);

export async function refreshCatalog(): Promise<void> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}model/models.json`, { cache: "no-cache" });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return;
    const list = usable(await r.json());
    if (list.length) catalog = list;
  } catch {
    // offline: keep the packed list
  }
}

export const modelFile = (m: CatalogModel): ModelFile => ({ name: `${m.modelId}-v${m.version}.onnx`, bytes: m.bytes, sha256: m.sha256 });
export const verifierFile = (m: CatalogModel): ModelFile | null =>
  m.verifier ? { name: `${m.verifier.id}-v${m.verifier.version}.onnx`, bytes: m.verifier.bytes, sha256: m.verifier.sha256 } : null;
export const sizeMb = (m: CatalogModel): number => Math.floor((m.bytes + (m.verifier?.bytes ?? 0)) / 1_048_576);
export const modelLabel = (m: CatalogModel): string => (m.verifier ? `${m.name} + ${m.verifier.name.replace("Tilawa ", "")}` : m.name);

export const selectedId = (): string => localStorage.getItem(SELECTED_KEY) ?? AUTO;
export const saveSelectedId = (id: string): void => localStorage.setItem(SELECTED_KEY, id);
export const wantedModel = (): CatalogModel => catalog.find((m) => m.id === selectedId()) ?? catalog[0];
