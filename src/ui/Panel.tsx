import { Crop, FlipHorizontal2, ImagePlus, Redo2, RotateCw, Share, Shuffle, SlidersHorizontal, Undo2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { BrushId, LayoutId, MoveId, OrderId } from '../engine/types';
import { isTouch } from '../engine/studio';
import { FONTS, FORMATS, FRAME0, isLight, LOOKS, MOODS, type FontId, type FormatId } from '../state/settings';
import { useStore } from '../state/store';
import { Choices, Slider, Swatch, Toggle } from './Controls';

export function Panel({ onPick }: { onPick: () => void }) {
  const panel = useStore((s) => s.panel);
  return (
    <section className="panel" data-panel={panel} aria-label="Looks and settings">
      {panel === 'looks' && <Looks onPick={onPick} />}
      {panel === 'adjust' && <Adjust />}
      {panel === 'crop' && <CropPanel />}
    </section>
  );
}

function Looks({ onPick }: { onPick: () => void }) {
  const lookId = useStore((s) => s.lookId);
  const words = useStore((s) => s.settings.mode === 'words');
  const text = useStore((s) => s.settings.text);
  const thumbs = useStore((s) => s.thumbs);
  const isSample = useStore((s) => s.isSample);
  const live = useStore((s) => s.live);
  const { pickLook, edit, ui } = useStore.getState();
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [lookId]);
  return (
    <>
      <div className="looks" ref={strip}>
        {LOOKS.map((l) => (
          <button key={l.id} type="button" className="look" aria-pressed={l.id === lookId} onClick={() => pickLook(l.id)}>
            <span style={{ backgroundColor: l.settings.bg, backgroundImage: thumbs[l.id] && `url(${thumbs[l.id]})` }} />
            {l.name}
          </button>
        ))}
      </div>
      {words && (
        <label className="say">
          <span>Written with</span>
          <input
            type="text" value={text} maxLength={400} enterKeyHint="done" autoComplete="off" placeholder="a name, a lyric, ❤️"
            onChange={(e) => edit({ text: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
      )}
      {!live && (
        <div className="foot">
          <button type="button" className="quiet" onClick={() => ui({ panel: 'adjust' })}><SlidersHorizontal /> Adjust</button>
          <button type="button" className="quiet" onClick={() => ui({ panel: 'crop' })}><Crop /> Crop</button>
          {isSample ? (
            <button type="button" className="primary" onClick={onPick}><ImagePlus /> Use your photo</button>
          ) : (
            <button type="button" className="primary" onClick={() => ui({ saving: true })}><Share /> Save</button>
          )}
        </div>
      )}
    </>
  );
}

function Head({ title }: { title: string }) {
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const { undo, redo, ui } = useStore.getState();
  return (
    <header className="panel-head">
      <h2>{title}</h2>
      <button type="button" className="icon" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={undo}><Undo2 /></button>
      <button type="button" className="icon" aria-label="Redo" title="Redo" disabled={!canRedo} onClick={redo}><Redo2 /></button>
      <button type="button" className="secondary" onClick={() => ui({ panel: 'looks' })}>Done</button>
    </header>
  );
}

const BRUSHES: { id: BrushId; label: string }[] = [
  { id: 'petal', label: 'Petals' }, { id: 'oil', label: 'Bristle' }, { id: 'thread', label: 'Threads' }, { id: 'wash', label: 'Watercolour' },
  { id: 'dab', label: 'Dabs' }, { id: 'knife', label: 'Knife' }, { id: 'splat', label: 'Splats' }, { id: 'dot', label: 'Dots' }, { id: 'heart', label: 'Hearts' },
];
const LAYOUTS: { id: LayoutId; label: string }[] = [
  { id: 'flow', label: 'Follows the face' }, { id: 'rows', label: 'Typed lines' }, { id: 'mosaic', label: 'Mosaic' }, { id: 'confetti', label: 'Confetti' },
];
const MOVES: { id: MoveId; label: string }[] = [
  { id: 'draw', label: 'Drawn on' }, { id: 'drift', label: 'Drift in' }, { id: 'pop', label: 'Pop up' },
];
const ORDERS: { id: OrderId; label: string }[] = [
  { id: 'build', label: 'Rough to fine' }, { id: 'bloom', label: 'From the face' }, { id: 'sweep', label: 'Top to bottom' }, { id: 'sparkle', label: 'Everywhere' },
];
const DARK = '#09080a';
const PAPER = '#f5f1e8';

function Adjust() {
  const s = useStore((st) => st.settings);
  const person = useStore((st) => st.person);
  const { edit } = useStore.getState();
  const words = s.mode === 'words';
  const mood = MOODS.find((m) => (m.colours ? s.ink === 'map' && m.colours[1] === s.c2 : s.ink === 'photo'));
  const max = words ? (s.layout === 'flow' ? 60000 : isTouch ? 400000 : 1500000) : isTouch ? 40000 : 90000;
  const backdrop = !s.cut && person ? 'photo' : s.bg === DARK || !isLight(s.bg) ? 'dark' : 'paper';
  const custom = s.bg !== DARK && s.bg !== PAPER && !LOOKS.some((l) => l.settings.bg === s.bg);
  return (
    <>
      <Head title="Adjust" />
      <div className="controls">
        <fieldset>
          <legend>Colour</legend>
          <div className="swatches">
            {MOODS.map((m) => (
              <Swatch
                key={m.id} label={m.name} on={mood?.id === m.id}
                paint={m.colours ? `linear-gradient(140deg, ${m.colours[0]} 12%, ${m.colours[1]} 50%, ${m.colours[2]} 88%)` : 'conic-gradient(from 40deg, #d9574a, #e9b35c, #6fa58a, #4b78b5, #8a5aa0, #d9574a)'}
                onClick={() => edit(m.colours ? { ink: 'map', c1: m.colours[0], c2: m.colours[1], c3: m.colours[2] } : { ink: 'photo' })}
              />
            ))}
          </div>
        </fieldset>
        <Slider
          label={words ? 'Number of words' : 'Detail'} log min={words ? 1500 : 1200} max={max} value={Math.min(max, words ? s.words : s.strokes)}
          show={Math.round(words ? s.words : s.strokes).toLocaleString()} onChange={(v) => edit(words ? { words: v } : { strokes: v })}
        />
        <fieldset>
          <legend>Background</legend>
          <div className="row">
            <button type="button" className="chip" aria-pressed={backdrop === 'dark'} onClick={() => edit({ cut: true, bg: DARK, grain: 0 })}>Dark</button>
            <button type="button" className="chip" aria-pressed={backdrop === 'paper'} onClick={() => edit({ cut: true, bg: PAPER, grain: 0.05 })}>Paper</button>
            {person && <button type="button" className="chip" aria-pressed={backdrop === 'photo'} onClick={() => edit({ cut: false })}>From photo</button>}
            <label className="swatch any" aria-label="Any background colour" data-on={custom || undefined} style={custom ? { background: s.bg } : undefined}>
              <input type="color" value={s.bg} onChange={(e) => edit({ bg: e.target.value })} />
            </label>
          </div>
        </fieldset>
        <Slider label="Film length" min={3} max={20} value={s.seconds} show={`${s.seconds.toFixed(0)} seconds`} onChange={(seconds) => edit({ seconds })} />
        <Toggle label="Start close up, then pull back" on={s.close > 1.01} onChange={(on) => edit({ close: on ? (words ? 7 : 1.9) : 1 })} />

        <details>
          <summary>Fine-tune</summary>
          <div className="controls">
            {words ? (
              <>
                <Choices
                  label="Lettering" value={s.font} onChange={(font: FontId) => edit({ font })}
                  options={(Object.keys(FONTS) as FontId[]).map((id) => ({ id, label: FONTS[id].label, style: { font: FONTS[id].css.replace('100px', '18px') } }))}
                />
                <Choices label="Arrangement" value={s.layout} options={LAYOUTS} onChange={(layout) => edit({ layout })} />
                <Slider label="Boldness" min={0.3} max={0.75} value={s.weight} onChange={(weight) => edit({ weight })} />
              </>
            ) : (
              <>
                <Choices label="Brush" value={s.brush} options={BRUSHES} onChange={(brush) => edit({ brush })} />
                <Slider label="Brush size" min={0.5} max={2} value={s.size} onChange={(size) => edit({ size })} />
                <Slider label="Gaps" min={0} max={1} value={s.loose} onChange={(loose) => edit({ loose })} />
                <Slider label="Thick paint" min={0} max={1} value={s.relief} onChange={(relief) => edit({ relief })} />
              </>
            )}
            <Slider label="Brightness" min={0.6} max={1.8} value={s.light} onChange={(light) => edit({ light })} />
            <Slider label="Contrast" min={0.7} max={1.8} value={s.contrast} onChange={(contrast) => edit({ contrast })} />
            {s.ink === 'photo' && <Slider label="Vividness" min={0} max={2} value={s.sat} onChange={(sat) => edit({ sat })} />}
            <Slider label="Photo showing through" min={0} max={1} value={s.peek} onChange={(peek) => edit({ peek })} />
            <Choices label="How it moves" value={s.move} options={MOVES} onChange={(move) => edit({ move })} />
            <Choices label="Where it starts" value={s.order} options={ORDERS} onChange={(order) => edit({ order })} />
            <button type="button" className="secondary" onClick={() => edit({ seed: Math.floor(Math.random() * 1e6) })}><Shuffle /> Paint it differently</button>
          </div>
        </details>
      </div>
    </>
  );
}

function CropPanel() {
  const f = useStore((s) => s.frame);
  const { reframe } = useStore.getState();
  return (
    <>
      <Head title="Crop" />
      <div className="controls">
        <div className="row">
          {(Object.keys(FORMATS) as FormatId[]).map((id) => (
            <button key={id} type="button" className="chip" aria-pressed={f.format === id} onClick={() => reframe({ format: id })}>{FORMATS[id].label}</button>
          ))}
        </div>
        <Slider label="Zoom" min={1} max={6} log value={f.zoom} show={`${f.zoom.toFixed(1)}×`} onChange={(zoom) => reframe({ zoom })} />
        <div className="row">
          <button type="button" className="chip" onClick={() => reframe({ turns: (f.turns + 1) % 4, x: 0.5, y: 0.5 })}><RotateCw /> Turn</button>
          <button type="button" className="chip" onClick={() => reframe({ flip: !f.flip })}><FlipHorizontal2 /> Mirror</button>
          <button type="button" className="chip" onClick={() => reframe({ ...FRAME0, format: f.format })}>Reset</button>
        </div>
        <p className="hint">Drag the picture to move the photo inside the frame.</p>
      </div>
    </>
  );
}
