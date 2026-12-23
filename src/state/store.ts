import { create } from 'zustand';
import type { Backend } from '../engine/gfx';
import type { Mode } from '../engine/types';
import { DEFAULTS, FRAME0, presetSettings, PRESETS, type Frame, type Settings } from './settings';

export type Tool = 'look' | 'rub' | 'poke';
export type Tab = 'styles' | 'make' | 'colour' | 'motion' | 'frame';

interface Snapshot { settings: Settings; frame: Frame; presetId: string | null }

interface Store extends Snapshot {
  /** Each mode remembers where you left it. */
  other: { settings: Settings; presetId: string | null };
  typedText: string | null;
  past: Snapshot[];
  future: Snapshot[];

  tab: Tab;
  tool: Tool;
  live: boolean;
  playing: boolean;
  busy: boolean;
  zoomed: boolean;
  rubbing: boolean;
  isSample: boolean;
  count: number;
  phrases: number;
  backend: Backend | null;
  notice: string | null;
  exporting: boolean;
  thumbs: Record<string, string>;

  edit(p: Partial<Settings>): void;
  reframe(p: Partial<Frame>): void;
  setMode(m: Mode): void;
  applyPreset(id: string): void;
  undo(): void;
  redo(): void;
  ui(p: Partial<Pick<Store, 'tab' | 'tool' | 'live' | 'playing' | 'busy' | 'zoomed' | 'rubbing' | 'isSample' | 'count' | 'phrases' | 'backend' | 'notice' | 'exporting' | 'thumbs'>>): void;
}

let lastEdit = 0;
let lastKey = '';

export const useStore = create<Store>((set, get) => {
  /** Remember the current state for undo. Edits of one control within a moment count as one. */
  const remember = (key: string) => {
    const now = performance.now();
    const same = key === lastKey && now - lastEdit < 900;
    lastEdit = now;
    lastKey = key;
    if (same) return {};
    const { settings, frame, presetId, past } = get();
    return { past: [...past.slice(-60), { settings, frame, presetId }], future: [] };
  };
  const travel = (from: 'past' | 'future') => {
    const s = get();
    const snap = s[from].at(-1);
    if (!snap) return;
    const here: Snapshot = { settings: s.settings, frame: s.frame, presetId: s.presetId };
    const other =
      snap.settings.mode === s.settings.mode ? s.other : { settings: s.settings, presetId: s.presetId };
    lastKey = '';
    set({
      ...snap, other,
      [from]: s[from].slice(0, -1),
      [from === 'past' ? 'future' : 'past']: [...s[from === 'past' ? 'future' : 'past'], here],
    });
  };

  return {
    settings: presetSettings('paint', PRESETS.paint[0]),
    presetId: PRESETS.paint[0].id,
    other: { settings: DEFAULTS.words, presetId: PRESETS.words[0].id },
    frame: FRAME0,
    typedText: null,
    past: [],
    future: [],
    tab: 'styles',
    tool: 'look',
    live: false,
    playing: false,
    busy: true,
    zoomed: false,
    rubbing: false,
    isSample: true,
    count: 0,
    phrases: 0,
    backend: null,
    notice: null,
    exporting: false,
    thumbs: {},

    edit: (p) =>
      set((s) => ({
        ...remember(Object.keys(p).join()),
        settings: { ...s.settings, ...p },
        ...(p.text !== undefined ? { typedText: p.text } : {}),
      })),
    reframe: (p) => set((s) => ({ ...remember('frame:' + Object.keys(p).join()), frame: { ...s.frame, ...p } })),
    setMode: (m) => {
      const s = get();
      if (s.settings.mode === m) return;
      set({
        ...remember('mode'),
        settings: { ...s.other.settings, focus: s.settings.focus },
        presetId: s.other.presetId,
        other: { settings: s.settings, presetId: s.presetId },
      });
    },
    applyPreset: (id) => {
      const s = get();
      const mode = s.settings.mode;
      const preset = PRESETS[mode].find((p) => p.id === id);
      if (!preset) return;
      const next = { ...presetSettings(mode, preset), focus: s.settings.focus, seed: s.settings.seed };
      // Words you typed yourself always win over the preset's.
      if (mode === 'words' && s.typedText?.trim()) next.text = s.typedText;
      set({ ...remember('preset'), settings: next, presetId: id });
    },
    undo: () => travel('past'),
    redo: () => travel('future'),
    ui: (p) => set(p),
  };
});
