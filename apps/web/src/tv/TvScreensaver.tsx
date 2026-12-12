import { useEffect, useRef, useState } from 'react';
import landscapePoster from '../places/art/scotland/landscape-wide.webp';
import ligurianPoster from '../places/art/it/landscape-wide.webp';
import riversidePoster from '../places/art/uk/landscape-wide.webp';

export type SaverClip = {
  id: string; title: string; src?: string; poster?: string; description?: string; stills?: readonly string[];
};
type AmbientSample = SaverClip & { src: string; poster: string; description: string; durationSeconds: number };

const motionScenes = [
  { id: 'polar-lights', title: 'Polar Lights', description: 'Aurora ribbons ripple above the snowy mountains.' },
  { id: 'forest-sunbeams', title: 'Forest Sunbeams', description: 'Warm shafts of sunlight shift between the trees.' },
  { id: 'turquoise-coast', title: 'Turquoise Coast', description: 'Shimmering surf rolls across the blue water.' },
  { id: 'alpine-cloud-sea', title: 'Alpine Cloud Sea', description: 'Low clouds stream through the alpine valleys.' },
].map(scene => ({
  ...scene, durationSeconds: 12, src: `/tv-media/${scene.id}.mp4`, poster: `/tv-media/${scene.id}.webp`,
}));

export const ambientSamples: readonly AmbientSample[] = [
  ...motionScenes,
  { id: 'northern-coast', title: 'Northern Coast', src: '/tv-media/northern-coast.mp4', poster: landscapePoster,
    durationSeconds: 16, description: 'A slow drift across a painted coastline and its standing stones.' },
  { id: 'ligurian-mist', title: 'Ligurian Mist', src: '/tv-media/ligurian-mist.mp4', poster: ligurianPoster,
    durationSeconds: 16, description: 'A hillside village rises above the wooded valleys of Liguria.' },
  { id: 'riverside-evening', title: 'Riverside Evening', src: '/tv-media/riverside-evening.mp4', poster: riversidePoster,
    durationSeconds: 16, description: 'A quiet view of the river and a London pub.' },
];
const stillImages = motionScenes.map(scene => scene.poster);
export const scenicSaver: SaverClip = {
  id: 'landscape', title: 'Still images', poster: stillImages[0] ?? landscapePoster,
  description: 'A rotating gallery of four landscapes. Each picture stays for 30 seconds.',
  stills: stillImages,
};
const fireplace: SaverClip = { id: 'fireplace', title: 'Fireplace', src: '/tv-media/fireplace.mp4', poster: '/tv-media/fireplace.webp' };
const assetName = /^[a-z0-9][a-z0-9-]*$/;
const bundledClips = [fireplace, ...ambientSamples, scenicSaver];

export function useSaverClips() {
  const [clips, setClips] = useState<readonly SaverClip[]>(bundledClips);
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/tv-media/clips.json', { signal: controller.signal }).then(async response => {
      if (!response.ok) return;
      const entries: { id?: unknown; title?: unknown }[] = await response.json();
      if (!Array.isArray(entries) || controller.signal.aborted) return;
      const found = entries.flatMap(entry => {
        if (!entry || typeof entry.id !== 'string' || entry.id.startsWith('catalogue-') || entry.id.startsWith('personal-') || !assetName.test(entry.id) || typeof entry.title !== 'string' || bundledClips.some(clip => clip.id === entry.id)) return [];
        return [{ id: entry.id, title: entry.title, src: `/tv-media/${entry.id}.mp4` }];
      });
      setClips([...bundledClips, ...found]);
    }).catch(() => undefined);
    return () => controller.abort();
  }, []);
  return clips;
}

export function TvScreensaver({ clip, sound, volume, onExit }: { clip: SaverClip; sound: boolean; volume: number; onExit: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const [failed, setFailed] = useState(false);
  const [reduceMotion] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [slide, setSlide] = useState(0);
  const stills = clip.stills;
  const still = stills?.[slide] ?? clip.poster;
  useEffect(() => {
    if (!stills || stills.length < 2) return;
    const timer = window.setInterval(() => setSlide(previous => (previous + 1) % stills.length), 30_000);
    return () => clearInterval(timer);
  }, [stills]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    button.current?.focus();
    const leave = (event: KeyboardEvent) => { event.preventDefault(); event.stopImmediatePropagation(); onExit(); };
    const hide = () => { if (document.hidden) onExit(); };
    window.addEventListener('keydown', leave, true);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('keydown', leave, true);
      document.removeEventListener('visibilitychange', hide);
      previous?.focus();
    };
  }, [onExit]);
  return <section className="tv-saver tv-fireplace" role="dialog" aria-modal="true" aria-label={`${clip.title} screensaver`} onClick={onExit}>
    {clip.src && !reduceMotion && !failed && <video ref={element => { if (element) element.volume = volume; }} src={clip.src} poster={clip.poster} autoPlay loop playsInline muted={!sound} onError={() => setFailed(true)} />}
    {still && (!clip.src || reduceMotion || failed) && <img src={still} alt="" />}
    <button className="tv-saver-return" ref={button} onClick={onExit}>Return to the day</button>
  </section>;
}
