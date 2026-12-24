import { ArrowLeft, ArrowRight, Brush, Crop, Eraser, FlipHorizontal2, ImageIcon, ImagePlus, Plus, Redo2, RotateCw, Scissors, Share, Shuffle, SlidersHorizontal, Trash2, Undo2, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BrushId, LayoutId, MoveId, OrderId } from '../engine/types';
import { PACES, type PaceId } from '../engine/film';
import { isTouch, MAX_SHOTS, studio } from '../engine/studio';
import { FONTS, FORMATS, FRAME0, isLight, LETTERS, LOOKS, MOODS, type FontId, type FormatId, type Look } from '../state/settings';
import { isGift, useStore } from '../state/store';
import { Choices, Slider, Swatch, Toggle } from './Controls';

export function Panel({ onPick }: { onPick: () => void }) {
  const panel = useStore((s) => s.panel);
  const gift = useStore(isGift);
  const live = useStore((s) => s.live);
  return (
    <section className="panel" data-panel={gift && !live && panel === 'looks' ? 'gift' : panel} aria-label="Looks and settings">
      {panel === 'looks' && (gift && !live ? <Gift onPick={onPick} /> : <Looks onPick={onPick} />)}
      {panel === 'mask' && <CutOut />}
      {panel === 'adjust' && <Adjust />}
      {panel === 'crop' && <CropPanel />}
    </section>
  );
}

/** A strip of looks, each painted from the person's own photo. */
function Strip({ looks }: { looks: Look[] }) {
  const lookId = useStore((s) => s.lookId);
  const thumbs = useStore((s) => s.thumbs);
  const { pickLook } = useStore.getState();
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [lookId]);
  return (
    <div className="looks" ref={strip}>
      {looks.map((l) => (
        <button key={l.id} type="button" className="look" aria-pressed={l.id === lookId} onClick={() => pickLook(l.id)}>
          <span style={{ backgroundColor: l.settings.bg, backgroundImage: thumbs[l.id] && `url(${thumbs[l.id]})` }} />
          {l.name}
        </button>
      ))}
    </div>
  );
}

const PAINTED = LOOKS.filter((l) => l.settings.mode === 'paint');
const WRITTEN = LOOKS.filter((l) => l.settings.mode === 'words' && !l.gift);
const GIFTS = LOOKS.filter((l) => l.gift);

