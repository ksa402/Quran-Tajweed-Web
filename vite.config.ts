import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";

function servePublicOrtRaw(): Plugin {
  return {
    name: "serve-public-ort-raw",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url?.split("?")[0] ?? "";
        if (!rawUrl.startsWith("/ort/")) return next();
        const fileName = path.basename(rawUrl);
        const filePath = path.resolve(__dirname, "public", "ort", fileName);
        if (!fs.existsSync(filePath)) return next();

        if (fileName.endsWith(".mjs") || fileName.endsWith(".js")) {
          res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        } else if (fileName.endsWith(".wasm")) {
          res.setHeader("Content-Type", "application/wasm");
        }
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE || "/",
  plugins: [servePublicOrtRaw(), react()],
  optimizeDeps: {
    exclude: ["onnxruntime-web"],
  },
  server: {
    port: 5173,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
  },
  preview: {
    port: 4173,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
  },
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
