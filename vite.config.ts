import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const solution = (name: string) => [`${name}.js`, `${name}_solution_simd_wasm_bin.js`, `${name}_solution_simd_wasm_bin.wasm`, `${name}_solution_wasm_bin.js`, `${name}_solution_wasm_bin.wasm`];
const MODELS: Record<string, { from: string; files: string[] }> = {
  cutout: { from: 'selfie_segmentation', files: [...solution('selfie_segmentation'), 'selfie_segmentation.binarypb', 'selfie_segmentation.tflite'] },
  faces: { from: 'face_detection', files: [...solution('face_detection'), 'face_detection_short.binarypb', 'face_detection_short_range.tflite', 'face_detection_full.binarypb', 'face_detection_full_range_sparse.tflite'] },
};

/** Serves the cut-out and face models from our own origin, so photos and requests stay local. */
function modelFiles(): Plugin {
  const read = (dir: string, f: string) => readFileSync(new URL(`./node_modules/@mediapipe/${MODELS[dir].from}/${f}`, import.meta.url));
  const types: Record<string, string> = { js: 'text/javascript', wasm: 'application/wasm' };
  return {
    name: 'model-files',
    configureServer(server) {
      for (const dir of Object.keys(MODELS))
        server.middlewares.use(`/${dir}`, (req, res, next) => {
          const name = (req.url ?? '').slice(1).split('?')[0];
          if (!MODELS[dir].files.includes(name)) return next();
          res.setHeader('Content-Type', types[name.split('.').pop()!] ?? 'application/octet-stream');
          res.end(read(dir, name));
        });
    },
    generateBundle() {
      for (const [dir, { files }] of Object.entries(MODELS))
        for (const f of files) this.emitFile({ type: 'asset', fileName: `${dir}/${f}`, source: read(dir, f) });
    },
  };
}

/**
 * The address link previews point to. Copies on Vercel or Netlify use their own; anywhere else, set
 * SITE_URL. Cloudflare's CF_PAGES_URL is no use here: it changes with every deploy.
 */
function siteUrl(): Plugin {
  const env = process.env;
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const url = (env.SITE_URL || vercel || env.URL || 'https://daub.bajrangcoder.dev').replace(/\/$/, '');
  return { name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', url) };
}

export default defineConfig({
  plugins: [react(), modelFiles(), siteUrl()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
