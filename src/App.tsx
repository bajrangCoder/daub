import { Camera, Gift, ImagePlus, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadCutout } from './engine/cutout';
import { readPhoto } from './engine/photo';
import { studio } from './engine/studio';
import { Thumbs } from './engine/thumbs';
import { isLight, LOOKS } from './state/settings';
import { isGift, useStore } from './state/store';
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
  const bg = useStore((s) => s.settings.bg);
  const notice = useStore((s) => s.notice);
  const saving = useStore((s) => s.saving);
  const working = useStore((s) => s.working);
  const gift = useStore(isGift);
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
    // Fetch the cut-out model while the sample plays, so the first real photo is quick.
    setTimeout(() => void loadCutout().catch(() => {}), 4000);
  }, [ui]);

  // The page takes the colour of the picture, so the art has no edges.
  useEffect(() => {
    document.documentElement.style.setProperty('--bg', bg);
    document.documentElement.dataset.tone = isLight(bg) ? 'light' : 'dark';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg);
  }, [bg]);

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (f) void open(f);
    };
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const s = useStore.getState();
      if (el.matches('input[type=text], textarea') || s.saving) return;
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
  }, [open]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => ui({ notice: null }), 6000);
    return () => clearTimeout(t);
  }, [notice, ui]);

  const pick = () => file.current?.click();
  const closeCamera = useCallback(() => setCamera(false), []);
  return (
    <div
      className="app"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void open(e.dataTransfer.files[0]); }}
    >
      <header className="top">
        <h1>Daub</h1>
        <span className="working" data-on={working ? '' : undefined} role="status">{working}</span>
        {!gift && !camera && (
          <button type="button" className="quiet" onClick={() => { ui({ panel: 'looks' }); useStore.getState().pickLook(GIFT); }}><Gift /> Gift</button>
        )}
        <button type="button" className="icon" aria-label="Open camera" title="Camera" disabled={camera} onClick={() => setCamera(true)}><Camera /></button>
        <button type="button" className="icon" aria-label="Choose a photo" title="Choose a photo" onClick={pick}><ImagePlus /></button>
      </header>
      <div className="stage-wrap">
        <Stage />
        {camera && <CameraView onClose={closeCamera} />}
      </div>
      <Panel onPick={pick} />
      {saving && <SaveSheet />}
      {over && <div className="drop">Drop your photo</div>}
      {notice && (
        <div className="notice" role="alert">
          <span>{notice}</span>
          <button type="button" className="icon" aria-label="Dismiss" onClick={() => ui({ notice: null })}><X /></button>
        </div>
      )}
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
