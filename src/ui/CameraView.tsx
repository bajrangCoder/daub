import { SwitchCamera, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { studio } from '../engine/studio';
import { useStore } from '../state/store';

/** Shutter controls on top of the live painted camera picture. */
export function CameraView({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [timer, setTimer] = useState(false);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    setReady(false);
    setError('');
    (async () => {
      try {
        if (!navigator.mediaDevices) throw new DOMException('', 'NotSupportedError');
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false,
        });
        if (gone) return stream.getTracks().forEach((t) => t.stop());
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.srcObject = stream;
        await v.play();
        if (gone) return;
        video.current = v;
        studio.startLive(v, facing === 'user');
        const st = useStore.getState();
        if (st.tab === 'motion' || st.tab === 'frame') st.ui({ tab: 'styles' });
        setReady(true);
      } catch (e) {
        if (gone) return;
        const name = e instanceof DOMException ? e.name : '';
        setError(
          name === 'NotAllowedError' ? 'Camera access is off. Allow it in your browser’s site settings, then try again.'
          : name === 'NotFoundError' ? 'No camera found on this device. You can choose a photo instead.'
          : name === 'NotReadableError' ? 'Another app is using the camera. Close it and try again.'
          : 'The camera couldn’t start here. You can choose a photo instead.',
        );
      }
    })();
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  const close = useCallback(() => {
    studio.stopLive();
    onClose();
  }, [onClose]);

  const snap = useCallback(() => {
    const photo = studio.capture();
    if (!photo) return;
    navigator.vibrate?.(12);
    studio.stopLive();
    studio.setPhoto(photo);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!left) return;
    const t = setTimeout(() => (left === 1 ? (setLeft(0), snap()) : setLeft(left - 1)), 1000);
    return () => clearTimeout(t);
  }, [left, snap]);

  return (
    <div className="camera">
      {error ? (
        <div className="camera-error" role="alert">
          <p>{error}</p>
          <button type="button" className="secondary" onClick={close}>Close camera</button>
        </div>
      ) : (
        <>
          {left > 0 && <div className="countdown" key={left} role="status">{left}</div>}
          <div className="shutter-row">
            <button type="button" className="round" aria-label="Close camera" onClick={close}><X /></button>
            <button type="button" className="round text" aria-pressed={timer} aria-label="3 second timer" onClick={() => setTimer(!timer)}>3s</button>
            <button type="button" className="shutter" aria-label="Take photo" disabled={!ready || left > 0} onClick={() => (timer ? setLeft(3) : snap())} />
            <button type="button" className="round" aria-label="Switch camera" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}><SwitchCamera /></button>
            <span className="round ghost" />
          </div>
        </>
      )}
    </div>
  );
}
