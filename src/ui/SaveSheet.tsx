import { Check, Copy, Download, Share, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { canShare, download, MAX_EXPORT, PAPERS, renderPrint, renderStill, renderVideo, renderWallpaper, type PaperId, share, stillSize, wallpaperSize } from '../engine/export';
import { isTouch, studio } from '../engine/studio';
import { isGift, useStore } from '../state/store';
import { Choices, Toggle } from './Controls';

type Kind = 'video' | 'picture' | 'print' | 'profile';

/** Opens with the film already being made. Changing anything simply makes it again. */
export function SaveSheet() {
  const dlg = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind>(() => (isGift(useStore.getState()) ? 'print' : 'video'));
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
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    dlg.current?.showModal();
    studio.pause();
  }, []);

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
              ? await renderVideo({ shape, caption: caption.trim(), signal: stop.signal, onProgress: (p) => !stop.signal.aborted && setProgress(p) })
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
  }, [kind, shape, caption, size, clear, paper, file]);
  useEffect(() => () => void (done && URL.revokeObjectURL(done.url)), [done]);

  const busy = progress !== null;
  const wallpaper = kind === 'picture' && size === 'phone';
  const sharing = !!done && canShare(done.blob);
  const fits = done?.kind === kind;
  const sizes = (['2048', '4096', '8192'] as const).filter((v) => +v <= MAX_EXPORT);
  return (
    <dialog
      ref={dlg} className="sheet" aria-label="Save" onClose={() => useStore.getState().ui({ saving: false })}
      onClick={(e) => e.target === dlg.current && dlg.current.close()}
    >
      <div className="sheet-in">
        <header>
          <div className="segments" role="group" aria-label="What to save">
            {([['video', 'Video'], ['picture', 'Picture'], ['print', 'Print'], ['profile', 'Profile']] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>
            ))}
          </div>
          <button type="button" className="icon" aria-label="Close" onClick={() => dlg.current?.close()}><X /></button>
        </header>

        <div className="preview" data-busy={busy || undefined} data-clear={(clear && !wallpaper && (kind === 'picture' || kind === 'profile')) || undefined}>
          {done && fits && (kind === 'video' ? <video key={done.url} src={done.url} autoPlay loop muted playsInline /> : <img src={done.url} alt="Your finished picture" />)}
          {busy && <div className="making" role="status"><progress value={kind === 'video' ? progress : undefined} max={1} />{kind === 'video' ? 'Filming your picture…' : 'Making your picture…'}</div>}
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        {kind === 'video' && (
          <label className="say">
            <span>Caption</span>
            <input type="text" value={caption} maxLength={70} placeholder="Optional, shown on the video" onChange={(e) => setCaption(e.target.value)} />
          </label>
        )}
        {kind === 'video' && <Choices label="Shape" value={shape} onChange={setShape} options={[{ id: 'reel', label: 'Reel or story' }, { id: 'art', label: 'Same as picture' }]} />}
        {kind === 'picture' && (
          <Choices label="Size" value={size} onChange={setSize} options={[...sizes.map((id) => ({ id, label: `${stillSize(+id, false).w} × ${stillSize(+id, false).h}` })), { id: 'phone', label: 'Phone wallpaper' }]} />
        )}
        {kind === 'print' && (
          <>
            <Choices label="Paper" value={paper} onChange={setPaper} options={(Object.keys(PAPERS) as PaperId[]).map((id) => ({ id, label: PAPERS[id].label }))} />
            <Choices label="File" value={file} onChange={setFile} options={[{ id: 'pdf', label: 'PDF, exact size' }, { id: 'jpg', label: 'JPG, for photo shops' }]} />
          </>
        )}
        {wallpaper && <p className="hint">{`${wallpaperSize().w} × ${wallpaperSize().h}, with room at the top for the clock.`}</p>}
        {((kind === 'picture' && !wallpaper) || kind === 'profile') && <Toggle label="See-through background" on={clear} onChange={setClear} />}

        <div className="sheet-actions">
          {sharing && (
            <button type="button" className="primary" disabled={busy || !fits} onClick={() => done && void share(done.blob).catch((e: Error) => e.name !== 'AbortError' && setError('Sharing did not work here. Download it instead.'))}><Share /> {kind === 'print' || !isTouch ? 'Share' : 'Share to story or status'}</button>
          )}
          <button type="button" className={sharing ? 'secondary' : 'primary'} disabled={busy || !fits} onClick={() => done && download(done.blob)}><Download /> Download</button>
          {done?.blob.type === 'image/png' && fits && 'ClipboardItem' in window && (
            <button
              type="button" className="quiet" disabled={busy}
              onClick={() => void navigator.clipboard.write([new ClipboardItem({ 'image/png': done.blob })]).then(() => setCopied(true), () => setError('Copying is blocked here. Download it instead.'))}
            >{copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}</button>
          )}
        </div>
        {done && kind !== 'print' && (
          <p className="hint small">
            {!isTouch
              ? 'For a story or status, send the file to your phone, or make it in Daub there and share it straight away.'
              : sharing
                ? 'Opens your phone’s share menu. Pick Instagram, WhatsApp or any app, then choose story or status there.'
                : 'This browser can’t share files. Download it, then add it to your story or status from your gallery.'}
          </p>
        )}
      </div>
    </dialog>
  );
}
