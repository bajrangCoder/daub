import { Check, Copy, Download, Share2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { canShare, download, MAX_EXPORT, renderStill, renderVideo, share, stillSize } from '../engine/export';
import { studio } from '../engine/studio';
import { useStore } from '../state/store';
import { Choices, Toggle } from './Controls';

type Kind = 'picture' | 'profile' | 'video';

export function ExportSheet() {
  const dlg = useRef<HTMLDialogElement>(null);
  const settings = useStore((s) => s.settings);
  const count = useStore((s) => s.count);
  const { ui } = useStore.getState();
  const [kind, setKind] = useState<Kind>('picture');
  const [size, setSize] = useState<'2048' | '4096' | '8192'>(MAX_EXPORT > 4096 ? '4096' : '2048');
  const [clear, setClear] = useState(false);
  const [shape, setShape] = useState<'reel' | 'art'>('reel');
  const [caption, setCaption] = useState('');
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ blob: Blob; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    dlg.current?.showModal();
    studio.pause();
    return () => abort.current?.abort();
  }, []);
  useEffect(() => () => void (done && URL.revokeObjectURL(done.url)), [done]);
  // Any change makes the finished file stale.
  useEffect(() => {
    setDone(null);
    setError('');
    setCopied(false);
  }, [kind, size, clear, shape, caption]);

  const make = async () => {
    setWorking(true);
    setProgress(0);
    setError('');
    abort.current = new AbortController();
    try {
      const blob =
        kind === 'video'
          ? await renderVideo({ shape, caption: caption.trim(), onProgress: setProgress, signal: abort.current.signal })
          : await renderStill(kind === 'profile' ? 2048 : +size, { circle: kind === 'profile', clear, type: clear ? 'png' : +size > 4096 ? 'jpg' : 'png' });
      setDone({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message || 'That did not work. Try a smaller size.');
    } finally {
      setWorking(false);
    }
  };

  const long = kind === 'profile' ? 2048 : +size;
  const dim = stillSize(long, kind === 'profile');
  const tileHeight = (studio.scene ? Math.sqrt((studio.scene.aspect / Math.max(1, count)) / studio.tiles.aspect) : 1) * dim.h;
  const tiny = settings.mode === 'words' && kind !== 'video' && tileHeight < 9;
  const sizes = ([['2048', 'Share'], ['4096', 'Print'], ['8192', 'Poster']] as const).filter(([v]) => +v <= MAX_EXPORT);

  return (
    <dialog
      ref={dlg} className="sheet" aria-label="Save your picture" onClose={() => ui({ exporting: false })}
      onClick={(e) => e.target === dlg.current && !working && dlg.current.close()}
    >
      <div className="sheet-in">
        <header>
          <h2>Save it</h2>
          <button type="button" className="round" aria-label="Close" onClick={() => dlg.current?.close()}><X /></button>
        </header>
        <div className="mode" role="group" aria-label="What to save">
          {([['picture', 'Picture'], ['profile', 'Profile pic'], ['video', 'Video']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={kind === id} disabled={working} onClick={() => setKind(id)}>{label}</button>
          ))}
        </div>

        {done && (
          <div className="result" data-round={kind === 'profile' || undefined}>
            {kind === 'video' ? <video src={done.url} autoPlay loop muted playsInline controls /> : <img src={done.url} alt="Your finished picture" />}
          </div>
        )}

        {!done && (
          <fieldset className="plain" disabled={working}>
            {kind === 'picture' && (
              <Choices label="Size" value={size} onChange={setSize} options={sizes.map(([id, l]) => ({ id, label: `${l} · ${stillSize(+id, false).w}×${stillSize(+id, false).h}` }))} />
            )}
            {kind === 'profile' && <p className="hint">A round 2048 px picture centred on the face. Move the centre with the spotlight ring under Colour.</p>}
            {kind !== 'video' && <Toggle label="See-through background" hint="Good for stickers" on={clear} onChange={setClear} />}
            {kind === 'video' && (
              <>
                <Choices label="Shape" value={shape} onChange={setShape} options={[{ id: 'reel', label: 'Reel or story · 1080×1920' }, { id: 'art', label: 'Same as picture' }]} />
                <label className="words">
                  <span>Caption on the video</span>
                  <input type="text" value={caption} maxLength={70} placeholder="Optional" onChange={(e) => setCaption(e.target.value)} />
                </label>
                <p className="hint">Shows the painting being made, for {(settings.seconds + 2).toFixed(0)} seconds. Change the length under Motion.</p>
              </>
            )}
            {tiny && <p className="hint">At this size single words will be too small to read. For readable words, use fewer of them{+size < MAX_EXPORT && kind === 'picture' ? ' or a bigger size' : ''}.</p>}
          </fieldset>
        )}

        {error && <p className="error" role="alert">{error}</p>}

        {working ? (
          <div className="making">
            <progress value={kind === 'video' ? progress : undefined} max={1} />
            <span>{kind === 'video' ? `Filming… ${Math.round(progress * 100)}%` : 'Making your picture…'}</span>
            {kind === 'video' && <button type="button" className="secondary" onClick={() => abort.current?.abort()}>Cancel</button>}
          </div>
        ) : done ? (
          <div className="sheet-actions">
            <button type="button" className="primary" onClick={() => download(done.blob)}><Download /> Download</button>
            {canShare(done.blob) && (
              <button type="button" className="secondary" onClick={() => void share(done.blob).catch((e: Error) => e.name !== 'AbortError' && setError('Sharing did not work here. Download it instead.'))}><Share2 /> Share</button>
            )}
            {done.blob.type === 'image/png' && 'ClipboardItem' in window && (
              <button
                type="button" className="secondary"
                onClick={() => void navigator.clipboard.write([new ClipboardItem({ 'image/png': done.blob })]).then(() => setCopied(true), () => setError('Copying is blocked here. Download it instead.'))}
              >{copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}</button>
            )}
            <span className="filesize">{(done.blob.size / 1e6).toFixed(1)} MB</span>
          </div>
        ) : (
          <button type="button" className="primary wide" onClick={() => void make()}>{kind === 'video' ? 'Make the video' : 'Make the picture'}</button>
        )}
      </div>
    </dialog>
  );
}
