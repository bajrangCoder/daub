/** Built-in music, all CC0 1.0 from FreePD.com, cut to the liveliest minute or so. */
export type Mood = 'Romantic' | 'Happy' | 'Calm' | 'Cinematic';
export interface Track { mood: Mood; title: string; by: string; file: string }

const krux = 'Rafael Krux';
const macleod = 'Kevin MacLeod';

export const MOODS: Mood[] = ['Romantic', 'Happy', 'Calm', 'Cinematic'];
export const TRACKS: Track[] = [
  { mood: 'Romantic', title: 'Lovely Piano Song', by: krux, file: 'lovely-piano-song' },
  { mood: 'Romantic', title: 'Romantic Inspiration', by: krux, file: 'romantic-inspiration' },
  { mood: 'Romantic', title: 'Nostalgic Piano', by: krux, file: 'nostalgic-piano' },
  { mood: 'Happy', title: 'Happy Whistling Ukulele', by: krux, file: 'happy-whistling-ukulele' },
  { mood: 'Happy', title: 'Ukulele Song', by: krux, file: 'ukulele-song' },
  { mood: 'Happy', title: 'Funshine', by: macleod, file: 'funshine' },
  { mood: 'Calm', title: 'Pond', by: krux, file: 'pond' },
  { mood: 'Calm', title: 'Shining Stars', by: krux, file: 'shining-stars' },
  { mood: 'Calm', title: 'Study and Relax', by: macleod, file: 'study-and-relax' },
  { mood: 'Cinematic', title: 'Motions', by: krux, file: 'motions' },
  { mood: 'Cinematic', title: 'Emotional Blockbuster 2', by: krux, file: 'emotional-blockbuster-2' },
  { mood: 'Cinematic', title: 'Inspiration', by: krux, file: 'inspiration' },
];
