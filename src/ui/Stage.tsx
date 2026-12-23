import { Camera, Eye, Hand, ImagePlus, Paintbrush, Pause, Play, Waves } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { studio } from '../engine/studio';
import { useStore, type Tool } from '../state/store';

const HINTS: Record<Tool, string> = {
  look: 'Pinch or double-tap to zoom in',
  rub: 'Rub the picture to paint it yourself',
  poke: 'Drag across the picture to push the paint',
};

export function Stage(p: { onPick: () => void; onCamera: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [key, setKey] = useState(0);
  const live = useStore((s) => s.live);
  const isSample = useStore((s) => s.isSample);

  useEffect(() => {
    const c = canvas.current!;
    studio.onRemount = () => setKey((k) => k + 1);
    studio.attach(c).catch((e: Error) => useStore.getState().ui({ notice: e.message }));
    const ro = new ResizeObserver(() => studio.layout());
    ro.observe(box.current!);
    const down = (e: PointerEvent) => studio.pointerDown(e);
    const move = (e: PointerEvent) => studio.pointerMove(e);
    const up = (e: PointerEvent) => studio.pointerUp(e);
    const wheel = (e: WheelEvent) => studio.wheel(e);
    const stop = (e: Event) => e.preventDefault();
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', wheel, { passive: false });
    // Safari zooms the whole page on pinch unless told not to.
    c.addEventListener('gesturestart', stop);
    c.addEventListener('contextmenu', stop);
    return () => {
      ro.disconnect();
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('wheel', wheel);
      c.removeEventListener('gesturestart', stop);
      c.removeEventListener('contextmenu', stop);
      studio.detach();
    };
  }, [key]);

  // The paper's shadow is plain CSS that follows the view.
  useEffect(
    () =>
      studio.onFrame(() => {
        const el = card.current;
        if (!el) return;
        const r = studio.rect;
        el.style.transform = `translate(${r.x}px, ${r.y}px)`;
        el.style.width = `${r.w}px`;
        el.style.height = `${r.h}px`;
      }),
    [],
  );

  useEffect(() => {
    const m = matchMedia('(max-width: 819px)');
    const set = () =>
      studio.setInset(m.matches ? { top: 8, right: 14, bottom: 64, left: 14 } : { top: 28, right: 36, bottom: 92, left: 36 });
    set();
    m.addEventListener('change', set);
    return () => m.removeEventListener('change', set);
  }, []);

  return (
    <main className="stage" ref={box}>
      <div className="card" ref={card} />
      <canvas key={key} ref={canvas} aria-label="Your painting" role="img" />
      <FocusRing />
      {!live && <PlayBar />}
      {isSample && !live && (
        <div className="welcome">
          <p>Now do one of you.</p>
          <button type="button" className="primary" onClick={p.onPick}><ImagePlus /> Choose a photo</button>
          <button type="button" className="secondary" onClick={p.onCamera}><Camera /> Camera</button>
        </div>
      )}
      <Hint />
    </main>
  );
}

function Hint() {
  const tool = useStore((s) => s.tool);
  const [text, setText] = useState('');
  const tiny = useStore((s) => s.settings.mode === 'words' && s.count > 60000 && !s.live);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    setText(tool === 'look' && tiny ? 'Zoom in to read the words' : HINTS[tool]);
    const t = setTimeout(() => setText(''), 2600);
    return () => clearTimeout(t);
  }, [tool, tiny]);
  return <p className="bubble" role="status" data-show={!!text || undefined}>{text}</p>;
}

