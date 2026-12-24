import { Check, Copy, Download, FileText, Music as Note, Printer, RectangleVertical, Scaling, Scissors, Share, Smartphone, Type, Volume2, VolumeX, X } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { canShare, download, filmSeconds, MAX_EXPORT, PAPERS, renderPrint, renderStill, renderVideo, renderWallpaper, type PaperId, share, stillSize, wallpaperSize } from '../engine/export';
import { addSong, cutSong, findBeats } from '../engine/music';
import { isTouch, studio } from '../engine/studio';
import { isGift, useStore } from '../state/store';
import { Music } from './Music';

type Kind = 'video' | 'picture' | 'print' | 'profile';
type Panel = 'music' | 'caption' | 'shape' | 'size' | 'paper' | 'file';
const SIZES = { 2048: 'Small', 4096: 'Large', 8192: 'Huge', phone: 'Phone wallpaper' } as const;

/** One row of choices. Its name is on the button that opened it. */
function Options<T extends string>(p: { label: string; value: T; options: { id: T; label: string }[]; hint?: string; onChange: (v: T) => void }) {
  return (
    <div className="options" role="group" aria-label={p.label}>
      <div className="row">
        {p.options.map((o) => <button key={o.id} type="button" className="chip" aria-pressed={o.id === p.value} onClick={() => p.onChange(o.id)}>{o.label}</button>)}
      </div>
      {p.hint && <p className="hint small">{p.hint}</p>}
    </div>
  );
}

