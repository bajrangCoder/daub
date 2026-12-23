import { Camera, Download, ImagePlus, Redo2, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { readPhoto } from './engine/photo';
import { studio } from './engine/studio';
import { Thumbs } from './engine/thumbs';
import { useStore } from './state/store';
import { CameraView } from './ui/CameraView';
import { ExportSheet } from './ui/ExportSheet';
import { Stage } from './ui/Stage';
import { Tray } from './ui/Tray';

let started = false;

export function App() {
  const file = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);
  const [over, setOver] = useState(false);
  const { notice, exporting, busy, live } = useStore();
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const { undo, redo, ui } = useStore.getState();

  const open = useCallback(async (f: Blob | null | undefined, sample = false) => {
    if (!f) return;
    if (f.type && !f.type.startsWith('image/')) return useStore.getState().ui({ notice: 'That file isn’t a photo. Try a JPG or PNG.' });
    try {
      const photo = await readPhoto(f);
      setCamera(false);
      studio.stopLive();
      studio.setPhoto(photo, sample);
    } catch (e) {
      useStore.getState().ui({ notice: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    if (started) return;
    started = true;
    const thumbs = new Thumbs();
    studio.onCrop(thumbs.refresh);
    void fetch(`${import.meta.env.BASE_URL}samples/portrait.jpg`)
      .then((r) => r.blob())
      .then((b) => {
        const s = useStore.getState();
        if (!s.live && s.isSample) return open(b, true);
      });
  }, [open]);

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (f) void open(f);
    };
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.matches('input[type=text]') || useStore.getState().exporting) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key === ' ' && !el.closest('button, input')) {
        e.preventDefault();
        if (useStore.getState().playing) studio.pause();
        else studio.resume();
      }
    };
    window.addEventListener('paste', paste);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('paste', paste);
      window.removeEventListener('keydown', key);
    };
  }, [open, redo, undo]);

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
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void open(e.dataTransfer.files[0]);
      }}
    >
      <header className="top">
        <h1>Daub</h1>
        <span className="working" data-on={busy || undefined} role="status">{busy ? 'Mixing paint…' : ''}</span>
        <div className="top-actions">
          <button type="button" className="round" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={undo}><Undo2 /></button>
          <button type="button" className="round" aria-label="Redo" title="Redo" disabled={!canRedo} onClick={redo}><Redo2 /></button>
          <button type="button" className="round" aria-label="Camera" title="Camera" disabled={camera} onClick={() => setCamera(true)}><Camera /></button>
          <button type="button" className="round" aria-label="Choose a photo" title="Choose a photo" onClick={pick}><ImagePlus /></button>
          <button type="button" className="primary" disabled={live} onClick={() => ui({ exporting: true })}><Download /> Save</button>
        </div>
      </header>
      <div className="stage-wrap">
        <Stage onPick={pick} onCamera={() => setCamera(true)} />
        {camera && <CameraView onClose={closeCamera} />}
      </div>
      <Tray />
      {exporting && <ExportSheet />}
      {over && <div className="drop">Drop your photo</div>}
      {notice && (
        <div className="notice" role="alert">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss" onClick={() => ui({ notice: null })}><X /></button>
        </div>
      )}
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
