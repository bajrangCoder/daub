import { create } from 'zustand';
import type { Backend } from '../engine/gfx';
import { FRAME0, LOOKS, lookById, type Frame, type Settings } from './settings';

export type Panel = 'looks' | 'adjust' | 'crop';

interface Snapshot { settings: Settings; frame: Frame; lookId: string }

interface Ui {
  panel: Panel;
  /** Finger painting is on. */
  rub: boolean;
  live: boolean;
  playing: boolean;
  /** What the app is doing right now, in words, or null. */
  working: string | null;
  zoomed: boolean;
  isSample: boolean;
  person: boolean;
  count: number;
  phrases: number;
  backend: Backend | null;
  notice: string | null;
  saving: boolean;
  thumbs: Record<string, string>;
}

interface Store extends Snapshot, Ui {
  /** Words typed by hand win over a look's own words. */
  typed: string | null;
  past: Snapshot[];
  future: Snapshot[];
  edit(p: Partial<Settings>): void;
  reframe(p: Partial<Frame>): void;
  pickLook(id: string): void;
  undo(): void;
  redo(): void;
  ui(p: Partial<Ui>): void;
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
    const { settings, frame, lookId, past } = get();
    return { past: [...past.slice(-60), { settings, frame, lookId }], future: [] };
  };
  const travel = (from: 'past' | 'future') => {
    const s = get();
    const snap = s[from].at(-1);
    if (!snap) return;
    const to = from === 'past' ? 'future' : 'past';
    lastKey = '';
    set({
      ...snap,
      [from]: s[from].slice(0, -1),
      [to]: [...s[to], { settings: s.settings, frame: s.frame, lookId: s.lookId }],
    });
  };
  return {
    settings: LOOKS[0].settings,
    lookId: LOOKS[0].id,
    frame: FRAME0,
    typed: null,
    past: [],
    future: [],
    panel: 'looks',
    rub: false,
    live: false,
    playing: false,
    working: 'Getting ready…',
    zoomed: false,
    isSample: true,
    person: false,
    count: 0,
    phrases: 0,
    backend: null,
    notice: null,
    saving: false,
    thumbs: {},

    edit: (p) =>
      set((s) => ({
        ...remember(Object.keys(p).join()),
        settings: { ...s.settings, ...p },
        ...(p.text !== undefined ? { typed: p.text } : {}),
      })),
    reframe: (p) => set((s) => ({ ...remember('frame:' + Object.keys(p).join()), frame: { ...s.frame, ...p } })),
    pickLook: (id) => {
      const s = get();
      const next = { ...lookById(id).settings, focus: s.settings.focus };
      if (next.mode === 'words' && s.typed?.trim()) next.text = s.typed;
      set({ ...remember('look'), settings: next, lookId: id, rub: false });
    },
    undo: () => travel('past'),
    redo: () => travel('future'),
    ui: (p) => set(p),
  };
});