/** Opens with the film already being made. Changing anything simply makes it again. */
export function SaveSheet() {
  const dlg = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind>(() => (isGift(useStore.getState()) ? 'print' : 'video'));
  const [open, setOpen] = useState<Panel | null>(null);
  const [paper, setPaper] = useState<PaperId>('a4');
  const [file, setFile] = useState<'pdf' | 'jpg'>('pdf');
  const [shape, setShape] = useState<'reel' | 'art'>('reel');
  const [caption, setCaption] = useState(() => (isGift(useStore.getState()) ? useStore.getState().card.title.trim() : ''));
  const [size, setSize] = useState<'2048' | '4096' | '8192' | 'phone'>(MAX_EXPORT > 4096 ? '4096' : '2048');
  const [clear, setClear] = useState(false);
  const [done, setDone] = useState<{ blob: Blob; url: string; kind: Kind } | null>(null);
  const [progress, setProgress] = useState<number | null>(0);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const song = useStore((s) => s.song);
  const songStart = useStore((s) => s.songStart);
  const onBeat = useStore((s) => s.onBeat && s.film && s.shots.length > 1);
  /** Sound on. Some browsers only allow it after a tap. */
  const [loud, setLoud] = useState(true);
  /** The last film without music, so changing the song doesn't film it again. */
  const silent = useRef<{ key: string; blob: Blob } | null>(null);
  const [seconds] = useState(() => filmSeconds());
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    dlg.current?.showModal();
    studio.pause();
  }, []);

  const makeVideo = async (signal: AbortSignal) => {
    const text = caption.trim();
    // Beats are counted from the start of the chosen part, with room for the film to grow.
    const beats = song && onBeat ? findBeats(cutSong(song, songStart, seconds + 12)) : [];
    const key = JSON.stringify([shape, text, beats]);
    if (silent.current?.key !== key) {
      const blob = await renderVideo({ shape, caption: text, beats, signal, onProgress: (p) => !signal.aborted && setProgress(p) });
      silent.current = { key, blob };
    }
    const { blob } = silent.current;
    return song ? await addSong(blob, song, songStart) : blob;
  };

  useEffect(() => {
    const stop = new AbortController();
    setProgress(0);
    setError('');
    setCopied(false);
    const start = setTimeout(() => {
      // One at a time: two exports together could run a phone out of memory.
      queue.current = queue.current.then(async () => {
        if (stop.signal.aborted) return;
        try {
          let view: Blob | null = null;
          const print = kind === 'print' ? await renderPrint(paper, file) : null;
          if (print) view = print.preview;
          const blob =
            print ? print.file
            : kind === 'video'
              ? await makeVideo(stop.signal)
              : kind === 'picture' && size === 'phone' ? await renderWallpaper()
              : await renderStill(kind === 'profile' ? 2048 : +size, { circle: kind === 'profile', clear, type: +size > 4096 && !clear ? 'jpg' : 'png' });
          if (stop.signal.aborted) return;
          setDone({ blob, url: URL.createObjectURL(view ?? blob), kind });
          setProgress(null);
        } catch (e) {
          if (stop.signal.aborted) return;
          setProgress(null);
          setDone(null);
          setError((e as Error).message || 'That did not work. Try a smaller size.');
        }
      });
    }, caption ? 700 : 60);
    return () => {
      clearTimeout(start);
      stop.abort();
    };
    // Music only matters to the video.
  }, [kind, shape, caption, size, clear, paper, file, ...(kind === 'video' ? [song, songStart, onBeat] : [null, 0, false])]);
  useEffect(() => () => void (done && URL.revokeObjectURL(done.url)), [done]);

  const busy = progress !== null;
  const video = useRef<HTMLVideoElement | null>(null);
  const watch = useCallback((v: HTMLVideoElement | null) => void (video.current = v), []);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.muted = !song || !loud || busy;
    v.play().catch(() => {
      if (video.current !== v || v.muted) return;
      v.muted = true;
      setLoud(false);
      void v.play().catch(() => {});
    });
  }, [done, song, loud, busy, kind]);
  const wallpaper = kind === 'picture' && size === 'phone';
  const sharing = !!done && canShare(done.blob);
  const fits = done?.kind === kind;
  const sizes = (['2048', '4096', '8192'] as const).filter((v) => +v <= MAX_EXPORT);
  const tool = (id: Panel, icon: ReactNode, label: string, set = false) => (
    <button type="button" className="tool" aria-expanded={open === id} data-set={set || undefined} onClick={() => setOpen(open === id ? null : id)}>{icon}<span>{label}</span></button>
  );
  return (
    <dialog
      ref={dlg} className="sheet" aria-label="Save" onClose={() => useStore.getState().ui({ saving: false })}
      onClick={(e) => e.target === dlg.current && dlg.current.close()}
    >
      <div className="sheet-in" data-open={open ?? undefined}>
        <header>
          <div className="segments" role="group" aria-label="What to save">
            {([['video', 'Video'], ['picture', 'Picture'], ['print', 'Print'], ['profile', 'Profile']] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={kind === id} onClick={() => { setKind(id); setOpen(null); }}>{label}</button>
            ))}
          </div>
          <button type="button" className="icon" aria-label="Close" onClick={() => dlg.current?.close()}><X /></button>
        </header>

        <div className="preview" data-busy={busy || undefined} data-clear={(clear && !wallpaper && (kind === 'picture' || kind === 'profile')) || undefined}>
          {done && fits && (kind === 'video' ? <video ref={watch} key={done.url} src={done.url} loop playsInline /> : <img src={done.url} alt="Your finished picture" />)}
          {done && fits && kind === 'video' && song && !busy && (
            <button type="button" className="icon sound" aria-label={loud ? 'Mute' : 'Play sound'} title={loud ? 'Mute' : 'Play sound'} onClick={() => setLoud(!loud)}>{loud ? <Volume2 /> : <VolumeX />}</button>
          )}
          {busy && <div className="making" role="status"><progress value={kind === 'video' ? progress : undefined} max={1} />{kind === 'video' ? 'Filming your picture…' : 'Making your picture…'}</div>}
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        {/* Each button shows what is chosen now. Its options only appear when it is tapped. */}
        <div className="tools">
          {kind === 'video' && (
            <>
              {tool('music', <Note />, (open !== 'music' && song?.name) || 'Music', !!song)}
              {tool('caption', <Type />, (open !== 'caption' && caption.trim()) || 'Caption', !!caption.trim())}
              {tool('shape', <RectangleVertical />, shape === 'reel' ? 'Reel' : 'As picture')}
            </>
          )}
          {kind === 'picture' && tool('size', wallpaper ? <Smartphone /> : <Scaling />, SIZES[size])}
          {kind === 'print' && (
            <>
              {tool('paper', <FileText />, PAPERS[paper].label)}
              {tool('file', <Printer />, file === 'pdf' ? 'PDF' : 'JPG')}
            </>
          )}
          {((kind === 'picture' && !wallpaper) || kind === 'profile') && (
            <button type="button" className="tool" aria-pressed={clear} onClick={() => setClear(!clear)}><Scissors /><span>See-through</span></button>
          )}
        </div>

        {open === 'music' && <Music seconds={seconds} />}
        {open === 'caption' && (
          <label className="say">
            <input type="text" value={caption} maxLength={70} autoFocus aria-label="Caption" placeholder="Words to show on the video" onChange={(e) => setCaption(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setOpen(null)} />
          </label>
        )}
        {open === 'shape' && <Options label="Shape" value={shape} onChange={setShape} options={[{ id: 'reel', label: 'Reel or story' }, { id: 'art', label: 'Same as picture' }]} />}
        {open === 'size' && (
          <Options
            label="Size" value={size} onChange={setSize} options={[...sizes, 'phone' as const].map((id) => ({ id, label: SIZES[id] }))}
            hint={wallpaper ? `${wallpaperSize().w} × ${wallpaperSize().h}, with room for the clock` : `${stillSize(+size, false).w} × ${stillSize(+size, false).h}`}
          />
        )}
        {open === 'paper' && <Options label="Paper" value={paper} onChange={setPaper} options={(Object.keys(PAPERS) as PaperId[]).map((id) => ({ id, label: PAPERS[id].label }))} />}
        {open === 'file' && <Options label="File" value={file} onChange={setFile} options={[{ id: 'pdf', label: 'PDF, exact size' }, { id: 'jpg', label: 'JPG, for photo shops' }]} />}

        <div className="sheet-actions">
          {sharing && (
            <button type="button" className="primary" disabled={busy || !fits} onClick={() => done && void share(done.blob).catch((e: Error) => e.name !== 'AbortError' && setError('Sharing did not work here. Download it instead.'))}><Share /> {kind === 'video' && isTouch ? 'Share to story or status' : 'Share'}</button>
          )}
          <button type="button" className={sharing ? 'secondary round' : 'primary'} aria-label="Download" title="Download" disabled={busy || !fits} onClick={() => done && download(done.blob)}><Download />{!sharing && ' Download'}</button>
          {!sharing && done?.blob.type === 'image/png' && fits && 'ClipboardItem' in window && (
            <button
              type="button" className="secondary round" aria-label={copied ? 'Copied' : 'Copy'} title={copied ? 'Copied' : 'Copy'} disabled={busy}
              onClick={() => void navigator.clipboard.write([new ClipboardItem({ 'image/png': done.blob })]).then(() => setCopied(true), () => setError('Copying is blocked here. Download it instead.'))}
            >{copied ? <Check /> : <Copy />}</button>
          )}
        </div>
      </div>
    </dialog>
  );
}
