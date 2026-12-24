# Daub

![A heart, half painted in petals and half written in “I love you”](public/og.jpg)

Turn a photo into a painting that paints itself, or into a portrait made of up to 1.5 million words. Join several photos into one film, print a letter as a gift, or make a phone wallpaper.

**Private by design.** Everything runs in your browser. Photos are never uploaded, and there is no account and no tracking.

## Run it

```bash
npm install
npm run dev
```

Needs a recent Node.js. Opens in any browser with WebGPU or WebGL2.

## What it does

- **Twenty looks**: twelve painted (Petals, Oil, Pencil, Blossom, Palette knife, Pop art...) and eight written in your own words, in any language or emoji (Handwritten, Neon, Newsprint, Confetti...).
- **Photo film**: two to eight photos in one film. The strokes of each picture fly off and form the next.
- **Gift**: a whole letter, up to 4,000 characters, written across the portrait in reading order, with a name and a small line under it. Five papers.
- **Background**: one button removes the background or brings the full photo back. The choice sticks.
- **Faces**: found wherever they are in the photo, also small or off to the side, and painted with the finest strokes.
- **Cut-out brush**: paint to keep or remove parts. It stops at edges, and works on pets and objects too.
- **Animation**: every look opens close on the face and pulls back as the picture fills in.
- **Touch**: drag to stir the paint, pinch or double-tap to zoom, hold to see the photo, or rub to paint it yourself.
- **Camera**: the live picture is already painted before you press the shutter.
- **Save**: a 1080 x 1920 film with an optional caption, a picture up to 8192 px (4096 on phones), a phone wallpaper with room for the clock, a round profile pic, or a print: A4, A3 or 8 x 10 in, as a PDF at exact size or a JPG.
- **Music**: tap a mood for one of twelve free songs, or use your own, and slide to the part you want. Photo films can change pictures on the beat.
- **Share**: on phones, send the result straight to Instagram, WhatsApp or any other app from the share menu.

Colour, detail, background and film length are under Adjust. Everything else is one level down, under Fine-tune.

Shortcuts: Space plays, Cmd/Ctrl+Z undoes, paste or drop photos anywhere.

## How it works

| File | Job |
| --- | --- |
| `src/engine/gen/paint.ts` | Lays strokes, compares with the photo, adds smaller ones only where it is still wrong |
| `src/engine/gen/running.ts` | Runs whole phrases along hair, jaw and folds; also the typed page and gift letters |
| `src/engine/gen/words.ts` | Splits word tiles where the photo has detail, hitting the requested count |
| `src/engine/cutout.ts` | Finds the person (MediaPipe, served from this site); `gen/image.ts` sharpens the edge |
| `src/engine/faces.ts` | Finds faces (MediaPipe, served from this site), so detail goes where it matters |
| `src/engine/gen/atlas.ts` | Brush textures and word distance fields |
| `src/engine/worker.ts` | Runs all of the above off the main thread |
| `src/engine/webgpu.ts`, `webgl.ts` | Two renderers behind one interface (`gfx.ts`) |
| `src/engine/shaders.ts` | The same shader in WGSL and GLSL; change both together |
| `src/state/settings.ts` | The looks. Add one here and it shows up everywhere |
| `src/engine/compositor.ts` | Camera moves; keeps finished strokes in a layer, so a frame only draws strokes that are moving |
| `src/engine/studio.ts` | Playback, view, gestures, camera |
| `src/engine/film.ts` | Photo films: the timeline, and pairing the strokes of two pictures |
| `src/engine/music.ts` | Opens a song, finds the beat, and mixes it into the finished video |
| `src/engine/maskbrush.ts` | The cut-out brush |
| `src/engine/poster.ts` | Gift page layout, PDF and print density |
| `src/engine/export.ts` | Pictures, wallpapers, prints and video |

WebGPU is used when available. Otherwise, or if the GPU is lost, it uses WebGL2. Force WebGL2 with `?renderer=webgl`.

The camera needs HTTPS or `localhost`, so to try it on a phone, serve it over HTTPS.

## Licence

The code is under the [MIT licence](LICENSE). The sample photo is not covered by it.

The songs in `public/music` are by Rafael Krux and Kevin MacLeod, released as [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) on FreePD.com and shortened here.

---

Made with ♥ by [Raunak](https://github.com/bajrangCoder)
