import { Music as Note, SkipForward, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { bestStart, openSong, type Song } from '../engine/music';
import { useStore } from '../state/store';
import { MOODS, TRACKS, type Mood } from '../state/tracks';
import { Toggle } from './Controls';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Music for the film: tap a mood or pick a song, then slide to the part that should play. */
export function Music({ seconds }: { seconds: number }) {
  const song = useStore((s) => s.song);
  const start = useStore((s) => s.songStart);
  const onBeat = useStore((s) => s.onBeat);
  const several = useStore((s) => s.film && s.shots.length > 1);
  const { ui } = useStore.getState();
  const file = useRef<HTMLInputElement>(null);
  const [opening, setOpening] = useState<Mood | 'own' | null>(null);
  const track = TRACKS.find((t) => t.title === song?.name && t.by === song.by);
  const [error, setError] = useState('');

  const open = async (what: Mood | 'own', get: () => Promise<Song>) => {
    setOpening(what);
    setError('');
    try {
      const next = await get();
      ui({ song: next, songStart: bestStart(next, seconds) });
    } catch (e) {
      setError((e as Error).message);
    }
    setOpening(null);
  };
  /** The first song of a mood, or the one after what is playing. */
  const play = (mood: Mood) => {
    const list = TRACKS.filter((t) => t.mood === mood);
    const next = list[(list.findIndex((t) => t === track) + 1) % list.length];
    void open(mood, async () => {
      const r = await fetch(`${import.meta.env.BASE_URL}music/${next.file}.mp3`).catch(() => null);
      if (!r?.ok) throw new Error('That song couldn’t be loaded. Check your connection and try again.');
      return { ...(await openSong(await r.blob(), next.title)), by: next.by };
    });
  };

  return (
    <div className="music" role="group" aria-label="Music">
      {song ? (
        <>
          <div className="song">
            <span>{song.name}{song.by && <small> by {song.by}</small>}</span>
            {track && <button type="button" className="icon" aria-label="Another song like this" title="Another song like this" disabled={!!opening} onClick={() => play(track.mood)}><SkipForward /></button>}
            <button type="button" className="icon" aria-label="Remove the music" title="Remove the music" onClick={() => ui({ song: null })}><X /></button>
          </div>
          <Part bars={song.bars} length={song.buffer.duration} seconds={seconds} start={start} onChange={(songStart) => ui({ songStart })} />
          {several && <Toggle label="Change photos on the beat" on={onBeat} onChange={(v) => ui({ onBeat: v })} />}
        </>
      ) : (
        <>
          <div className="row">
            {MOODS.map((m) => <button key={m} type="button" className="chip" disabled={!!opening} onClick={() => play(m)}>{opening === m ? 'Opening…' : m}</button>)}
            <button type="button" className="chip" disabled={!!opening} onClick={() => file.current?.click()}><Note /> {opening === 'own' ? 'Opening…' : 'Your own song'}</button>
          </div>
          <p className="hint small">For hit songs, use the music button in Instagram or WhatsApp when you post.</p>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <input
        ref={file} type="file" hidden accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac" aria-label="Song file"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void open('own', () => openSong(f, f.name)); e.target.value = ''; }}
      />
    </div>
  );
}

/** The whole song as bars, with a window over the part that plays. */
function Part(p: { bars: number[]; length: number; seconds: number; start: number; onChange: (start: number) => void }) {
  const spare = Math.max(0, p.length - p.seconds);
  const [held, setHeld] = useState<number | null>(null);
  const grab = useRef(0);
  const start = Math.min(spare, held ?? p.start);
  const end = Math.min(p.length, start + p.seconds);
  const at = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return ((e.clientX - box.left) / box.width) * p.length;
  };
  const clamp = (v: number) => Math.min(spare, Math.max(0, v));
  if (!spare) return <p className="hint small">Short song, so it repeats.</p>;
  return (
    <div className="part">
      <div
        className="wave" role="slider" tabIndex={0} aria-label="Part of the song" aria-valuemin={0} aria-valuemax={Math.round(spare)} aria-valuenow={Math.round(start)}
        aria-valuetext={`${clock(start)} to ${clock(end)}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const t = at(e);
          // Touching outside the window brings it there.
          const inside = t >= start && t <= end;
          grab.current = inside ? t - start : p.seconds / 2;
          setHeld(clamp(t - grab.current));
        }}
        onPointerMove={(e) => held !== null && setHeld(clamp(at(e) - grab.current))}
        onPointerUp={() => {
          if (held !== null) p.onChange(held);
          setHeld(null);
        }}
        onPointerCancel={() => setHeld(null)}
        onKeyDown={(e) => {
          const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
          if (!by) return;
          e.preventDefault();
          p.onChange(clamp(start + by));
        }}
      >
        <svg viewBox={`0 0 ${p.bars.length} 40`} preserveAspectRatio="none" aria-hidden="true">
          {p.bars.map((v, i) => {
            const t = ((i + 0.5) / p.bars.length) * p.length;
            const h = 3 + v * 35;
            return <rect key={i} x={i + 0.2} y={20 - h / 2} width={0.6} height={h} opacity={t >= start && t <= end ? 1 : 0.35} />;
          })}
        </svg>
        <i style={{ left: `${(start / p.length) * 100}%`, width: `${((end - start) / p.length) * 100}%` }} />
      </div>
    </div>
  );
}
