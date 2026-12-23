import { Crop, Dices, FlipHorizontal2, Palette, Paintbrush, RotateCw, Sparkles, Timer, Type } from 'lucide-react';
import type { ReactNode } from 'react';
import type { BrushId, InkId, LayoutId, OrderId } from '../engine/types';
import { isTouch } from '../engine/studio';
import { FONTS, FORMATS, FRAME0, PRESETS, type FontId, type FormatId } from '../state/settings';
import { useStore, type Tab } from '../state/store';
import { Choices, Slider, Swatches } from './Controls';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const num = (v: number) => Math.round(v).toLocaleString();

const BRUSHES: { id: BrushId; label: string }[] = [
  { id: 'dab', label: 'Dabs' }, { id: 'oil', label: 'Bristle' }, { id: 'knife', label: 'Knife' },
  { id: 'splat', label: 'Splats' }, { id: 'dot', label: 'Dots' }, { id: 'heart', label: 'Hearts' },
];
const LAYOUTS: { id: LayoutId; label: string }[] = [
  { id: 'mosaic', label: 'Big and small' }, { id: 'rows', label: 'Neat rows' },
  { id: 'flow', label: 'Follow the face' }, { id: 'confetti', label: 'Confetti' },
];
const PHRASES = ['I love you', 'love', '❤️', 'forever', 'my favourite person', 'te amo, je t’aime, I love you', 'मुझे तुमसे प्यार है', 'happy birthday', 'best mum ever'];
const PALETTES: [string, string, string][] = [
  ['#12060a', '#c4122f', '#ffe3da'], ['#0a2550', '#3f7fb8', '#f3f7f2'], ['#1a0f02', '#c98a1b', '#fff3c4'],
  ['#0d2b26', '#2c9c7c', '#fdf3c8'], ['#2430a8', '#ff4f5e', '#ffe14a'], ['#4a0a2c', '#f0457d', '#fff0ea'], ['#0b0b0c', '#77777c', '#ffffff'],
];
const INK_PAIRS: [string, string][] = [
  ['#ff2e63', '#ff9a5c'], ['#ffd166', '#ff5d8f'], ['#5ce1e6', '#5271ff'], ['#7ae582', '#f9f871'], ['#ffffff', '#ffffff'], ['#1d1a17', '#1d1a17'], ['#1b3fa8', '#e8432e'],
];
const BACKS = ['#0c0b0d', '#2b1d16', '#10214a', '#14040a', '#d9d3c6', '#f6f0e2', '#ffffff'];

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'styles', label: 'Styles', icon: <Sparkles /> },
  { id: 'make', label: 'Brush', icon: <Paintbrush /> },
  { id: 'colour', label: 'Colour', icon: <Palette /> },
  { id: 'motion', label: 'Motion', icon: <Timer /> },
  { id: 'frame', label: 'Frame', icon: <Crop /> },
];

export function Tray() {
  const mode = useStore((s) => s.settings.mode);
  const tab = useStore((s) => s.tab);
  const live = useStore((s) => s.live);
  const { setMode, ui } = useStore.getState();
  const tabs = live ? TABS.filter((t) => t.id !== 'motion' && t.id !== 'frame') : TABS;
  return (
    <section className="tray" aria-label="Paint box">
      <div className="mode" role="group" aria-label="What to paint with">
        <button type="button" aria-pressed={mode === 'paint'} onClick={() => setMode('paint')}><Paintbrush /> Paint</button>
        <button type="button" aria-pressed={mode === 'words'} onClick={() => setMode('words')}><Type /> Words</button>
      </div>
      <div className="panel" key={mode + tab}>
        {tab === 'styles' && <Styles />}
        {tab === 'make' && (mode === 'paint' ? <Brush /> : <Words />)}
        {tab === 'colour' && <Colour />}
        {tab === 'motion' && <Motion />}
        {tab === 'frame' && <FramePanel />}
      </div>
      <nav className="tabs" aria-label="Paint box sections">
        {tabs.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => ui({ tab: t.id })}>
            {t.id === 'make' && mode === 'words' ? <Type /> : t.icon}
            {t.id === 'make' && mode === 'words' ? 'Words' : t.label}
          </button>
        ))}
      </nav>
    </section>
  );
}

