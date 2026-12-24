/** A song someone picked. It is decoded here and never leaves the device. */
export interface Song {
  name: string;
  /** Who made it, for the built-in ones. */
  by?: string;
  buffer: AudioBuffer;
  /** Loudness along the song, 0 to 1, for the picture of it. */
  bars: number[];
}

const RATE = 48000;
const BARS = 160;

export async function openSong(file: Blob, name: string): Promise<Song> {
  if (file.size > 80e6) throw new Error('That file is too big. Try one under 80 MB.');
  const ctx = new OfflineAudioContext(2, 1, RATE);
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('That song couldn’t be opened. Try an MP3, M4A or WAV file.');
  }
  if (buffer.duration < 1) throw new Error('That sound is too short.');
  const d = buffer.getChannelData(0);
  const step = d.length / BARS;
  const loud = Array.from({ length: BARS }, (_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.floor(i * step); j < Math.min(d.length, (i + 1) * step); j += 16, n++) sum += d[j] * d[j];
    return Math.sqrt(sum / Math.max(1, n));
  });
  const top = Math.max(1e-6, ...loud);
  return { name: name.replace(/\.[a-z0-9]{2,4}$/i, ''), buffer, bars: loud.map((v) => v / top) };
}

/** The liveliest part, which is usually the chorus. */
export function bestStart(song: Song, seconds: number) {
  const spare = song.buffer.duration - seconds;
  if (spare <= 0) return 0;
  const per = song.buffer.duration / BARS;
  const n = Math.max(1, Math.round(seconds / per));
  let best = 0;
  let at = 0;
  for (let i = 0; i + n <= BARS; i++) {
    let sum = 0;
    for (let j = i; j < i + n; j++) sum += song.bars[j];
    if (sum > best * 1.02) [best, at] = [sum, i];
  }
  return Math.min(spare, at * per);
}

/** The chosen part, repeated if the song is shorter than the film, with soft ends. */
export function cutSong(song: Song, start: number, seconds: number): AudioBuffer {
  const { buffer } = song;
  const n = Math.round(seconds * RATE);
  const from = Math.round(start * RATE);
  const out = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: RATE });
  const fadeIn = (start > 0.05 ? 0.25 : 0.01) * RATE;
  const fadeOut = Math.min(1.8, seconds / 4) * RATE;
  for (let c = 0; c < 2; c++) {
    const src = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
    const dst = out.getChannelData(c);
    for (let i = 0; i < n; i++) dst[i] = src[(from + i) % src.length] * Math.min(1, i / fadeIn) * Math.min(1, (n - i) / fadeOut);
  }
  return out;
}

/** Times of the beats, or none when the music has no clear pulse. */
export function findBeats(audio: AudioBuffer): number[] {
  // How much louder each hundredth of a second gets, in the bass and overall.
  const hop = RATE / 100;
  const n = Math.floor(audio.length / hop);
  const [l, r] = [audio.getChannelData(0), audio.getChannelData(1)];
  const rise = new Float32Array(n);
  let low = 0;
  let was = [0, 0];
  for (let i = 0; i < n; i++) {
    let [bass, all] = [0, 0];
    for (let j = i * hop; j < (i + 1) * hop; j++) {
      const v = (l[j] + r[j]) / 2;
      low += (v - low) * 0.02;
      bass += low * low;
      all += v * v;
    }
    const now = [Math.log1p(4e3 * (bass / hop)), Math.log1p(1e3 * (all / hop))];
    rise[i] = Math.max(0, now[0] - was[0]) + Math.max(0, now[1] - was[1]);
    was = now;
  }
  const mean = rise.reduce((a, b) => a + b, 0) / n;
  const power = rise.reduce((a, b) => a + (b - mean) ** 2, 0);
  if (!(power > 1e-6)) return [];

  // The gap that repeats best, leaning towards a comfortable 110 beats a minute.
  let gap = 0;
  let best = 0;
  for (let lag = 33; lag <= 100; lag++) {
    let sum = 0;
    for (let i = lag; i < n; i++) sum += (rise[i] - mean) * (rise[i - lag] - mean);
    const score = (sum / power) * Math.exp(-0.5 * (Math.log2(lag / 54.5) / 0.7) ** 2);
    if (score > best) [best, gap] = [score, lag];
  }
  if (best < 0.08) return [];

  // The chain of beats that hits the loudest rises while keeping an even gap.
  const scale = Math.sqrt(power / n);
  const total = new Float32Array(n);
  const back = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let top = 0;
    for (let j = Math.max(0, i - gap * 2); j <= i - gap / 2; j++) {
      const v = total[j] - 60 * Math.log((i - j) / gap) ** 2;
      if (v > top) [top, back[i]] = [v, j];
    }
    total[i] = rise[i] / scale + top;
  }
  let at = 0;
  for (let i = Math.max(0, n - gap); i < n; i++) if (total[i] > total[at]) at = i;
  const beats: number[] = [];
  for (; at >= 0; at = back[at]) beats.push(at / 100);
  return beats.reverse();
}

/** Puts the music under a finished film. The pictures are copied as they are, so this is quick. */
export async function addSong(video: Blob, song: Song, start: number): Promise<Blob> {
  const mb = await import('mediabunny');
  if (!(await mb.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE }))) (await import('@mediabunny/aac-encoder')).registerAacEncoder();
  const input = new mb.Input({ source: new mb.BlobSource(video), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track?.codec) throw new Error('The music could not be added on this device.');
    const seconds = await track.computeDuration();
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const pictures = new mb.EncodedVideoPacketSource(track.codec);
    const sound = new mb.AudioBufferSource({ codec: 'aac', bitrate: 192_000 });
    output.addVideoTrack(pictures);
    output.addAudioTrack(sound);
    await output.start();
    const copy = async () => {
      const decoderConfig = (await track.getDecoderConfig()) ?? undefined;
      for await (const p of new mb.EncodedPacketSink(track).packets()) await pictures.add(p, { decoderConfig });
      pictures.close();
    };
    const play = async () => {
      await sound.add(cutSong(song, start, seconds));
      sound.close();
    };
    await Promise.all([copy(), play()]);
    await output.finalize();
    return new Blob([target.buffer!], { type: 'video/mp4' });
  } finally {
    input.dispose();
  }
}
