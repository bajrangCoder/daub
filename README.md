# Daub

Turn a photo into a painting that paints itself, or into a portrait made of up to 1.5 million words.

```bash
npm install
npm run dev
```

Everything runs in the browser. Photos never leave the device.

## What it does

- **Paint**: six brushes, stroke count, size, gaps, thick paint. Strokes go down coarse to fine.
- **Words**: any text, language or emoji; mixed sizes, rows, along the face, or confetti. Zoom in and every word is sharp.
- **Touch**: pinch and double-tap to zoom, rub to paint it yourself, push the paint around, drag to reframe.
- **Camera**: the live picture is already painted before you press the shutter.
- **Save**: PNG/JPG up to 8192 px (4096 on phones), round profile picture, see-through background, MP4 of the painting process with an optional caption.

Shortcuts: Space plays, Cmd/Ctrl+Z undoes, paste or drop a photo anywhere.

## How it works

| File | Job |
| --- | --- |
| `src/engine/gen/paint.ts` | Lays strokes, compares with the photo, adds smaller ones only where it is still wrong |
| `src/engine/gen/words.ts` | Splits word tiles where the photo has detail, hitting the requested count |
| `src/engine/gen/atlas.ts` | Brush textures and word distance fields |
| `src/engine/worker.ts` | Runs all of the above off the main thread |
| `src/engine/webgpu.ts`, `webgl.ts` | Two renderers behind one interface (`gfx.ts`) |
| `src/engine/shaders.ts` | The same shader in WGSL and GLSL; change both together |
| `src/engine/compositor.ts` | Keeps finished strokes in a layer, so a frame only draws strokes that are moving |
| `src/engine/studio.ts` | Playback, view, gestures, camera |
| `src/engine/export.ts` | Stills and video |

WebGPU is used when available. Otherwise, or if the GPU is lost, it uses WebGL2. Force WebGL2 with `?renderer=webgl`.

The camera needs HTTPS or `localhost`, so to try it on a phone, serve it over HTTPS.
