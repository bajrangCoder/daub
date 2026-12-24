import { cutoutInto, loadCutout } from './cutout';
import { findFaces, frameFaces, type Face } from './faces';
import { Film, type Reel } from './film';
import { balance, clampFrame, cropInto, cropSize, guessFocus } from './photo';
import { GenClient } from './client';
import { Compositor, growTime, type Poke, type Scene, type View } from './compositor';
import { createGfx, preferWebGL } from './gfx';
import { artToPhoto, MaskBrush } from './maskbrush';
import { posterLayout } from './poster';
import { rasterText, textKey } from './text';
import { STRIDE, type Atlas, type GenParams, type TileSet } from './types';
import { genKey, textKind, type Frame, type Settings } from '../state/settings';
import { isGift, useStore } from '../state/store';

export const isTouch = matchMedia('(pointer: coarse)').matches;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
export const NO_TILES: TileSet = { aspect: 1, repeats: [1], own: [1], span: [1], start: [0], page: [0], phrases: [[0]] };

interface Rub {
  src: Uint32Array;
  out: Uint32Array<ArrayBuffer>;
  F: Float32Array;
  /** Float view of `src`; slot 2 is a stroke's half length. */
  sizes: Float32Array;
  starts: Uint32Array;
  next: Uint32Array;
  items: Uint32Array;
  cols: number;
  rows: number;
  taken: Uint8Array;
  count: number;
  uploaded: number;
  clock: number;
  filling: number;
}

interface Spring { x: number; y: number; r: number; s: number; v: number; held: boolean }

/** One photo, with its own cut-out and crop. Ordinary pictures have one; a film has several. */
interface Shot {
  id: number;
  source: HTMLCanvasElement;
  /** Person mask for the whole photo, and what the automatic cut-out found. */
  maskSource: HTMLCanvasElement | null;
  maskAuto: HTMLCanvasElement | null;
  frame: Frame;
  /** Faces in the whole photo, and in the crop. */
  faces: Face[];
  near: [number, number, number][];
  focus: [number, number];
  crop: HTMLCanvasElement;
  cropMask: HTMLCanvasElement;
  url: string;
  sample: boolean;
  /** The painted picture, and the settings it was painted with. */
  scene: Scene | null;
  key: string;
}

export const MAX_SHOTS = 8;
/** Films keep every photo's strokes in memory, so very long texts are trimmed. */
const FILM_WORDS = isTouch ? 40000 : 80000;
let shotId = 1;

/** Owns the picture on screen: generation, playback, view, and every gesture on the canvas. */
export class Studio {
  private comp: Compositor | null = null;
  private client = new GenClient();
  private canvas: HTMLCanvasElement | null = null;
  private shots: Shot[] = [];
  private at = 0;
  /** The painted film, once every photo is ready. */
  film: Film | null = null;
  private onFilm = false;
  private switching = false;
  /** The next photo added starts a new set. */
  private fresh = false;
  /** The camera draws here, so it never touches a photo. */
  private camCrop = document.createElement('canvas');
  private camMask = document.createElement('canvas');
  /** The crop the worker is holding. */
  private sent: HTMLCanvasElement | null = null;
  private brush: MaskBrush | null = null;
  private maskMoved = false;
  private pinched = false;
  private photoRun = 0;
  /** Laid over the stage to fade the old picture out while the new one begins. */
  ghost: HTMLCanvasElement | null = null;
  scene: Scene | null = null;
  tiles: TileSet = NO_TILES;

  private atlases = new Map<string, { atlas: Atlas; tiles: TileSet }>();
  private raf = 0;
  private last = 0;
  private time = 0;
  private speed = 1;
  private playing = false;
  private comparing = false;
  private framing = false;
  private lastDraw = 0;
  /** The settings of the last frame drawn. */
  private drawn: Settings = useStore.getState().settings;

  private fit: View = { s: 1, ox: 0, oy: 0 };
  view: View = { s: 1, ox: 0, oy: 0 };
  private glide: { from: View; to: View; t: number } | null = null;
  private gesturing = false;
  private settle = 0;
  private dpr = 1;
  private inset = { top: 0, right: 0, bottom: 0, left: 0 };

  private pointers = new Map<number, { x: number; y: number; x0: number; y0: number; t0: number }>();
  private pinch: { d: number; x: number; y: number } | null = null;
  private moved = false;
  private lastTap = { t: 0, x: 0, y: 0 };
  private rub: Rub | null = null;
  private hold = 0;
  private springs = new Map<number, Spring>();

  private genBusy = false;
  private genAgain: { play: boolean } | null = null;
  private genSeen = '';
  private sceneMode = useStore.getState().settings.mode;
  private video: HTMLVideoElement | null = null;
  private mirror = false;
  private frameListeners = new Set<() => void>();
  private cropListeners = new Set<() => void>();
  private unsub: () => void;
  onRemount: (() => void) | null = null;

  constructor() {
    this.unsub = useStore.subscribe((s, p) => {
      if (this.switching) return;
      if (s.frame !== p.frame && !this.framing) this.applyFrame(false);
      if (s.pace !== p.pace && this.film) {
        this.film.retime(s.settings, s.pace);
        this.play();
      }
      if (s.panel !== p.panel) this.request();
      if (s.settings !== p.settings) this.onSettings(s.settings, s.lookId !== p.lookId);
      if (s.panel !== p.panel) {
        if (s.panel === 'mask') this.startMask();
        else if (p.panel === 'mask') this.finishMask();
      }
      if (isGift(s) !== isGift(p) || (isGift(s) && s.card !== p.card)) this.layout();
      if (s.rub !== p.rub && !s.live) {
        if (s.rub) this.startRub();
        else if (this.rub) this.fillRub();
      }
    });
  }

  private get shot(): Shot | undefined {
    return this.shots[this.at];
  }
  private get source() {
    return this.shot?.source ?? null;
  }
  private get maskSource() {
    return this.shot?.maskSource ?? null;
  }
  private set maskSource(c: HTMLCanvasElement | null) {
    if (this.shot) this.shot.maskSource = c;
  }
  private get maskAuto() {
    return this.shot?.maskAuto ?? null;
  }
  /** The framed photo being worked on, and its cut-out. */
  get crop() {
    return this.video || !this.shot ? this.camCrop : this.shot.crop;
  }
  get cropMask() {
    return this.video || !this.shot ? this.camMask : this.shot.cropMask;
  }

  // ---- setup -------------------------------------------------------------

  async attach(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gfx = await createGfx(canvas);
    if (this.canvas !== canvas) return gfx.destroy();
    this.comp = new Compositor(gfx);
    gfx.onLost = () => {
      // The GPU went away. Start over on a fresh canvas with the safer renderer.
      preferWebGL();
      this.detach();
      this.onRemount?.();
    };
    useStore.getState().ui({ backend: gfx.backend });
    this.layout();
    if (this.crop.width > 1 && this.source) gfx.setPhoto(this.crop, this.mask);
    if (this.scene) this.comp.setScene(this.scene);
    this.film?.reset();
    this.request();
  }