function PlayBar() {
  const { playing, tool, rubbing, count, phrases, zoomed } = useStore();
  const mode = useStore((s) => s.settings.mode);
  const range = useRef<HTMLInputElement>(null);
  const { ui } = useStore.getState();
  useEffect(
    () =>
      studio.onFrame(() => {
        const el = range.current;
        if (!el || document.activeElement === el && el.matches(':active')) return;
        el.value = String(studio.progress);
        el.style.setProperty('--p', String(studio.progress));
      }),
    [],
  );
  const pick = (t: Tool) => ui({ tool: t, ...(useStore.getState().tab === 'frame' ? { tab: 'styles' } : {}) });
  const tools: { id: Tool; label: string; icon: React.ReactNode }[] = [
    { id: 'look', label: 'Look around', icon: <Hand /> },
    { id: 'rub', label: 'Paint it yourself', icon: <Paintbrush /> },
    { id: 'poke', label: 'Push the paint', icon: <Waves /> },
  ];
  return (
    <div className="playbar">
      {rubbing ? (
        <button type="button" className="finish" onClick={() => studio.fillRub()}>Finish it for me</button>
      ) : (
        <>
          <button type="button" className="round" aria-label={playing ? 'Pause' : 'Play the painting'} title={playing ? 'Pause' : 'Play'} onClick={() => (playing ? studio.pause() : studio.resume())}>
            {playing ? <Pause /> : <Play />}
          </button>
          <input
            ref={range} type="range" min={0} max={1} step={0.001} defaultValue={0} aria-label="Moment in the painting"
            onInput={(e) => {
              const v = +e.currentTarget.value;
              e.currentTarget.style.setProperty('--p', String(v));
              studio.seek(v);
            }}
          />
          <span className="count">{(mode === 'words' ? phrases : count).toLocaleString()} {mode === 'words' ? 'phrases' : 'strokes'}</span>
        </>
      )}
      <div className="tools" role="group" aria-label="Touch tool">
        {tools.map((t) => (
          <button key={t.id} type="button" aria-label={t.label} title={t.label} aria-pressed={tool === t.id} onClick={() => pick(t.id)}>{t.icon}</button>
        ))}
        <button
          type="button" aria-label="Hold to see the photo" title="Hold to see the photo" className="eye"
          onPointerDown={() => studio.compare(true)} onPointerUp={() => studio.compare(false)} onPointerLeave={() => studio.compare(false)} onPointerCancel={() => studio.compare(false)}
          onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && studio.compare(true)} onKeyUp={() => studio.compare(false)} onContextMenu={(e) => e.preventDefault()}
        ><Eye /></button>
      </div>
      {zoomed && <button type="button" className="unzoom" onClick={() => studio.resetView()}>See it all</button>}
    </div>
  );
}

/** Draggable centre of the spotlight. */
function FocusRing() {
  const show = useStore((s) => s.tab === 'colour' && s.settings.spot > 0.01 && !s.rubbing);
  const el = useRef<HTMLButtonElement>(null);
  const drag = useRef(false);
  useEffect(() => {
    if (!show) return;
    const place = () => {
      const r = studio.rect;
      const [x, y] = useStore.getState().settings.focus;
      if (el.current) el.current.style.transform = `translate(${r.x + r.w * x}px, ${r.y + r.h * y}px)`;
    };
    place();
    return studio.onFrame(place);
  }, [show]);
  if (!show) return null;
  const { edit } = useStore.getState();
  const step = (dx: number, dy: number) => {
    const [x, y] = useStore.getState().settings.focus;
    edit({ focus: [Math.min(1, Math.max(0, x + dx)), Math.min(1, Math.max(0, y + dy))] });
  };
  return (
    <button
      ref={el} type="button" className="ring" aria-label="Spotlight position. Drag, or use the arrow keys."
      onPointerDown={(e) => {
        drag.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const box = e.currentTarget.parentElement!.getBoundingClientRect();
        const r = studio.rect;
        const at = (v: number) => Math.min(1, Math.max(0, v));
        edit({ focus: [at((e.clientX - box.left - r.x) / r.w), at((e.clientY - box.top - r.y) / r.h)] });
      }}
      onPointerUp={() => (drag.current = false)} onPointerCancel={() => (drag.current = false)}
      onKeyDown={(e) => {
        const k = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
        if (!k) return;
        e.preventDefault();
        step(k[0], k[1]);
      }}
    />
  );
}
