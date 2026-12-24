import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Serves the person cut-out model from our own origin, so photos and requests stay local. */
function cutoutFiles(): Plugin {
  const dir = new URL('./node_modules/@mediapipe/selfie_segmentation/', import.meta.url);
  const files = [
    'selfie_segmentation.js', 'selfie_segmentation.binarypb', 'selfie_segmentation.tflite',
    'selfie_segmentation_solution_simd_wasm_bin.js', 'selfie_segmentation_solution_simd_wasm_bin.wasm',
    'selfie_segmentation_solution_wasm_bin.js', 'selfie_segmentation_solution_wasm_bin.wasm',
  ];
  const types: Record<string, string> = { js: 'text/javascript', wasm: 'application/wasm' };
  return {
    name: 'cutout-files',
    configureServer(server) {
      server.middlewares.use('/cutout', (req, res, next) => {
        const name = (req.url ?? '').slice(1).split('?')[0];
        if (!files.includes(name)) return next();
        res.setHeader('Content-Type', types[name.split('.').pop()!] ?? 'application/octet-stream');
        res.end(readFileSync(new URL(name, dir)));
      });
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `cutout/${f}`, source: readFileSync(new URL(f, dir)) });
    },
  };
}

/** Vercel, Netlify and Cloudflare Pages announce their own address; anywhere else, set SITE_URL. */
function siteUrl(): Plugin {
  const env = process.env;
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const url = (env.SITE_URL || vercel || env.URL || env.CF_PAGES_URL || '').replace(/\/$/, '');
  return { name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', url) };
}

export default defineConfig({
  plugins: [react(), cutoutFiles(), siteUrl()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