  detach() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.comp?.destroy();
    this.comp = null;
    this.canvas = null;
  }

  dispose() {
    this.detach();
    this.stopLive();
    this.unsub();
    this.client.dispose();
  }

  onFrame(f: () => void) {
    this.frameListeners.add(f);
    return () => void this.frameListeners.delete(f);
  }
  onCrop(f: () => void) {
    this.cropListeners.add(f);
    return () => void this.cropListeners.delete(f);
  }

  // ---- photo -------------------------------------------------------------

  private get mask() {
    return this.maskSource || this.video ? this.cropMask : null;
  }

  /** Cuts the person out first, then paints. `ready` is a finished mask, for the sample. */
  async setPhoto(src: HTMLCanvasElement, sample = false, ready: HTMLCanvasElement | null = null) {
    if (useStore.getState().film && !sample) {
      await this.addShot(src);
      return this.filmChanged(true);
    }
    const run = ++this.photoRun;
    const shot = await this.makeShot(src, sample, ready, 'Looking at your photo…', () => run === this.photoRun);
    if (!shot) return;
    this.brush = null;
    this.shots = [shot];
    this.show(0);
    this.applyFrame(true);
  }

  private async makeShot(src: HTMLCanvasElement, sample: boolean, ready: HTMLCanvasElement | null, says: string, wanted: () => boolean): Promise<Shot | null> {
    const { ui, frame } = useStore.getState();
    ui({ working: says });
    const faces = ready ? [] : await this.lookForFaces(src);
    const mask = ready ?? (await this.findPerson(src, faces).catch((e) => (console.warn('No cut-out', e), null)));
    if (!wanted()) return null;
    balance(src, mask);
    const shot: Shot = {
      id: shotId++, source: src, maskSource: mask, maskAuto: mask, sample,
      frame: { ...frame, zoom: 1, x: 0.5, y: 0.5, turns: 0, flip: false },
      faces, near: [], focus: [0.5, 0.42], crop: document.createElement('canvas'), cropMask: document.createElement('canvas'), url: '', scene: null, key: '',
    };
    this.frameShot(shot);
    return shot;
  }

  /** Cuts a photo to its frame. The painting has to be made again after this. */
  private frameShot(shot: Shot) {
    cropInto(shot.crop, shot.source, shot.frame);
    if (shot.maskSource) cropInto(shot.cropMask, shot.maskSource, shot.frame, [shot.crop.width, shot.crop.height]);
    shot.near = frameFaces(shot.faces, shot.source, shot.frame);
    shot.focus = shot.near.length ? [shot.near[0][0], shot.near[0][1]] : guessFocus(shot.crop, shot.maskSource ? shot.cropMask : null);
    shot.scene = null;
    const c = document.createElement('canvas');
    c.width = c.height = 112;
    const { width: w, height: h } = shot.crop;
    const side = Math.min(w, h) * 0.8;
    const at = (f: number, size: number) => Math.min(size - side, Math.max(0, f * size - side / 2));
    c.getContext('2d')!.drawImage(shot.crop, at(shot.focus[0], w), at(shot.focus[1], h), side, side, 0, 0, 112, 112);
    shot.url = c.toDataURL('image/jpeg', 0.8);
  }

  /** Makes photo `i` the one that Crop, the cut-out brush and Save work on. */
  private show(i: number) {
    const before = this.shot;
    this.at = Math.max(0, Math.min(this.shots.length - 1, i));
    const shot = this.shot;
    if (!shot) return;
    const { settings, panel, past, future } = useStore.getState();
    const own = before === shot ? {} : { past: past.map((p) => ({ ...p, frame: shot.frame })), future: future.map((p) => ({ ...p, frame: shot.frame })) };
    const next = { ...settings, focus: shot.focus };
    this.switching = true;
    this.genSeen = genKey(next);
    useStore.setState({
      settings: next, frame: shot.frame, person: !!shot.maskSource, isSample: shot.sample, rub: false, panel: panel === 'crop' ? panel : 'looks',
      shot: this.at, shots: this.shots.map(({ id, url }) => ({ id, url })), ...own,
    });
    this.switching = false;
    if (shot.scene) this.scene = shot.scene;
  }

  // ---- several photos ------------------------------------------------------

  /** `fresh` starts with no photos; otherwise the film begins with the one on screen. */
  startFilm(fresh = false) {
    const s = useStore.getState();
    this.photoRun++;
    this.fresh = fresh;
    if (isGift(s)) s.pickLook(s.before);
    s.ui({ film: true, panel: 'looks', rub: false });
    if (!fresh) this.filmChanged(true);
  }

  leaveFilm() {
    useStore.getState().ui({ film: false, panel: 'looks' });
    this.film = null;
    this.onFilm = false;
    this.show(this.at);
    if (this.shot) this.applyFrame(true);
  }

  /** Adds a photo at the end. Call `filmChanged` when all are in. */
  async addShot(src: HTMLCanvasElement, says = 'Looking at your photo…') {
    const { ui } = useStore.getState();
    if (this.shots.length >= MAX_SHOTS && !this.fresh) return ui({ notice: `A film can hold ${MAX_SHOTS} photos.` });
    const shot = await this.makeShot(shrink(src, 1800), false, null, says, () => useStore.getState().film);
    if (!shot) return;
    // The sample only keeps the screen from being empty.
    if (this.fresh || (this.shots.length === 1 && this.shots[0].sample)) {
      this.shots = [];
      this.at = 0;
      this.film = null;
      this.fresh = false;
    }
    this.shots.push(shot);
    ui({ shots: this.shots.map(({ id, url }) => ({ id, url })) });
  }

  filmChanged(play: boolean) {
    if (!this.shots.length) return;
    this.show(this.at);
    this.cropListeners.forEach((f) => f());
    if (this.shots.length < 2) {
      this.film = null;
      return this.applyFrame(play);
    }
    void this.regenerate(play);
  }

  selectShot(i: number) {
    this.pause();
    this.show(i);
    if (this.film) this.time = this.film.spot(this.at);
    if (!this.showsFilm) this.putBack();
    this.layout();
  }

  moveShot(by: number) {
    const to = this.at + by;
    if (to < 0 || to >= this.shots.length) return;
    const [shot] = this.shots.splice(this.at, 1);
    this.shots.splice(to, 0, shot);
    this.at = to;
    this.pause();
    this.filmChanged(false);
  }

  removeShot() {
    if (this.shots.length < 2) return;
    this.shots.splice(this.at, 1);
    this.at = Math.min(this.at, this.shots.length - 1);
    this.pause();
    this.filmChanged(false);
  }

  /** The whole film is on screen, not one of its photos. */
  private get showsFilm() {
    const s = useStore.getState();
    return !!this.film && s.film && !s.live && !this.brush && s.panel !== 'crop' && s.panel !== 'mask';
  }

  /** Back to the single picture after the film was drawn on the same canvas. */
  private putBack() {
    if (!this.comp || !this.shot || this.video) return;
    this.comp.gfx.setPhoto(this.crop, this.mask);
    if (this.scene) this.comp.setScene(this.scene);
  }

  /** Paints every photo that changed, then joins them. */
  private async makeFilm(play: boolean) {
    const s = useStore.getState().settings;
    const { atlas, tiles } = await this.atlasFor(s);
    const words = Math.min(s.words, FILM_WORDS);
    const all = [...this.shots];
    const t0 = performance.now();
    for (const [i, shot] of all.entries()) {
      const key = genKey({ ...s, focus: shot.focus, words });
      if (shot.scene && shot.key === key) continue;
      if (performance.now() - t0 > 350) useStore.getState().ui({ working: `Painting photo ${i + 1} of ${all.length}…` });
      const aspect = shot.crop.width / shot.crop.height;
      this.sendPhoto(shot);
      const r = await this.client.generate({
        mode: s.mode, aspect, seed: s.seed, order: s.order, focus: shot.focus, faces: shot.near, live: false, cut: s.cut,
        brush: s.brush, strokes: s.strokes, size: s.size, loose: s.loose, words, layout: s.layout, tiles,
      });
      // A newer look was picked: that run takes over.
      if (this.genAgain?.play || !useStore.getState().film) return;
      shot.scene = { data: r.data, count: r.count, aspect, duration: s.seconds, atlas, live: false };
      shot.key = key;
      if (i === this.at) useStore.getState().ui({ count: r.count, phrases: r.phrases });
    }
    const now = useStore.getState();
    // Photos came or went meanwhile; the next run has them.
    if (now.live || !now.film || now.settings.mode !== s.mode || all.some((shot, i) => shot !== this.shots[i] || !shot.scene)) return;
    if (play && this.onFilm) this.fadeOut();
    this.sceneMode = s.mode;
    this.tiles = tiles;
    this.scene = this.shot!.scene;
    const reels = all.map((shot): Reel => ({ scene: shot.scene!, photo: shot.crop, mask: shot.maskSource ? shot.cropMask : null, focus: shot.focus }));
    this.film = new Film(reels, now.settings, now.pace);
    if (!this.showsFilm) this.putBack();
    this.layout();
    if (play) this.play();
    else if (!this.playing) this.time = this.showsFilm ? this.film.spot(this.at) : this.end;
    this.request();
  }

  private sendPhoto(shot: Shot) {
    const { width, height } = shot.crop;
    const read = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height);
    this.sent = shot.crop;
    void this.client.photo(read(shot.crop), shot.maskSource && read(shot.cropMask)).catch(() => {});
  }

  private async lookForFaces(src: HTMLCanvasElement): Promise<Face[]> {
    try {
      // Both models unpack through the same globals, so this one waits its turn.
      await soon(loadCutout().catch(() => null));
      return await soon(findFaces(src));
    } catch (e) {
      console.warn('No face search', e);
      return [];
    }
  }

  /** The person mask of one part of a photo, and how much of that part it covers. */
  private async segment(src: HTMLCanvasElement, x: number, y: number, width: number, height: number) {
    const k = Math.min(1, 720 / Math.max(width, height));
    const w = Math.round(width * k);
    const h = Math.round(height * k);
    const small = document.createElement('canvas');
    small.width = w;
    small.height = h;
    const ctx = small.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, x, y, width, height, 0, 0, w, h);
    const raw = document.createElement('canvas');
    let soft!: ImageData;
    // The model's first answer can come back blank on phones; ask once more before believing it.
    for (let i = 0; i < 2; i++) {
      await soon(cutoutInto(raw, small, w, h));
      soft = raw.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h);
      if (soft.data.some((v, j) => j % 4 === 0 && v > 128)) break;
    }
    const px = new Uint8ClampedArray(await this.client.refine(ctx.getImageData(0, 0, w, h), soft));
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += px[i];
    ctx.putImageData(new ImageData(px, w, h), 0, 0);
    return { mask: small, cover: sum / (w * h * 255) };
  }

  /**
   * Looks at the whole photo, then closely around each face that was missed. `far` also takes
   * people so small that cutting them out is only right when someone asks for it.
   */
  private async findPerson(src: HTMLCanvasElement, faces: Face[], far = false): Promise<HTMLCanvasElement | null> {
    const { width: W, height: H } = src;
    const { mask, cover } = await this.segment(src, 0, 0, W, H);
    const whole = cover >= 0.04 && cover <= 0.97;
    const ctx = mask.getContext('2d', { willReadFrequently: true })!;
    const k = mask.width / W;
    const missed = faces.filter((f) => {
      if (!far && f.r < H * 0.05) return false;
      return !whole || ctx.getImageData(Math.min(mask.width - 1, Math.max(0, f.x * k)), Math.min(mask.height - 1, Math.max(0, f.y * k)), 1, 1).data[0] < 128;
    });
    if (!missed.length) return whole ? mask : null;
    const all = document.createElement('canvas');
    const q = Math.min(1, 1080 / Math.max(W, H));
    all.width = Math.round(W * q);
    all.height = Math.round(H * q);
    const out = all.getContext('2d', { willReadFrequently: true })!;
    out.fillRect(0, 0, all.width, all.height);
    if (whole) out.drawImage(mask, 0, 0, all.width, all.height);
    out.globalCompositeOperation = 'lighten';
    let found = whole;
    for (const f of missed.slice(0, 5)) {
      const x0 = Math.max(0, f.x - f.r * 7);
      const y0 = Math.max(0, f.y - f.r * 3);
      const w = Math.min(W, f.x + f.r * 7) - x0;
      const h = Math.min(H, f.y + f.r * 19) - y0;
      const part = await this.segment(src, x0, y0, w, h);
      if (part.cover < 0.03 || part.cover > 0.97) continue;
      out.drawImage(part.mask, x0 * q, y0 * q, w * q, h * q);
      found = true;
    }
    out.globalCompositeOperation = 'source-over';
    return found ? all : null;
  }

  /** For the button: tries harder than on opening, and hands over the brush if nobody turns up. */
  async removeBackground() {
    const { shot } = this;
    const { ui } = useStore.getState();
    if (!shot) return;
    ui({ working: 'Finding the person…' });
    if (!shot.faces.length) shot.faces = await this.lookForFaces(shot.source);
    const mask = await this.findPerson(shot.source, shot.faces, true).catch(() => null);
    if (this.shot !== shot) return;
    ui({ working: null });
    if (!mask) return ui({ panel: 'mask', rub: false, notice: 'No person found here. Paint over what you want to keep.' });
    shot.maskSource = shot.maskAuto = mask;
    const { settings } = useStore.getState();
    this.switching = true;
    useStore.setState({ person: true, settings: { ...settings, cut: true } });
    this.switching = false;
    this.applyFrame(true);
  }

  private applyFrame(play: boolean) {
    const { shot } = this;
    if (!shot) return;
    const { frame, film } = useStore.getState();
    shot.frame = frame;
    this.frameShot(shot);
    // One film, one shape.
    if (film)
      for (const other of this.shots)
        if (other.frame.format !== frame.format) {
          other.frame = { ...other.frame, format: frame.format };
          this.frameShot(other);
        }
    this.comp?.gfx.setPhoto(this.crop, this.mask);
    this.film?.reset();
    this.sendPhoto(shot);
    useStore.setState({ shots: this.shots.map(({ id, url }) => ({ id, url })) });
    const settings = { ...useStore.getState().settings, focus: shot.focus };
    // Mark it as handled, or the settings listener would paint the same picture a second time.
    this.genSeen = genKey(settings);
    useStore.setState({ settings });
    void this.regenerate(play);
    this.cropListeners.forEach((f) => f());
  }

  private cropTheMask(frame: Frame) {
    if (this.maskSource) cropInto(this.cropMask, this.maskSource, frame, [this.crop.width, this.crop.height]);
  }

  // ---- generation --------------------------------------------------------

  private onSettings(s: Settings, fresh: boolean) {
    this.comp?.invalidate();
    if (this.scene && !this.rub) this.scene.duration = s.seconds;
    this.film?.retime(s, useStore.getState().pace);
    if (genKey(s) !== this.genSeen) void this.regenerate(fresh);
    else {
      if (fresh) this.play();
      this.request();
    }
  }

  private async atlasFor(s: Settings) {
    const key = s.mode === 'paint' ? `brush:${s.brush}` : textKey(s.text, s.font, textKind(s, useStore.getState().live));
    let hit = this.atlases.get(key);
    if (!hit) {
      if (s.mode === 'paint') hit = { atlas: await this.client.brush(s.brush), tiles: NO_TILES };
      else {
        const p = await rasterText(s.text, s.font, textKind(s, useStore.getState().live));
        hit = { atlas: await this.client.text(p.key, p.width, p.height, p.layers), tiles: p.tiles };
      }
      this.atlases.set(key, hit);
      if (this.atlases.size > 8) this.atlases.delete(this.atlases.keys().next().value!);
    }
    return hit;
  }

  /** Runs one job at a time and always finishes on the newest settings. */
  private async regenerate(play: boolean) {
    const live = useStore.getState().live;
    if (!this.source && !live) return;
    this.genSeen = genKey(useStore.getState().settings);
    if (this.genBusy) {
      this.genAgain = { play: play || !!this.genAgain?.play };
      return;
    }
    this.genBusy = true;
    // Quick jobs stay silent; only slow ones say so.
    const slow = setTimeout(() => useStore.getState().ui({ working: 'Mixing colours…' }), 350);
    try {
      if (useStore.getState().film && this.shots.length > 1 && !live) return await this.makeFilm(play);
      const s = useStore.getState().settings;
      const { atlas, tiles } = await this.atlasFor(s);
      if (!live && this.shot && this.sent !== this.crop) this.sendPhoto(this.shot);
      const aspect = this.crop.width / this.crop.height;
      const params: GenParams = {
        mode: s.mode, aspect, seed: s.seed, order: s.order, focus: s.focus, faces: live ? [] : this.shot?.near ?? [], live, cut: s.cut,
        brush: s.brush, strokes: s.strokes, size: s.size, loose: s.loose,
        words: isTouch ? Math.min(s.words, 400000) : s.words, layout: s.layout, tiles,
      };
      const r = await this.client.generate(params);
      // Skip results that no longer match the screen: another look, or the camera, was picked meanwhile.
      const now = useStore.getState();
      if (now.live === live && now.settings.mode === s.mode && (!this.genAgain?.play || !this.scene)) {
        this.sceneMode = s.mode;
        this.rub = null;
        if (play && !live) this.fadeOut();
        this.tiles = tiles;
        this.scene = { data: r.data, count: r.count, aspect, duration: s.seconds, atlas, live };
        this.comp?.setScene(this.scene);
        this.film?.reset();
        this.layout();
        now.ui({ count: r.count, phrases: r.phrases });
        if (now.rub && !live) this.startRub();
        else if (live) this.time = 1e6;
        else if (play) this.play();
        else if (!this.playing) this.time = this.end;
        this.request();
      }
    } catch (e) {
      console.error(e);
      useStore.getState().ui({ notice: 'Something went wrong while painting. Try another style.' });
    } finally {
      clearTimeout(slow);
      this.genBusy = false;
      const again = this.genAgain;
      this.genAgain = null;
      if (again) void this.regenerate(again.play);
      else useStore.getState().ui({ working: null });
    }
  }

  /** Copies what is on screen into the ghost layer and lets it fade. */
  private fadeOut() {
    const { ghost: g, canvas: c, comp } = this;
    if (!g || !c || !comp?.scene || reducedMotion.matches) return;
    g.width = c.width;
    g.height = c.height;
    // Draw and copy in one go: a WebGPU canvas is only readable right after drawing.
    if (this.onFilm && this.film) this.film.draw(comp, this.drawn, (i) => this.viewFor(i), this.time);
    else comp.draw(this.drawn, this.view, this.time);
    g.getContext('2d')!.drawImage(c, 0, 0);
    g.getAnimations().forEach((a) => a.cancel());
    g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 900, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
  }

  // ---- playback ----------------------------------------------------------

  private get end() {
    if (this.showsFilm) return this.film!.total;
    return (this.scene?.duration ?? 1) + growTime(useStore.getState().settings);
  }
  get progress() {
    return this.scene ? Math.min(1, this.time / this.end) : 0;
  }

  play() {
    if (!this.scene || this.scene.live) return;
    if (this.rub) this.endRub();
    if (reducedMotion.matches) {
      this.time = this.end;
      return this.request();
    }
    this.time = 0;
    this.resume();
  }

  /** Continue, or start again from the beginning when finished. */
  resume() {
    if (!this.scene || this.rub) return;
    if (this.time >= this.end) this.time = 0;
    this.playing = true;
    this.speed = 1;
    useStore.getState().ui({ playing: true });
    this.request();
  }
  pause() {
    this.playing = false;
    useStore.getState().ui({ playing: false });
  }
  seek(p: number) {
    if (this.rub) return;
    this.pause();
    this.time = p * this.end;
    this.request();
  }

  compare(on: boolean) {
    this.comparing = on;
    this.request();
  }

  request() {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.raf = 0;
    if (!this.comp) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    let more = false;
    let s = useStore.getState().settings;
    // Under a finger, paint must appear right there: no drifting in, no camera move.
    if (this.rub) s = { ...s, move: 'draw', close: 1 };

    if (this.playing) {
      this.time += dt * this.speed;
      if (this.time >= this.end) {
        this.time = this.end;
        this.pause();
      } else more = true;
    }
    if (this.rub) more = this.stepRub(dt) || more;
    if (this.glide) {
      const g = this.glide;
      g.t = Math.min(1, g.t + dt / 0.28);
      const e = 1 - Math.pow(1 - g.t, 3);
      // Interpolate scale geometrically so zooming feels even.
      const sc = g.from.s * Math.pow(g.to.s / g.from.s, e);
      const k = Math.abs(g.to.s - g.from.s) < 1e-3 ? e : (sc - g.from.s) / (g.to.s - g.from.s);
      this.view = { s: sc, ox: g.from.ox + (g.to.ox - g.from.ox) * k, oy: g.from.oy + (g.to.oy - g.from.oy) * k };
      if (g.t >= 1) {
        this.view = g.to;
        this.glide = null;
      } else more = true;
      this.viewChanged();
    }
    more = this.stepSprings(dt) || more;
    if (this.scene?.live && this.video) {
      this.drawVideo();
      more = true;
    }

    const heavy = (this.scene?.count ?? 0) > 40000;
    const moving = this.gesturing || !!this.glide;
    // Huge pictures stretch the last frame while fingers move, and refresh several times a second.
    const reuse = moving && heavy && now - this.lastDraw < 120;
    const film = this.showsFilm ? this.film : null;
    if (this.onFilm !== !!film) {
      // Moving between the film and one of its photos.
      this.onFilm = !!film;
      if (film) {
        film.reset();
        if (!this.playing) this.time = film.spot(this.at);
      } else {
        this.pause();
        this.putBack();
        this.time = this.end;
      }
    }
    // Loose strokes fade towards the panel; a framed photo keeps its edge.
    if (this.canvas) this.canvas.style.maskImage = film?.framed(this.time, s.cut) ? 'none' : '';
    if (this.scene) {
      this.comp.masking = !!this.brush;
      if (this.brush && this.maskMoved) {
        this.maskMoved = false;
        this.cropTheMask(useStore.getState().frame);
        this.comp.gfx.setPhoto(this.crop, this.cropMask);
      }
      // Until the new look is ready, the old picture keeps its old look: words can't be drawn as petals.
      const look = this.sceneMode === s.mode ? s : this.drawn;
      if (this.comparing || this.framing || this.brush) this.comp.drawPhoto(s, film ? this.viewFor(film.shotAt(this.time)) : this.view);
      else if (film) film.draw(this.comp, look, (i) => this.viewFor(i), this.time);
      else this.comp.draw(look, this.view, this.time, reuse);
      this.drawn = look;
    }
    if (!reuse) this.lastDraw = now;
    this.frameListeners.forEach((f) => f());
    if (more) this.request();
  };

  // ---- view --------------------------------------------------------------

  /** Leaves room for floating controls. CSS pixels. */
  setInset(i: typeof this.inset) {
    this.inset = i;
    this.layout();
  }

  layout() {
    const c = this.canvas;
    if (!c || !this.comp) return;
    const r = c.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const cap = Math.sqrt((isTouch ? 3.2e6 : 6e6) / (r.width * r.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2, cap);
    const W = Math.round(r.width * this.dpr);
    const H = Math.round(r.height * this.dpr);
    if (W !== this.comp.width || H !== this.comp.height) this.comp.resize(W, H);
    const A = this.scene?.aspect ?? (this.crop.width / this.crop.height || 1);
    const i = this.inset;
    const w = r.width - i.left - i.right;
    const h = r.height - i.top - i.bottom;
    let fit = this.fitFor(A, r);
    const s = fit.s;
    const page = this.pageLayout();
    if (page) {
      // A gift is shown as the whole sheet, so the picture takes its place on the page.
      const pw = Math.min(w, h / Math.SQRT2) * this.dpr;
      const x = (i.left + w / 2) * this.dpr - pw / 2;
      const y = (i.top + h / 2) * this.dpr - (pw * Math.SQRT2) / 2;
      fit = { s: page.art.s * pw, ox: Math.round(x + page.art.x * pw), oy: Math.round(y + page.art.y * pw) };
    }
    const zoomed = this.view.s > this.fit.s * 1.02 && this.fit.s > 1;
    if (zoomed) {
      const k = this.view.s / this.fit.s;
      const cx = (W / 2 - this.view.ox) / this.view.s;
      const cy = (H / 2 - this.view.oy) / this.view.s;
      this.view = { s: s * k, ox: W / 2 - cx * s * k, oy: H / 2 - cy * s * k };
    } else {
      this.glide = null;
      this.view = fit;
    }
    this.fit = fit;
    this.viewChanged();
    this.request();
  }

  /** Centred and as large as the space allows. */
  private fitFor(A: number, r: { width: number; height: number }): View {
    const i = this.inset;
    const w = r.width - i.left - i.right;
    const h = r.height - i.top - i.bottom;
    const s = Math.max(10, Math.min(h, w / A)) * this.dpr;
    return {
      s,
      ox: Math.round((i.left + w / 2) * this.dpr - (s * A) / 2),
      oy: Math.round((i.top + h / 2) * this.dpr - s / 2),
    };
  }

  /** Photo `i` of the film, moved and zoomed the way the screen is now. */
  private viewFor(i: number): View {
    const { fit, view, comp } = this;
    const f = this.fitFor(this.film!.reels[i].scene.aspect, { width: comp!.width / this.dpr, height: comp!.height / this.dpr });
    const k = view.s / fit.s;
    return { s: f.s * k, ox: view.ox + (f.ox - fit.ox) * k, oy: view.oy + (f.oy - fit.oy) * k };
  }

  /** The gift page around the art, or null for ordinary looks. */
  pageLayout() {
    const s = useStore.getState();
    if (!isGift(s) || s.live) return null;
    return posterLayout(this.scene?.aspect ?? (this.crop.width / this.crop.height || 1), s.card.title.trim(), s.card.line.trim());
  }
  /** Where that page sits on screen, in CSS pixels. */
  get page() {
    const l = this.pageLayout();
    if (!l) return null;
    const w = this.view.s / l.art.s;
    return { x: (this.view.ox - l.art.x * w) / this.dpr, y: (this.view.oy - l.art.y * w) / this.dpr, w: w / this.dpr, l };
  }

  /** Where the art sits on screen, in CSS pixels. */
  get rect() {
    const A = this.scene?.aspect ?? 1;
    const d = this.dpr;
    return { x: this.view.ox / d, y: this.view.oy / d, w: (this.view.s * A) / d, h: this.view.s / d };
  }

  private viewChanged() {
    const zoomed = this.view.s > this.fit.s * 1.02;
    if (zoomed !== useStore.getState().zoomed) useStore.getState().ui({ zoomed });
  }

  private get maxZoom() {
    const s = useStore.getState().settings;
    return s.mode === 'words' ? Math.max(12, Math.sqrt(s.words) / 5) : 12;
  }

  private zoomAt(x: number, y: number, k: number) {
    const min = this.fit.s * 0.7;
    const max = this.fit.s * this.maxZoom;
    const s = Math.min(max, Math.max(min, this.view.s * k));
    k = s / this.view.s;
    this.view = { s, ox: x - (x - this.view.ox) * k, oy: y - (y - this.view.oy) * k };
    this.viewChanged();
  }

  resetView() {
    this.glideTo(this.fit);
  }

  private glideTo(to: View) {
    this.glide = { from: { ...this.view }, to: { ...to }, t: 0 };
    this.request();
  }

  /** Spring back when the picture was pulled too far away. */
  private rest() {
    const v = this.view;
    const A = this.scene?.aspect ?? 1;
    if (v.s <= this.fit.s * 1.02) return this.glideTo(this.fit);
    const W = this.comp?.width ?? 1;
    const H = this.comp?.height ?? 1;
    const w = v.s * A;
    const m = Math.min(W, H) * 0.25;
    const ox = Math.min(W - m, Math.max(m - w, v.ox));
    const oy = Math.min(H - m, Math.max(m - v.s, v.oy));
    if (ox !== v.ox || oy !== v.oy) this.glideTo({ s: v.s, ox, oy });
    else this.request();
  }

  // ---- gestures ----------------------------------------------------------

  private toPx(e: { clientX: number; clientY: number }) {
    const r = this.canvas!.getBoundingClientRect();
    return { x: (e.clientX - r.left) * this.dpr, y: (e.clientY - r.top) * this.dpr };
  }
  private toArt(p: { x: number; y: number }) {
    return { x: (p.x - this.view.ox) / this.view.s, y: (p.y - this.view.oy) / this.view.s };
  }

  private get gestureMode(): 'frame' | 'look' | 'rub' | 'mask' {
    const s = useStore.getState();
    if (s.live) return 'look';
    if (this.brush) return 'mask';
    return s.panel === 'crop' ? 'frame' : s.rub ? 'rub' : 'look';
  }

  private stopHold() {
    clearTimeout(this.hold);
    if (this.comparing) this.compare(false);
  }

  pointerDown(e: PointerEvent) {
    if (!this.scene || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.canvas!.setPointerCapture(e.pointerId);
    const p = this.toPx(e);
    this.pointers.set(e.pointerId, { ...p, x0: p.x, y0: p.y, t0: e.timeStamp });
    this.glide = null;
    if (this.pointers.size === 1) this.moved = this.pinched = false;
    const mode = this.gestureMode;
    this.stopHold();
    if (this.pointers.size === 2) {
      for (const s of this.springs.values()) s.held = false;
      // The first finger was the start of a pinch, not a brush stroke.
      const first = this.pointers.values().next().value!;
      if (mode === 'mask' && !this.pinched && (!this.moved || e.timeStamp - first.t0 < 250)) this.undoMask();
      this.pinched = true;
      this.startPinch();
    } else if (this.pointers.size === 1 && mode === 'look' && !this.playing && !this.scene.live)
      this.hold = window.setTimeout(() => this.compare(true), 420);
    if (this.pointers.size === 2) return;
    if (this.pointers.size > 2) return;
    if (mode === 'rub') this.rubAt(p, p);
    if (mode === 'mask') {
      this.brush!.begin();
      this.maskAt(p, p);
    }
  }

  pointerMove(e: PointerEvent) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const q = this.toPx(e);
    const from = { x: p.x, y: p.y };
    p.x = q.x;
    p.y = q.y;
    if (Math.hypot(q.x - p.x0, q.y - p.y0) > 6 * this.dpr) this.moved = true;
    if (this.moved) this.stopHold();
    const mode = this.gestureMode;
    if (this.pointers.size >= 2) return this.movePinch(mode === 'frame');
    if (!this.moved && mode !== 'rub' && mode !== 'mask') return;
    // The finger left over from a pinch doesn't paint.
    if (this.pinched && (mode === 'mask' || mode === 'rub')) return;
    if (mode === 'mask') return this.maskAt(from, q);
    if (mode === 'rub') return this.rubAt(from, q);
    if (mode === 'frame') return this.moveFrame(q.x - from.x, q.y - from.y, 1);
    // Zoomed in, a finger moves the picture. Otherwise it stirs the paint.
    if (!useStore.getState().zoomed) {
      const s = this.springs.get(e.pointerId);
      if (s?.held) Object.assign(s, this.toArt(q));
      else if (!this.playing) this.pokeDown(e.pointerId, q);
      return this.request();
    }
    this.gesturing = true;
    this.view = { ...this.view, ox: this.view.ox + q.x - from.x, oy: this.view.oy + q.y - from.y };
    this.request();
  }

  pointerUp(e: PointerEvent) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    const compared = this.comparing;
    this.stopHold();
    const spring = this.springs.get(e.pointerId);
    if (spring) spring.held = false;
    this.pinch = null;
    if (this.pointers.size >= 2) this.startPinch();
    if (this.pointers.size > 0) return this.request();

    if (this.framing) this.endFrame();
    const wasMoving = this.gesturing;
    this.gesturing = false;
    if (wasMoving) this.rest();
    const mode = this.gestureMode;
    if (!this.moved && !compared && mode === 'look' && e.type === 'pointerup') {
      const t = this.lastTap;
      if (e.timeStamp - t.t < 320 && Math.hypot(p.x - t.x, p.y - t.y) < 40 * this.dpr) {
        this.lastTap = { t: 0, x: 0, y: 0 };
        this.toggleZoom(p.x, p.y);
      } else this.lastTap = { t: e.timeStamp, x: p.x, y: p.y };
    }
    this.request();
  }

  private toggleZoom(x: number, y: number) {
    if (useStore.getState().zoomed) return this.resetView();
    const start = this.view;
    this.zoomAt(x, y, 3.5);
    const to = this.view;
    this.view = start;
    this.glideTo(to);
  }

  zoomBy(k: number) {
    if (!this.comp) return;
    const start = this.view;
    this.zoomAt(this.comp.width / 2, this.comp.height / 2, k);
    const to = this.view.s <= this.fit.s * 1.02 ? this.fit : this.view;
    this.view = start;
    this.glideTo(to);
  }

  private startPinch() {
    const [a, b] = [...this.pointers.values()];
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  private movePinch(frame: boolean) {
    const g = this.pinch;
    if (!g) return;
    this.moved = true;
    const [a, b] = [...this.pointers.values()];
    const d = Math.max(8, Math.hypot(a.x - b.x, a.y - b.y));
    const x = (a.x + b.x) / 2;
    const y = (a.y + b.y) / 2;
    if (frame) this.moveFrame(x - g.x, y - g.y, d / g.d);
    else {
      this.gesturing = true;
      this.view = { ...this.view, ox: this.view.ox + x - g.x, oy: this.view.oy + y - g.y };
      this.zoomAt(x, y, d / g.d);
    }
    this.pinch = { d, x, y };
    this.request();
  }

  wheel(e: WheelEvent) {
    if (!this.scene) return;
    e.preventDefault();
    const p = this.toPx(e);
    const mouse = e.deltaMode !== 0 || (Math.abs(e.deltaY) >= 80 && e.deltaX === 0);
    const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : mouse ? 0.0022 : 0.005));
    if (this.gestureMode === 'frame') {
      this.moveFrame(0, 0, k);
      clearTimeout(this.settle);
      this.settle = window.setTimeout(() => this.endFrame(), 220);
      return;
    }
    this.glide = null;
    this.gesturing = true;
    if (e.ctrlKey || mouse || !useStore.getState().zoomed) this.zoomAt(p.x, p.y, k);
    else this.view = { ...this.view, ox: this.view.ox - e.deltaX * this.dpr, oy: this.view.oy - e.deltaY * this.dpr };
    this.request();
    clearTimeout(this.settle);
    this.settle = window.setTimeout(() => {
      this.gesturing = false;
      this.rest();
    }, 160);
  }

  // ---- framing -----------------------------------------------------------

  private moveFrame(dx: number, dy: number, k: number) {
    if (!this.source) return;
    this.framing = true;
    const f = useStore.getState().frame;
    const [cw, ch] = cropSize(this.source, f);
    const w = this.view.s * (this.scene?.aspect ?? 1);
    const next: Frame = clampFrame(this.source, {
      ...f,
      zoom: f.zoom * k,
      x: f.x - (dx / w) * cw,
      y: f.y - (dy / this.view.s) * ch,
    });
    useStore.getState().reframe({ zoom: next.zoom, x: next.x, y: next.y });
    cropInto(this.crop, this.source, next);
    this.cropTheMask(next);
    this.comp?.gfx.setPhoto(this.crop, this.mask);
    this.request();
  }

  private endFrame() {
    if (!this.framing) return;
    this.framing = false;
    this.applyFrame(false);
  }

  // ---- cut-out by hand -----------------------------------------------------

  private startMask() {
    if (!this.source || this.brush) return;
    this.pause();
    if (!this.maskSource) {
      const k = Math.min(1, 720 / Math.max(this.source.width, this.source.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(this.source.width * k));
      c.height = Math.max(1, Math.round(this.source.height * k));
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.fillRect(0, 0, c.width, c.height);
      this.maskSource = c;
    } else if (this.maskSource === this.maskAuto) {
      // Paint on a copy, so the automatic cut-out can come back.
      const c = document.createElement('canvas');
      c.width = this.maskAuto.width;
      c.height = this.maskAuto.height;
      c.getContext('2d', { willReadFrequently: true })!.drawImage(this.maskAuto, 0, 0);
      this.maskSource = c;
    }
    this.cropTheMask(useStore.getState().frame);
    this.brush = new MaskBrush(this.maskSource!, this.source);
    this.maskChanged();
  }

  private finishMask() {
    const b = this.brush;
    if (!b) return;
    this.brush = null;
    const empty = b.cover < 0.004;
    if (empty) this.maskSource = null;
    const { settings, ui } = useStore.getState();
    ui({ person: !empty, maskSteps: 0 });
    // Someone who painted a cut-out wants to see it.
    if (!empty && b.steps && !settings.cut) useStore.setState({ settings: { ...settings, cut: true } });
    if (b.steps || empty) this.applyFrame(true);
    else this.request();
  }

  private maskChanged() {
    this.maskMoved = true;
    useStore.getState().ui({ maskSteps: this.brush?.steps ?? 0 });
    this.request();
  }

  private maskAt(a: { x: number; y: number }, b: { x: number; y: number }) {
    const brush = this.brush;
    if (!brush || !this.source) return;
    const { frame, maskTool, maskSize } = useStore.getState();
    const A = this.crop.width / this.crop.height;
    const k = brush.w / this.source.width;
    const at = (p: { x: number; y: number }) => {
      const q = this.toArt(p);
      return artToPhoto(this.source!, frame, q.x / A, q.y);
    };
    const p0 = at(a);
    const p1 = at(b);
    const r = Math.max(1.5, ((maskSize * this.dpr) / this.view.s) * p0.scale * k);
    const n = Math.max(1, Math.ceil((Math.hypot(p1.x - p0.x, p1.y - p0.y) * k) / (r * 0.35)));
    for (let i = 1; i <= n; i++) brush.dab((p0.x + ((p1.x - p0.x) * i) / n) * k, (p0.y + ((p1.y - p0.y) * i) / n) * k, r, maskTool);
    this.maskChanged();
  }

  undoMask() {
    this.brush?.undo();
    this.maskChanged();
  }

  get foundPerson() {
    return !!this.maskAuto;
  }
  /** Back to what was found automatically, or to an empty cut-out. */
  resetMask(toAuto: boolean) {
    const b = this.brush;
    if (!b) return;
    const auto = toAuto && this.maskAuto;
    if (auto) {
      const d = auto.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, b.w, b.h).data;
      b.set(new Uint8ClampedArray(b.m.length).map((_, i) => d[i * 4]));
    } else b.set(null);
    this.maskChanged();
  }

  // ---- poke: push the paint around and let it spring back ------------------

  private pokeDown(id: number, p: { x: number; y: number }) {
    if (this.springs.size >= 4) return;
    this.springs.set(id, { ...this.toArt(p), r: 0.1, s: 0, v: 0, held: true });
    this.request();
  }

  private stepSprings(dt: number) {
    if (!this.springs.size) {
      if (this.comp?.pokes.length) {
        this.comp.pokes = [];
        this.comp.invalidate();
      }
      return false;
    }
    const pokes: Poke[] = [];
    for (const [id, s] of this.springs) {
      const steps = 4;
      for (let i = 0; i < steps; i++) {
        const h = dt / steps;
        s.v += ((s.held ? 0.13 : 0) - s.s) * 190 * h;
        s.v *= Math.exp(-(s.held ? 13 : 7) * h);
        s.s += s.v * h;
      }
      if (!s.held && Math.abs(s.s) < 0.0008 && Math.abs(s.v) < 0.01) this.springs.delete(id);
      else pokes.push({ x: s.x, y: s.y, r: s.r, s: s.s || 1e-6 });
    }
    if (this.comp) this.comp.pokes = pokes;
    return true;
  }

  // ---- rub: paint it with your finger --------------------------------------

  startRub() {
    const sc = this.scene;
    if (!sc || sc.live || !this.comp) return;
    this.pause();
    const n = sc.count;
    const src = new Uint32Array(sc.data);
    const F = new Float32Array(sc.data);
    const rows = 40;
    const cols = Math.max(1, Math.ceil(rows * sc.aspect));
    const cell = (i: number) => {
      const x = Math.min(cols - 1, Math.max(0, Math.floor((F[i * 8] / sc.aspect) * cols)));
      const y = Math.min(rows - 1, Math.max(0, Math.floor(F[i * 8 + 1] * rows)));
      return y * cols + x;
    };
    const starts = new Uint32Array(cols * rows + 1);
    for (let i = 0; i < n; i++) starts[cell(i) + 1]++;
    for (let i = 0; i < cols * rows; i++) starts[i + 1] += starts[i];
    const fill = starts.slice(0, -1);
    const items = new Uint32Array(n);
    // Index order inside a cell is coarse to fine, so more rubbing brings more detail.
    for (let i = 0; i < n; i++) items[fill[cell(i)]++] = i;
    const buf = new ArrayBuffer(n * STRIDE);
    this.rub = {
      src, out: new Uint32Array(buf), F: new Float32Array(buf), sizes: F, starts, next: starts.slice(0, -1), items,
      cols, rows, taken: new Uint8Array(n), count: 0, uploaded: 0, clock: 0, filling: 0,
    };
    this.scene = { ...sc, data: buf, count: 0, duration: 1 };
    this.time = 0;
    this.comp.setScene(this.scene, n);
    this.request();
  }

  private take(r: Rub, i: number) {
    if (r.taken[i]) return;
    r.taken[i] = 1;
    r.out.set(r.src.subarray(i * 8, i * 8 + 8), r.count * 8);
    r.F[r.count * 8 + 4] = r.clock;
    r.count++;
  }

  private rubAt(a: { x: number; y: number }, b: { x: number; y: number }) {
    const r = this.rub;
    if (!r || r.filling) return;
    const p0 = this.toArt(a);
    const p1 = this.toArt(b);
    const A = this.scene!.aspect;
    const rad = 0.085 * Math.pow(this.fit.s / this.view.s, 0.8);
    const steps = Math.min(24, Math.ceil(Math.hypot(p1.x - p0.x, p1.y - p0.y) / (rad * 0.4)) || 1);
    const cw = A / r.cols;
    const ch = 1 / r.rows;
    const size = r.sizes;
    for (let k = 1; k <= steps; k++) {
      const x = p0.x + ((p1.x - p0.x) * k) / steps;
      const y = p0.y + ((p1.y - p0.y) * k) / steps;
      const far = rad * 2.4;
      for (let j = Math.max(0, Math.floor((y - far) / ch)); j <= Math.min(r.rows - 1, Math.floor((y + far) / ch)); j++) {
        for (let i = Math.max(0, Math.floor((x - far) / cw)); i <= Math.min(r.cols - 1, Math.floor((x + far) / cw)); i++) {
          const d = Math.hypot((i + 0.5) * cw - x, (j + 0.5) * ch - y) / rad;
          if (d > 2.4) continue;
          const c = j * r.cols + i;
          // Big strokes nearby that reach under the finger go down first. Otherwise they
          // would land later, on top of detail that is already finished.
          while (r.next[c] < r.starts[c + 1] && size[r.items[r.next[c]] * 8 + 2] > Math.max(0.35, d - 1) * rad)
            this.take(r, r.items[r.next[c]++]);
          if (d > 1) continue;
          const all = r.starts[c + 1] - r.starts[c];
          const n = Math.ceil(all * 0.1 * (1 - d * 0.6));
          for (let q = 0; q < n && r.next[c] < r.starts[c + 1]; q++) this.take(r, r.items[r.next[c]++]);
        }
      }
    }
    this.request();
  }

  /** Let the studio finish whatever the finger did not reach. */
  fillRub() {
    if (this.rub && !this.rub.filling) {
      this.rub.filling = 1e-6;
      this.request();
    }
  }

  private stepRub(dt: number) {
    const r = this.rub!;
    const n = r.taken.length;
    // The clock only runs while something happens, so replays have no dead time.
    const active = r.count < n && (this.pointers.size > 0 || r.filling > 0);
    // Continue from what is on screen, so freshly laid strokes never un-grow.
    if (active) r.clock = Math.max(r.clock, this.time) + dt;
    const settling = r.count > 0 && this.time < r.clock + 0.8;
    if (r.filling && active) {
      const to = Math.min(n, Math.ceil(((r.filling += dt) / 2.2) * n));
      for (let i = Math.floor(((r.filling - dt) / 2.2) * n); i < to; i++) if (i >= 0) this.take(r, i);
    }
    this.time = active ? r.clock : this.time + dt;
    if (r.count > r.uploaded) {
      this.comp!.gfx.patchInstances(r.uploaded, r.out.subarray(r.uploaded * 8, r.count * 8));
      r.uploaded = r.count;
      this.scene!.count = r.count;
    }
    if (r.count >= n && !settling) {
      this.endRub();
      return false;
    }
    return active || settling;
  }

  /** Turn the finger painting into a normal scene, so it can be replayed and exported. */
  private endRub() {
    const r = this.rub;
    if (!r || !this.scene) return;
    for (let i = 0; i < r.taken.length; i++) this.take(r, i);
    const len = Math.max(0.5, r.clock);
    for (let i = 0; i < r.count; i++) r.F[i * 8 + 4] = Math.min(1, r.F[i * 8 + 4] / len);
    this.rub = null;
    this.scene = { ...this.scene, count: r.count, duration: useStore.getState().settings.seconds };
    this.comp?.setScene(this.scene);
    this.time = this.end;
    useStore.getState().ui({ rub: false });
    this.request();
  }

  // ---- camera ------------------------------------------------------------

  startLive(video: HTMLVideoElement, mirror: boolean) {
    this.video = video;
    this.mirror = mirror;
    this.rub = null;
    this.pause();
    this.drawVideo();
    useStore.getState().ui({ live: true, rub: false, panel: 'looks' });
    void this.followPerson();
    void this.regenerate(false);
  }

  stopLive() {
    if (!this.video) return;
    this.video = null;
    useStore.getState().ui({ live: false });
    if (this.source) this.applyFrame(false);
    this.film?.reset();
  }

  /** The camera frame as a full-size photo. */
  capture(): HTMLCanvasElement | null {
    const v = this.video;
    if (!v?.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext('2d')!;
    if (this.mirror) {
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0);
    return c;
  }

  private drawVideo() {
    const v = this.video!;
    if (!v.videoWidth) return;
    const A = v.videoWidth / v.videoHeight;
    // Small on purpose: strokes only need average colours, and uploads stay cheap.
    const H = Math.round(A > 1 ? 320 / A : 320);
    const W = Math.round(H * A);
    const c = this.crop;
    if (c.width !== W || c.height !== H) {
      const first = !this.scene?.live;
      c.width = W;
      c.height = H;
      if (!first) void this.regenerate(false);
    }
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.setTransform(this.mirror ? -1 : 1, 0, 0, 1, this.mirror ? W : 0, 0);
    ctx.drawImage(v, 0, 0, W, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.comp?.gfx.setPhoto(c, this.liveMask ? this.cropMask : null);
  }

  private liveMask = false;

  /** Keeps the cut-out up with the camera, as fast as the device allows. */
  private async followPerson() {
    this.liveMask = false;
    const video = this.video;
    const small = document.createElement('canvas');
    while (this.video && this.video === video) {
      try {
        if (this.crop.width > 1 && this.scene?.live) {
          small.width = this.crop.width;
          small.height = this.crop.height;
          small.getContext('2d')!.drawImage(this.crop, 0, 0);
          await cutoutInto(this.cropMask, small, small.width, small.height);
          this.liveMask = true;
        }
      } catch {
        return;
      }
      await new Promise(requestAnimationFrame);
    }
  }
}

/** A slow download must never hold the picture back. */
function soon<T>(job: Promise<T>): Promise<T> {
  return Promise.race([job, new Promise<never>((_, no) => setTimeout(() => no(new Error('too slow')), 15000))]);
}

/** A smaller copy, or the same canvas when it is small enough. */
function shrink(src: HTMLCanvasElement, max: number) {
  const k = max / Math.max(src.width, src.height);
  if (k >= 1) return src;
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * k);
  c.height = Math.round(src.height * k);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export const studio = new Studio();
if (import.meta.env.DEV) Object.assign(window, { studio, store: useStore });
