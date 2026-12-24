import { Fingerprint, Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { isTouch, studio } from '../engine/studio';
import { useStore } from '../state/store';

export function Stage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ghost = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [key, setKey] = useState(0);
  const live = useStore((s) => s.live);
  const person = useStore((s) => s.person);
  const cut = useStore((s) => s.settings.cut);

  useEffect(() => {
    const c = canvas.current!;
    studio.ghost = ghost.current;
    studio.onRemount = () => setKey((k) => k + 1);
    studio.attach(c).catch((e: Error) => useStore.getState().ui({ notice: e.message, working: null }));
    const ro = new ResizeObserver(() => studio.layout());
    ro.observe(box.current!);
    const stop = (e: Event) => e.preventDefault();
    const on: [string, (e: never) => void, AddEventListenerOptions?][] = [
      ['pointerdown', (e: PointerEvent) => studio.pointerDown(e)],
      ['pointermove', (e: PointerEvent) => studio.pointerMove(e)],
      ['pointerup', (e: PointerEvent) => studio.pointerUp(e)],
      ['pointercancel', (e: PointerEvent) => studio.pointerUp(e)],
      ['wheel', (e: WheelEvent) => studio.wheel(e), { passive: false }],
      // Safari zooms the whole page on pinch unless told not to.
      ['gesturestart', stop],
      ['contextmenu', stop],
    ];
    for (const [n, f, o] of on) c.addEventListener(n, f as EventListener, o);
    return () => {
      ro.disconnect();
      for (const [n, f] of on) c.removeEventListener(n, f as EventListener);
      studio.detach();
    };
  }, [key]);

  useEffect(() => {
    const m = matchMedia('(max-width: 819px)');
    const set = () => studio.setInset(m.matches ? { top: 4, right: 0, bottom: 52, left: 0 } : { top: 12, right: 24, bottom: 72, left: 24 });
    set();
    m.addEventListener('change', set);
    return () => m.removeEventListener('change', set);
  }, []);

  return (
    <main className="stage" ref={box} data-open={(person && cut) || undefined}>
      <canvas key={key} ref={canvas} aria-label="Your picture" role="img" />
      <canvas ref={ghost} className="ghost" aria-hidden="true" />
      {!live && <Transport />}
      <Hint />
    </main>
  );
}

/** Says what a drag does, once, after the first picture is done. */
function Hint() {
  const rub = useStore((s) => s.rub);
  const playing = useStore((s) => s.playing);
  const [text, setText] = useState('');
  const told = useRef(false);
  const played = useRef(false);
  useEffect(() => {
    if (playing) played.current = true;
    if (playing || rub || useStore.getState().panel === 'crop' || told.current || !played.current) return;
    told.current = true;
    setText(isTouch ? 'Stir it with a finger, pinch to zoom, hold to compare' : 'Drag to stir it, scroll to zoom, hold to compare');
    const t = setTimeout(() => setText(''), 4500);
    return () => clearTimeout(t);
  }, [playing, rub]);
  useEffect(() => {
    if (!rub) return;
    setText('Rub to bring the picture out');
    const t = setTimeout(() => setText(''), 3000);
    return () => {
      clearTimeout(t);
      setText('');
    };
  }, [rub]);
  return <p className="bubble" role="status" data-show={!!text || undefined}>{text}</p>;
}

function Transport() {
  const playing = useStore((s) => s.playing);
  const rub = useStore((s) => s.rub);
  const zoomed = useStore((s) => s.zoomed);
  const range = useRef<HTMLInputElement>(null);
  const { ui } = useStore.getState();
  useEffect(
    () =>
      studio.onFrame(() => {
        const el = range.current;
        if (!el || el.matches(':active')) return;
        el.value = String(studio.progress);
        el.style.setProperty('--p', String(studio.progress));
      }),
    [],
  );
  if (rub)
    return (
      <div className="transport">
        <button type="button" className="secondary" onClick={() => studio.fillRub()}>Finish it for me</button>
      </div>
    );
  return (
    <div className="transport">
      <button type="button" className="icon" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} onClick={() => (playing ? studio.pause() : studio.resume())}>
        {playing ? <Pause /> : <Play />}
      </button>
      <input
        ref={range} type="range" className="thin" min={0} max={1} step={0.001} defaultValue={0} aria-label="Moment in the film"
        onInput={(e) => {
          const v = +e.currentTarget.value;
          e.currentTarget.style.setProperty('--p', String(v));
          studio.seek(v);
        }}
      />
      {zoomed ? (
        <button type="button" className="quiet" onClick={() => studio.resetView()}>See it all</button>
      ) : (
        <button type="button" className="quiet" onClick={() => ui({ rub: true, panel: 'looks' })}><Fingerprint /> Paint it yourself</button>
      )}
    </div>
  );
}