function Styles() {
  const mode = useStore((s) => s.settings.mode);
  const text = useStore((s) => s.settings.text);
  const active = useStore((s) => s.presetId);
  const thumbs = useStore((s) => s.thumbs);
  const { applyPreset, edit } = useStore.getState();
  const surprise = () => {
    const list = PRESETS[mode].filter((p) => p.id !== active);
    applyPreset(list[Math.floor(Math.random() * list.length)].id);
    const between = (a: number, b: number) => a + Math.random() * (b - a);
    const orders: OrderId[] = ['build', 'sweep', 'bloom', 'sparkle'];
    const s = useStore.getState().settings;
    edit({
      seed: Math.floor(Math.random() * 1e6),
      order: orders[Math.floor(Math.random() * 4)],
      size: s.size * between(0.75, 1.35),
      relief: Math.min(1, s.relief * between(0.6, 1.5)),
      ...(s.ink === 'map' ? (([c1, c2, c3]) => ({ c1, c2, c3, bg: c1 }))(PALETTES[Math.floor(Math.random() * PALETTES.length)]) : {}),
    });
  };
  return (
    <>
      {mode === 'words' && <WordInput value={text} />}
      <div className="wells">
        {PRESETS[mode].map((p) => (
          <button key={p.id} type="button" className="well" aria-pressed={active === p.id} onClick={() => applyPreset(p.id)}>
            <span className="pan" style={{ backgroundColor: p.set.bg ?? '#0c0b0d', backgroundImage: thumbs[p.id] && `url(${thumbs[p.id]})` }} />
            {p.name}
          </button>
        ))}
        <button type="button" className="well" onClick={surprise}>
          <span className="pan dice"><Dices /></span>
          Surprise me
        </button>
      </div>
    </>
  );
}

function WordInput({ value }: { value: string }) {
  const { edit } = useStore.getState();
  return (
    <label className="words mine">
      <span>Your words</span>
      <input
        type="text" value={value} maxLength={400} enterKeyHint="done" autoComplete="off"
        placeholder="love, always, a name…"
        onChange={(e) => edit({ text: e.target.value })}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );
}

function Brush() {
  const s = useStore((st) => st.settings);
  const { edit } = useStore.getState();
  return (
    <>
      <Choices label="Brush" value={s.brush} options={BRUSHES} onChange={(brush) => edit({ brush })} />
      <Slider label="Strokes" log min={400} max={isTouch ? 80000 : 160000} value={s.strokes} show={num(s.strokes)} onChange={(strokes) => edit({ strokes })} />
      <Slider label="Brush size" min={0.5} max={2} value={s.size} show={`${s.size.toFixed(1)}×`} onChange={(size) => edit({ size })} />
      <Slider label="Gaps" min={0} max={1} value={s.loose} show={pct(s.loose)} onChange={(loose) => edit({ loose })} />
      <Slider label="Thick paint" min={0} max={1} value={s.relief} show={pct(s.relief)} onChange={(relief) => edit({ relief })} />
    </>
  );
}

function Words() {
  const s = useStore((st) => st.settings);
  const { edit } = useStore.getState();
  const max = isTouch ? 500000 : 1500000;
  return (
    <>
      <WordInput value={s.text} />
      <div className="phrases" aria-label="Ideas">
        {PHRASES.map((p) => (
          <button key={p} type="button" className="chip quiet" aria-pressed={s.text === p} onClick={() => edit({ text: p })}>{p}</button>
        ))}
      </div>
      <p className="hint">Separate different phrases with commas. Any language and emoji work.</p>
      <Slider label="How many" log min={300} max={max} value={Math.min(max, s.words)} show={num(s.words)} onChange={(words) => edit({ words })} />
      <Choices
        label="Lettering" value={s.font} onChange={(font: FontId) => edit({ font })}
        options={(Object.keys(FONTS) as FontId[]).map((id) => ({ id, label: FONTS[id].label, style: { font: FONTS[id].css.replace('100px', '17px') } }))}
      />
      <Choices label="Arrange" value={s.layout} options={LAYOUTS} onChange={(layout) => edit({ layout })} />
      <Slider label="Boldness" min={0.2} max={0.8} value={s.weight} show={pct((s.weight - 0.2) / 0.6)} onChange={(weight) => edit({ weight })} />
    </>
  );
}

