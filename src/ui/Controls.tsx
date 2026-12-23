import type { CSSProperties, ReactNode } from 'react';

export function Slider(p: {
  label: string; value: number; min: number; max: number;
  /** Curved scale, for counts that span thousands. */
  log?: boolean; show?: string; onChange: (v: number) => void;
}) {
  const to = (v: number) => (p.log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min));
  const from = (t: number) => {
    if (!p.log) return p.min + t * (p.max - p.min);
    const v = p.min * Math.pow(p.max / p.min, t);
    if (p.max < 100) return v;
    const unit = Math.pow(10, Math.max(0, Math.floor(Math.log10(v)) - 1));
    return Math.min(p.max, Math.round(v / unit) * unit);
  };
  const t = Math.min(1, Math.max(0, to(p.value)));
  return (
    <label className="slider">
      <span className="slider-top">
        <span>{p.label}</span>
        {p.show && <output>{p.show}</output>}
      </span>
      <input
        type="range" min={0} max={1} step={0.005} value={t}
        style={{ '--p': t } as CSSProperties}
        aria-valuetext={p.show}
        onChange={(e) => p.onChange(from(+e.target.value))}
      />
    </label>
  );
}

export function Choices<T extends string>(p: {
  label: string; value: T; options: { id: T; label: string; icon?: ReactNode; style?: CSSProperties }[]; onChange: (v: T) => void;
}) {
  return (
    <fieldset className="choices">
      <legend>{p.label}</legend>
      <div className="choice-row">
        {p.options.map((o) => (
          <button key={o.id} type="button" className="chip" aria-pressed={o.id === p.value} style={o.style} onClick={() => p.onChange(o.id)}>
            {o.icon}
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Swatches(p: {
  label: string; value: string; options: string[]; onChange: (c: string) => void; children?: ReactNode;
}) {
  const custom = !p.options.includes(p.value);
  return (
    <fieldset className="choices">
      <legend>{p.label}</legend>
      <div className="swatches">
        {p.options.map((c) => (
          <button key={c} type="button" className="swatch" aria-label={`${p.label} ${c}`} aria-pressed={c === p.value} style={{ background: c }} onClick={() => p.onChange(c)} />
        ))}
        <label className="swatch any" aria-label={`${p.label}, pick any colour`} data-on={custom || undefined} style={custom ? { background: p.value } : undefined}>
          <input type="color" value={p.value} onChange={(e) => p.onChange(e.target.value)} />
        </label>
        {p.children}
      </div>
    </fieldset>
  );
}

export function Toggle(p: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <span>
        {p.label}
        {p.hint && <small>{p.hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={p.on} onChange={(e) => p.onChange(e.target.checked)} />
    </label>
  );
}
