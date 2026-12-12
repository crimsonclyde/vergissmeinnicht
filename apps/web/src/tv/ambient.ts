import { useEffect, useState } from 'react';
import { nativeDashboard, tvAction, tvResource } from './tv-local.ts';

export { nativeDashboard as nativeAmbient } from './tv-local.ts';

export type AmbientVariant = {
  width: number; height: number; codec: string; bytes: number; durationMs: number; hasAudio: boolean; supported: boolean;
};
export type Attribution = { artist: string; licence: string; licenceUrl: string; sourceUrl: string };
export type AmbientCatalogueScene = Attribution & {
  id: string; version: number; title: string; description: string; category: string; seasons: string[];
  loop: string; variants: AmbientVariant[]; autoVariant?: number; audioBytes: number; previewBytes: number;
};
export type InstalledAmbientScene = Attribution & {
  id: string; version: number; title: string; description: string; width: number; height: number; codec: string;
  durationMs: number; hasAudio: boolean; hasSeparateAudio: boolean; bytes: number; personal: boolean;
  available: boolean; thumbnail: boolean; loop: string;
};
type Transfer = { id: string; action: string; bytes: number; total?: number; running: boolean; message: string };
export type AmbientState = {
  installed: InstalledAmbientScene[]; catalogue?: AmbientCatalogueScene[]; storageBytes: number;
  catalogueStatus: 'unconfigured' | 'cached' | 'loading' | 'ready' | 'offline';
  previewId?: string; transfer?: Transfer;
};

export function ambientCommand(action: string, values: Record<string, string> = {}) {
  tvAction('ambient', action, values);
}

export function ambientPoster(id: string, installed: boolean, version: number, status?: string) {
  return tvResource('ambient', 'poster', { id, installed: installed ? '1' : '0', version: String(version), status: status ?? '' });
}

export function useAmbientLibrary(open: boolean, discover: boolean, revision: number) {
  const [state, setState] = useState<AmbientState | null>(null);
  useEffect(() => {
    if (!nativeDashboard) return;
    const controller = new AbortController();
    let pending = false;
    async function read() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch(tvResource('ambient', 'state', { discover: discover ? '1' : '0' }), {
          signal: controller.signal, credentials: 'omit', cache: 'no-store',
        });
        if (response.ok && !controller.signal.aborted) {
          const value = await response.json() as AmbientState;
          if (!controller.signal.aborted) setState(value);
        }
      } catch { /* The built-in scenes stay available. */ }
      finally { pending = false; }
    }
    void read();
    const timer = open ? window.setInterval(() => { void read(); }, 650) : undefined;
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [open, discover, revision]);
  return state;
}

export type AmbientSettings = { clip: string; minutes: number; sound: boolean; audio: 'original' | 'separate'; volume: number };
export const defaultAmbientSettings: AmbientSettings = { clip: 'fireplace', minutes: 0, sound: false, audio: 'original', volume: 100 };

export function readAmbientSettings(value: Partial<AmbientSettings> | null): AmbientSettings {
  return {
    clip: typeof value?.clip === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(value.clip) ? value.clip : 'fireplace',
    minutes: typeof value?.minutes === 'number' && [0, 1, 5, 10, 15, 30].includes(value.minutes) ? value.minutes : 0,
    sound: value?.sound === true,
    audio: value?.audio === 'separate' ? 'separate' : 'original',
    volume: typeof value?.volume === 'number' && [0, 10, 25, 50, 75, 100].includes(value.volume) ? value.volume : 100,
  };
}
