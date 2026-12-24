import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';

export function About({ onClose }: { onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => dlg.current?.showModal(), []);
  return (
    <dialog ref={dlg} className="sheet" aria-labelledby="about" onClose={onClose} onClick={(e) => e.target === dlg.current && dlg.current.close()}>
      <div className="sheet-in about">
        <header>
          <h2 id="about">Your photos stay with you</h2>
          <button type="button" className="icon" aria-label="Close" onClick={() => dlg.current?.close()}><X /></button>
        </header>
        <p>Everything happens on this device: finding the person, painting, and making the film. Your photos, letters, songs and films are never uploaded to any server.</p>
        <p>There is no account and no tracking. Only an unfinished gift letter and your background choice are remembered, in this browser. A picture leaves your device only when you share it yourself.</p>
        <p>Daub is open source. You can read the code or help improve it <a href="https://github.com/bajrangCoder/daub" target="_blank" rel="noreferrer">on GitHub</a>.</p>
        <p className="made">
          Made with <span role="img" aria-label="love">♥</span> by <a href="https://github.com/bajrangCoder" target="_blank" rel="noreferrer">Raunak</a>
        </p>
      </div>
    </dialog>
  );
}
