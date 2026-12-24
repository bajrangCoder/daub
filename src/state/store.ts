import { create } from 'zustand';
import type { PaceId } from '../engine/film';
import type { Backend } from '../engine/gfx';
import type { Song } from '../engine/music';
import type { MaskTool } from '../engine/maskbrush';
import { FRAME0, LETTERS, LOOKS, lookById, type Frame, type Settings } from './settings';

export type Panel = 'looks' | 'adjust' | 'crop' | 'mask';

/** What goes on a gift: the letter in the picture, and a name and a small line under it. */
export interface Card { letter: string; title: string; line: string }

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
  /** There is a cut-out: found, or painted by hand. */
  person: boolean;
  maskTool: MaskTool;
  /** Radius of the cut-out brush on screen. */
  maskSize: number;
  maskSteps: number;
  count: number;
  phrases: number;
  backend: Backend | null;
  notice: string | null;
  saving: boolean;
  thumbs: Record<string, string>;
  /** Several photos in one film. */
  film: boolean;
  shots: { id: number; url: string }[];
  /** Which of them is being edited. */
  shot: number;
  pace: PaceId;
  /** Music for the film, and where in the song it starts. */
  song: Song | null;
  songStart: number;
  /** Photos of a film change on the beat. */
  onBeat: boolean;
}

interface Store extends Snapshot, Ui {
  /** Words typed by hand win over a look's own words. */
  typed: string | null;
  card: Card;
  /** The look to go back to after a gift. */
  before: string;
  past: Snapshot[];
  future: Snapshot[];
  edit(p: Partial<Settings>): void;
  reframe(p: Partial<Frame>): void;
  setCard(p: Partial<Card>): void;
  pickLook(id: string): void;
  undo(): void;
  redo(): void;
  ui(p: Partial<Ui>): void;
}

const SAVED = 'daub';
/** Kept on this device only: whether to cut people out, and an unfinished letter. */
function load(): { cut?: boolean; card?: Card } {
  try {
    return JSON.parse(localStorage.getItem(SAVED) ?? '{}');
  } catch {
    return {};
  }
}
const saved = load();
const today = () => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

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
      before: lookById(snap.lookId).gift ? s.before : snap.lookId,
      // The letter isn't part of the history, so the picture always shows it as it is now.
      settings: lookById(snap.lookId).gift ? { ...snap.settings, text: s.card.letter } : snap.settings,
      [from]: s[from].slice(0, -1),
      [to]: [...s[to], { settings: s.settings, frame: s.frame, lookId: s.lookId }],
    });
  };
  return {
    settings: { ...LOOKS[0].settings, cut: saved.cut ?? true },
    lookId: LOOKS[0].id,
    frame: FRAME0,
    typed: null,
    card: saved.card ?? { letter: LETTERS[0].text, title: LETTERS[0].title, line: today() },
    before: LOOKS[0].id,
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
    maskTool: 'keep',
    maskSize: 30,
    maskSteps: 0,
    count: 0,
    phrases: 0,
    backend: null,
    notice: null,
    saving: false,
    thumbs: {},
    film: false,
    shots: [],
    shot: 0,
    pace: 'easy',
    song: null,
    songStart: 0,
    onBeat: true,

    edit: (p) =>
      set((s) => ({
        ...remember(Object.keys(p).join()),
        settings: { ...s.settings, ...p },
        ...(p.text !== undefined && !lookById(s.lookId).gift ? { typed: p.text } : {}),
      })),
    reframe: (p) => set((s) => ({ ...remember('frame:' + Object.keys(p).join()), frame: { ...s.frame, ...p } })),
    setCard: (p) =>
      set((s) => ({
        card: { ...s.card, ...p },
        ...(p.letter !== undefined && lookById(s.lookId).gift ? { settings: { ...s.settings, text: p.letter } } : {}),
      })),
    pickLook: (id) => {
      const s = get();
      const look = lookById(id);
      const next = { ...look.settings, focus: s.settings.focus, cut: s.settings.cut };
      if (look.gift) {
        next.text = s.card.letter;
        // Moving between papers keeps the size of the writing.
        if (lookById(s.lookId).gift) next.words = s.settings.words;
      } else if (next.mode === 'words' && s.typed?.trim()) next.text = s.typed;
      set({ ...remember('look'), settings: next, lookId: id, rub: false, before: look.gift ? s.before : id });
    },
    undo: () => travel('past'),
    redo: () => travel('future'),
    ui: (p) => set(p),
  };
});

export const isGift = (s: { lookId: string }) => !!lookById(s.lookId).gift;

let saving = 0;
useStore.subscribe((s, p) => {
  if (s.card === p.card && s.settings.cut === p.settings.cut) return;
  clearTimeout(saving);
  saving = window.setTimeout(() => {
    try {
      localStorage.setItem(SAVED, JSON.stringify({ cut: s.settings.cut, card: s.card }));
    } catch {
      // Private windows may refuse. Nothing else depends on it.
    }
  }, 400);
});
