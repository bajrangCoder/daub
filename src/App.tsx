import { Camera, Film, Gift, ImagePlus, Info, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadCutout } from './engine/cutout';
import { loadFaces } from './engine/faces';
import { readPhoto } from './engine/photo';
import { MAX_SHOTS, studio } from './engine/studio';
import { Thumbs } from './engine/thumbs';
import { isLight, LOOKS } from './state/settings';
import { isGift, useStore } from './state/store';
import { About } from './ui/About';
import { CameraView } from './ui/CameraView';
import { Panel } from './ui/Panel';
import { SaveSheet } from './ui/SaveSheet';
import { Stage } from './ui/Stage';

let started = false;
const GIFT = LOOKS.find((l) => l.gift)!.id;

export function App() {
  const file = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);
  const [over, setOver] = useState(false);
  const [about, setAbout] = useState(false);
  const bg = useStore((s) => s.settings.bg);
  const notice = useStore((s) => s.notice);
  const saving = useStore((s) => s.saving);
  const working = useStore((s) => s.working);
  const gift = useStore(isGift);
  const film = useStore((s) => s.film);
  const { ui } = useStore.getState();

  const open = useCallback(async (f: Blob | null | undefined) => {
    if (!f) return;
    if (f.type && !f.type.startsWith('image/')) return useStore.getState().ui({ notice: 'That file isn’t a photo. Try a JPG or PNG.' });
    try {
      const photo = await readPhoto(f);
      setCamera(false);
      studio.stopLive();
      await studio.setPhoto(photo);
    } catch (e) {
      useStore.getState().ui({ notice: (e as Error).message, working: null });
    }
  }, []);

  /** One photo makes a picture. Several, or any while a film is open, go into the film. */
  const openAll = useCallback(async (list: Iterable<File> | null | undefined) => {
    const files = [...(list ?? [])];
    if (files.length < 2 && !useStore.getState().film) return open(files[0]);
    const photos = files.filter((f) => !f.type || f.type.startsWith('image/'));
    if (!photos.length) return files.length ? ui({ notice: 'Those files aren’t photos. Try JPG or PNG.' }) : undefined;
    setCamera(false);
    studio.stopLive();
    if (!useStore.getState().film) studio.startFilm(true);
    let missed = 0;
    for (const [i, f] of photos.slice(0, MAX_SHOTS).entries()) {
      try {
        await studio.addShot(await readPhoto(f), `Looking at photo ${i + 1} of ${Math.min(photos.length, MAX_SHOTS)}…`);
      } catch {
        missed++;
      }
      if (!useStore.getState().film) return;
    }
    ui({ working: null });
    if (missed) ui({ notice: missed === 1 ? 'One photo couldn’t be opened. Try it as a JPG.' : `${missed} photos couldn’t be opened. Try them as JPGs.` });
    else if (photos.length > MAX_SHOTS) ui({ notice: `A film can hold ${MAX_SHOTS} photos, so the first ${MAX_SHOTS} are in.` });
    studio.filmChanged(true);
  }, [open, ui]);

  useEffect(() => {
    if (started) return;
    started = true;
    const thumbs = new Thumbs();
    studio.onCrop(thumbs.refresh);
    useStore.subscribe((s, p) => {
      if (s.settings.cut !== p.settings.cut && s.person) thumbs.refresh();
    });
    const get = (n: string) => fetch(`${import.meta.env.BASE_URL}samples/${n}`).then((r) => r.blob()).then(readPhoto);
    void Promise.all([get('portrait.jpg'), get('portrait-mask.png')])
      .then(([photo, mask]) => {
        const s = useStore.getState();
        if (!s.live && s.isSample) return studio.setPhoto(photo, true, mask);
      })
      .catch(() => ui({ working: null }));
    // Fetch the cut-out and face models while the sample plays, so the first real photo is quick.
    setTimeout(() => void loadCutout().catch(() => {}).then(loadFaces).catch(() => {}), 4000);
  }, [ui]);

  // The page takes the colour of the picture, so the art has no edges.
  useEffect(() => {
    document.documentElement.style.setProperty('--bg', bg);
    document.documentElement.dataset.tone = isLight(bg) ? 'light' : 'dark';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg);
  }, [bg]);

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith('image/'));
      if (f.length) void openAll(f);
    };
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const s = useStore.getState();
      if (el.matches('input[type=text], textarea') || s.saving || el.closest('dialog')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (s.panel === 'mask') studio.undoMask();
        else if (e.shiftKey) s.redo();
        else s.undo();
      } else if (e.key === ' ' && s.panel !== 'mask' && !el.closest('button, input, summary')) {
        e.preventDefault();
        if (s.playing) studio.pause();
        else studio.resume();
      }
    };
    window.addEventListener('paste', paste);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('paste', paste);
      window.removeEventListener('keydown', key);
    };
  }, [openAll]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => ui({ notice: null }), 6000);
    return () => clearTimeout(t);
  }, [notice, ui]);

  const pick = () => file.current?.click();
  const closeAbout = useCallback(() => setAbout(false), []);
  const closeCamera = useCallback(() => setCamera(false), []);
  return (
    <div
      className="app"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void openAll(e.dataTransfer.files); }}
    >
      <header className="top">
        <h1>Daub</h1>
        <button type="button" className="icon info" aria-label="About and privacy" title="About and privacy" onClick={() => setAbout(true)}><Info /></button>
        <span className="working" data-on={working ? '' : undefined} role="status">{working}</span>
        {!gift && !film && !camera && (
          <button type="button" className="quiet" onClick={() => studio.startFilm()}><Film /> Film</button>
        )}
        {!gift && !film && !camera && (
          <button type="button" className="quiet" onClick={() => { ui({ panel: 'looks' }); useStore.getState().pickLook(GIFT); }}><Gift /> Gift</button>
        )}
        <button type="button" className="icon" aria-label="Open camera" title="Camera" disabled={camera} onClick={() => setCamera(true)}><Camera /></button>
        <button type="button" className="icon" aria-label="Choose photos" title="Choose photos" onClick={pick}><ImagePlus /></button>
      </header>
      <div className="stage-wrap">
        <Stage />
        {camera && <CameraView onClose={closeCamera} />}
      </div>
      <Panel onPick={pick} />
      {saving && <SaveSheet />}
      {about && <About onClose={closeAbout} />}
      {over && <div className="drop">Drop your photos</div>}
      {notice && (
        <div className="notice" role="alert">
          <span>{notice}</span>
          <button type="button" className="icon" aria-label="Dismiss" onClick={() => ui({ notice: null })}><X /></button>
        </div>
      )}
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { void openAll(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
