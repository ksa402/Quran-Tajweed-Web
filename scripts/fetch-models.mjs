// Puts the Tilawa models the site offers into public/model, each checked against its SHA-256, plus their list.
// GitHub Pages has a size limit, so only the newest few versions are offered here; all of them stay backed up.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const MAX_VERSIONS = 4;
const dir = "public/model";
mkdirSync(dir, { recursive: true });
const catalog = JSON.parse(readFileSync("src/engine/models.json", "utf8"));
catalog.models = [
  ...catalog.models.filter((m) => m.id === catalog.latest),
  ...catalog.models.filter((m) => m.id !== catalog.latest),
].slice(0, MAX_VERSIONS);

const sha = (b) => createHash("sha256").update(b).digest("hex");
async function get(name, { urls, sha256 }) {
  const path = `${dir}/${name}`;
  if (existsSync(path) && sha(readFileSync(path)) === sha256) return;
  for (const url of urls) {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const b = Buffer.from(await r.arrayBuffer());
        if (sha(b) !== sha256) throw new Error("checksum mismatch");
        writeFileSync(path, b);
        console.log("ok", name, b.length);
        return;
      } catch (e) {
        console.warn(url, String(e));
      }
    }
  }
  throw new Error(`Could not fetch ${name}`);
}
for (const m of catalog.models) {
  await get(`${m.modelId}-v${m.version}.onnx`, m);
  if (m.verifier) await get(`${m.verifier.id}-v${m.verifier.version}.onnx`, m.verifier);
}
writeFileSync(`${dir}/models.json`, JSON.stringify(catalog));
writeFileSync("src/engine/models.json", JSON.stringify(catalog));
writeFileSync(`${dir}/NOTICE-MODEL.txt`, `Voice models by the Tilawa project (https://github.com/yazinsai/tilawa), unmodified.
v3 trackers and the v5 word verifier: MIT License, Copyright (c) the Tilawa authors. v2 models: CC BY 4.0.
Licence text, training data credits and backups of every version:
https://github.com/ksa402/Quran-Tajweed-Android/releases (LICENSE-tilawa.txt, NOTICE-tilawa.md)
`);
writeFileSync(`${dir}/LICENSE-TILAWA.txt`, readFileSync("src/engine/tilawa-core/LICENSE"));