function Looks({ onPick }: { onPick: () => void }) {
  const words = useStore((s) => s.settings.mode === 'words');
  const text = useStore((s) => s.settings.text);
  const live = useStore((s) => s.live);
  const film = useStore((s) => s.film);
  const [tab, setTab] = useState(words);
  const { edit } = useStore.getState();
  // Undo can bring back a look from the other tab.
  useEffect(() => setTab(words), [words]);
  return (
    <>
      {film && !live && <Shots onPick={onPick} />}
      <div className="bar">
        <div className="tabs" role="group" aria-label="Kind of look">
          <button type="button" aria-pressed={!tab} onClick={() => setTab(false)}>Painted</button>
          <button type="button" aria-pressed={tab} onClick={() => setTab(true)}>Written</button>
        </div>
        {!live && <Background />}
      </div>
      <Strip looks={tab ? WRITTEN : PAINTED} />
      {words && (
        <label className="say">
          <span>Written with</span>
          <input
            type="text" value={text} maxLength={400} enterKeyHint="done" autoComplete="off" placeholder="a name, a lyric, ❤️"
            onChange={(e) => edit({ text: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
      )}
      {!live && <Foot onPick={onPick} />}
    </>
  );
}

/** The photos of a film, in order. The chosen one is what Crop and the cut-out brush change. */
function Shots({ onPick }: { onPick: () => void }) {
  const shots = useStore((s) => s.shots);
  const at = useStore((s) => s.shot);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [at, shots.length]);
  return (
    <>
      <header className="panel-head">
        <h2>Photo film</h2>
        {shots.length > 1 && (
          <>
            <button type="button" className="icon" aria-label="Move photo earlier" title="Move earlier" disabled={at === 0} onClick={() => studio.moveShot(-1)}><ArrowLeft /></button>
            <button type="button" className="icon" aria-label="Move photo later" title="Move later" disabled={at === shots.length - 1} onClick={() => studio.moveShot(1)}><ArrowRight /></button>
            <button type="button" className="icon" aria-label="Remove photo" title="Remove" onClick={() => studio.removeShot()}><Trash2 /></button>
          </>
        )}
        <button type="button" className="secondary" onClick={() => studio.leaveFilm()}>Leave</button>
      </header>
      <div className="shots" ref={row}>
        {shots.map((s, i) => (
          <button key={s.id} type="button" className="shot" aria-label={`Photo ${i + 1}`} aria-pressed={i === at} style={{ backgroundImage: `url(${s.url})` }} onClick={() => studio.selectShot(i)} />
        ))}
        {shots.length < MAX_SHOTS && <button type="button" className="shot add" aria-label="Add photos" title="Add photos" onClick={onPick}><Plus /></button>}
        {shots.length < 2 && <p className="hint">Add two or more photos. Each one breaks apart and forms the next.</p>}
      </div>
    </>
  );
}

/** One tap between the whole photo and just the person, with the brush right beside it. */
function Background() {
  const person = useStore((s) => s.person);
  const cut = useStore((s) => s.settings.cut);
  const { edit, ui } = useStore.getState();
  // In a film the switch covers every photo, also when this one has no cut-out.
  const film = useStore((s) => s.film);
  const shown = !cut || (!person && !film);
  const fix = () => ui({ panel: 'mask', rub: false });
  return (
    <div className="bg">
      {!shown && person && <button type="button" className="icon" aria-label="Fix the cut-out" title="Fix the cut-out" onClick={fix}><Brush /></button>}
      <button
        type="button" className="chip"
        onClick={() => (person || film ? edit({ cut: !cut }) : void studio.removeBackground())}
      >{shown ? <><Scissors /> Remove background</> : <><ImageIcon /> Full photo</>}</button>
    </div>
  );
}

function Foot({ onPick }: { onPick: () => void }) {
  const isSample = useStore((s) => (s.film ? s.shots.length < 2 : s.isSample));
  const film = useStore((s) => s.film);
  const { ui } = useStore.getState();
  return (
    <div className="foot">
      <button type="button" className="quiet" onClick={() => ui({ panel: 'adjust' })}><SlidersHorizontal /> Adjust</button>
      <button type="button" className="quiet" onClick={() => ui({ panel: 'crop' })}><Crop /> Crop</button>
      {isSample ? (
        <button type="button" className="primary" onClick={onPick}><ImagePlus /> {film ? 'Add photos' : 'Use your photo'}</button>
      ) : (
        <button type="button" className="primary" onClick={() => ui({ saving: true })}><Share /> Save</button>
      )}
    </div>
  );
}

const MIN_WORDS = 900;
const MAX_WORDS = 14000;

function Gift({ onPick }: { onPick: () => void }) {
  const card = useStore((s) => s.card);
  const words = useStore((s) => s.settings.words);
  const times = useStore((s) => s.phrases);
  const before = useStore((s) => s.before);
  const [letter, setLetter] = useState(card.letter);
  const { setCard, edit, pickLook } = useStore.getState();
  // Rewriting the whole picture on every key would fight with typing.
  useEffect(() => {
    if (letter === card.letter) return;
    const t = setTimeout(() => setCard({ letter }), 500);
    return () => clearTimeout(t);
  }, [letter, card.letter, setCard]);
  const latest = useRef(letter);
  latest.current = letter;
  useEffect(() => () => {
    if (latest.current !== useStore.getState().card.letter) setCard({ letter: latest.current });
  }, [setCard]);
  // Only offer to replace words that nobody wrote.
  const untouched = !letter.trim() || LETTERS.some((l) => l.text === letter);
  return (
    <>
      <header className="panel-head">
        <h2>Gift letter</h2>
        <button type="button" className="secondary" onClick={() => pickLook(before)}>Leave</button>
      </header>
      <div className="controls gift">
        <Strip looks={GIFTS} />
        {untouched && (
          <div className="row starts" role="group" aria-label="Start from">
            {LETTERS.map((l) => (
              <button
                key={l.id} type="button" className="chip" aria-pressed={l.text === letter}
                onClick={() => {
                  setLetter(l.text);
                  setCard({ letter: l.text, title: l.title });
                }}
              >{l.name}</button>
            ))}
          </div>
        )}
        <label className="field">
          <span>Your letter <output>{times > 1 ? `written ${times} times` : ''}</output></span>
          <textarea rows={5} value={letter} maxLength={4000} placeholder="Write it, or paste vows, a poem, a message…" onChange={(e) => setLetter(e.target.value)} onBlur={() => setCard({ letter })} />
        </label>
        <div className="pair">
          <label className="field"><span>Name or title</span><input type="text" value={card.title} maxLength={48} placeholder="For Mia" onChange={(e) => setCard({ title: e.target.value })} /></label>
          <label className="field"><span>Small line</span><input type="text" value={card.line} maxLength={70} placeholder="A date, a place" onChange={(e) => setCard({ line: e.target.value })} /></label>
        </div>
        <Slider label="Size of the writing" log min={MIN_WORDS} max={MAX_WORDS} value={(MIN_WORDS * MAX_WORDS) / words} onChange={(v) => edit({ words: Math.round((MIN_WORDS * MAX_WORDS) / v) })} />
      </div>
      <Foot onPick={onPick} />
    </>
  );
}

function CutOut() {
  const tool = useStore((s) => s.maskTool);
  const size = useStore((s) => s.maskSize);
  const steps = useStore((s) => s.maskSteps);
  const { ui } = useStore.getState();
  return (
    <>
      <header className="panel-head">
        <h2>Cut-out</h2>
        <button type="button" className="icon" aria-label="Undo" title="Undo" disabled={!steps} onClick={() => studio.undoMask()}><Undo2 /></button>
        <button type="button" className="secondary" onClick={() => ui({ panel: 'looks' })}>Done</button>
      </header>
      <div className="controls">
        <div className="segments" role="group" aria-label="Brush">
          <button type="button" aria-pressed={tool === 'keep'} onClick={() => ui({ maskTool: 'keep' })}><Brush /> Keep</button>
          <button type="button" aria-pressed={tool === 'remove'} onClick={() => ui({ maskTool: 'remove' })}><Eraser /> Remove</button>
        </div>
        <p className="hint">
          {tool === 'keep' ? 'Paint over anything you want in the picture: a person, a pet, a guitar.' : 'Paint over anything that should go.'} The brush stops at edges. Zoom in for small parts.
        </p>
        <Slider label="Brush size" log min={6} max={90} value={size} onChange={(maskSize) => ui({ maskSize })} />
        <div className="row">
          {studio.foundPerson && <button type="button" className="chip" onClick={() => studio.resetMask(true)}><WandSparkles /> Back to automatic</button>}
          <button type="button" className="chip" onClick={() => studio.resetMask(false)}>Start empty</button>
        </div>
      </div>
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
  const film = useStore((st) => st.film);
  const pace = useStore((st) => st.pace);
  const { edit, ui } = useStore.getState();
  const words = s.mode === 'words';
  const mood = MOODS.find((m) => (m.colours ? s.ink === 'map' && m.colours[1] === s.c2 : s.ink === 'photo'));
  const max = words ? (s.layout === 'flow' ? 60000 : isTouch ? 400000 : 1500000) : isTouch ? 40000 : 90000;
  const backdrop = isLight(s.bg) ? 'paper' : 'dark';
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
          <legend>Paper</legend>
          <div className="row">
            <button type="button" className="chip" aria-pressed={backdrop === 'dark'} onClick={() => edit({ bg: DARK, grain: 0 })}>Dark</button>
            <button type="button" className="chip" aria-pressed={backdrop === 'paper'} onClick={() => edit({ bg: PAPER, grain: 0.05 })}>Paper</button>
            <label className="swatch any" aria-label="Any background colour" data-on={custom || undefined} style={custom ? { background: s.bg } : undefined}>
              <input type="color" value={s.bg} onChange={(e) => edit({ bg: e.target.value })} />
            </label>
          </div>
        </fieldset>
        {film && <Choices label="Pace" value={pace} options={(Object.keys(PACES) as PaceId[]).map((id) => ({ id, label: PACES[id].label }))} onChange={(id) => ui({ pace: id })} />}
        <Slider label={film ? 'Opening' : 'Film length'} min={3} max={20} value={s.seconds} show={`${s.seconds.toFixed(0)} seconds`} onChange={(seconds) => edit({ seconds })} />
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