function Colour() {
  const s = useStore((st) => st.settings);
  const { edit } = useStore.getState();
  const inks: { id: InkId; label: string }[] = [
    { id: 'photo', label: 'From photo' }, { id: 'map', label: 'Three tones' }, { id: 'ink', label: 'Ink' },
    { id: 'rainbow', label: 'Rainbow' }, { id: 'mix', label: 'Mixed inks' },
  ];
  return (
    <>
      <Choices label="Colours" value={s.ink} options={inks} onChange={(ink) => edit({ ink })} />
      {(s.ink === 'map' || s.ink === 'mix') && (
        <fieldset className="choices">
          <legend>Palette</legend>
          <div className="swatches">
            {PALETTES.map(([c1, c2, c3]) => (
              <button
                key={c1 + c2} type="button" className="swatch" aria-label={`Palette ${c2}`} aria-pressed={s.c1 === c1 && s.c2 === c2}
                style={{ background: `conic-gradient(${c1} 0 33%, ${c2} 0 66%, ${c3} 0)` }}
                onClick={() => edit({ c1, c2, c3 })}
              />
            ))}
            {(['c1', 'c2', 'c3'] as const).map((k, i) => (
              <label key={k} className="swatch any" data-on="" aria-label={`Palette colour ${i + 1}`} style={{ background: s[k] }}>
                <input type="color" value={s[k]} onChange={(e) => edit({ [k]: e.target.value })} />
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {s.ink === 'ink' && (
        <fieldset className="choices">
          <legend>Ink</legend>
          <div className="swatches">
            {INK_PAIRS.map(([c1, c2]) => (
              <button
                key={c1 + c2} type="button" className="swatch" aria-label={`Ink ${c1}`} aria-pressed={s.c1 === c1 && s.c2 === c2}
                style={{ background: `linear-gradient(${c1}, ${c2})` }} onClick={() => edit({ c1, c2 })}
              />
            ))}
            {(['c1', 'c2'] as const).map((k, i) => (
              <label key={k} className="swatch any" data-on="" aria-label={`Ink colour ${i + 1}`} style={{ background: s[k] }}>
                <input type="color" value={s[k]} onChange={(e) => edit({ [k]: e.target.value })} />
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Swatches label="Background" value={s.bg} options={BACKS} onChange={(bg) => edit({ bg })} />
      <Slider label="Brightness" min={0.5} max={1.8} value={s.light} show={pct(s.light)} onChange={(light) => edit({ light })} />
      <Slider label="Contrast" min={0.6} max={1.8} value={s.contrast} show={pct(s.contrast)} onChange={(contrast) => edit({ contrast })} />
      {(s.ink === 'photo') && <Slider label="Vividness" min={0} max={2} value={s.sat} show={pct(s.sat)} onChange={(sat) => edit({ sat })} />}
      <Slider label="Photo behind" min={0} max={1} value={s.peek} show={pct(s.peek)} onChange={(peek) => edit({ peek })} />
      <Slider label="Spotlight" min={0} max={1} value={s.spot} show={pct(s.spot)} onChange={(spot) => edit({ spot })} />
      <p className="hint">Spotlight fades out the background. Drag the ring on the picture to move it.</p>
    </>
  );
}

function Motion() {
  const s = useStore((st) => st.settings);
  const { edit } = useStore.getState();
  const orders: { id: OrderId; label: string }[] = [
    { id: 'build', label: s.mode === 'paint' ? 'Big to small' : 'In order' }, { id: 'sweep', label: 'Top to bottom' },
    { id: 'bloom', label: 'From the face out' }, { id: 'sparkle', label: 'Everywhere' },
  ];
  return (
    <>
      <Choices label="How it appears" value={s.order} options={orders} onChange={(order) => edit({ order })} />
      <Slider label="Length" min={2} max={20} value={s.seconds} show={`${s.seconds.toFixed(1)} s`} onChange={(seconds) => edit({ seconds })} />
      <p className="hint">This is also how your video plays. Paint it with your finger to make your own version.</p>
    </>
  );
}

function FramePanel() {
  const f = useStore((s) => s.frame);
  const { reframe } = useStore.getState();
  return (
    <>
      <Choices
        label="Shape" value={f.format} onChange={(format: FormatId) => reframe({ format })}
        options={(Object.keys(FORMATS) as FormatId[]).map((id) => ({
          id, label: FORMATS[id].label,
          icon: <i className="shape" style={{ aspectRatio: FORMATS[id].ratio ?? 0.8, borderStyle: id === 'original' ? 'dashed' : undefined }} />,
        }))}
      />
      <Slider label="Zoom" min={1} max={6} log value={f.zoom} show={`${f.zoom.toFixed(1)}×`} onChange={(zoom) => reframe({ zoom })} />
      <div className="choice-row">
        <button type="button" className="chip" onClick={() => reframe({ turns: (f.turns + 1) % 4, x: 0.5, y: 0.5 })}><RotateCw /> Turn</button>
        <button type="button" className="chip" onClick={() => reframe({ flip: !f.flip })}><FlipHorizontal2 /> Mirror</button>
        <button type="button" className="chip" onClick={() => reframe({ ...FRAME0, format: f.format })}>Reset</button>
      </div>
      <p className="hint">Drag the picture to move the photo. Pinch or scroll to zoom.</p>
    </>
  );
}

