import { useRef, useState } from 'react';
import { ambientCommand, ambientPoster, nativeAmbient, type AmbientState, type AmbientVariant, type Attribution, type InstalledAmbientScene } from './ambient.ts';
import { ambientSamples, type SaverClip } from './TvScreensaver.tsx';

export type AmbientSection = 'my' | 'discover' | 'import';
type Props = {
  section: AmbientSection; onSection: (section: AmbientSection) => void; active: string;
  state: AmbientState | null; builtIn: readonly SaverClip[];
  onActivate: (id: string) => void; onPreview: (id: string, remote?: boolean) => void;
};

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
function size(bytes: number) {
  if (bytes >= 1024 ** 3) return `${number.format(bytes / 1024 ** 3)} GB`;
  if (bytes >= 1024 ** 2) return `${number.format(bytes / 1024 ** 2)} MB`;
  return `${number.format(bytes / 1024)} KB`;
}
function format(video: Pick<AmbientVariant, 'height' | 'width' | 'codec'>) {
  return `${video.width} × ${video.height} · ${video.codec === 'hevc' ? 'HEVC' : 'H.264'}`;
}

function duration(ms: number) {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function Thumbnail({ src }: { src: string | undefined }) {
  const [failed, setFailed] = useState(false);
  return <div className="tv-ambient-thumbnail">{src && !failed && <img src={src} alt="" onError={() => setFailed(true)} />}</div>;
}

function Credit({ scene }: { scene: Attribution }) {
  return scene.artist ? <details className="tv-ambient-credit">
    <summary>{scene.artist} · {scene.licence}</summary>
    <dl><div><dt>Source</dt><dd>{scene.sourceUrl}</dd></div><div><dt>Licence</dt><dd>{scene.licenceUrl}</dd></div></dl>
  </details> : null;
}

function TransferStatus({ state }: { state: AmbientState | null }) {
  const job = state?.transfer;
  if (!job) return null;
  if (!job.running) return <p className="tv-ambient-transfer" role="status">{job.message}</p>;
  return <div className="tv-ambient-transfer">
    <span role="status">{job.action} in progress{job.bytes > 0 ? ` · ${size(job.bytes)}` : ''}</span>
    {job.total ? <progress aria-label={`${job.action} progress`} max={job.total} value={job.bytes} /> : <progress aria-label={`${job.action} progress`} />}
    {job.action !== 'Remove' && <button onClick={() => ambientCommand('cancel')}>Cancel transfer</button>}
  </div>;
}

export function TvAmbientPicker({ section, onSection, state, active, builtIn, onActivate, onPreview }: Props) {
  const [myId, setMyId] = useState(active);
  const [discoverId, setDiscoverId] = useState('');
  const [selection, setSelection] = useState<{ id: string; variant: string }>({ id: '', variant: '' });
  const [confirm, setConfirm] = useState('');
  const activeTab = useRef<HTMLButtonElement>(null);
  const installed = state?.installed ?? [];
  const library = [...builtIn, ...installed];
  const myScene = library.find(item => item.id === myId) ?? library[0];
  const own = myScene && 'available' in myScene ? myScene : null;
  const builtInScene = myScene && !own ? myScene as SaverClip : null;
  const catalogue = state?.catalogue ?? [];
  const discoveries = [...catalogue, ...ambientSamples];
  const discovery = discoveries.find(scene => scene.id === discoverId) ?? discoveries[0];
  const discoverScene = discovery && 'variants' in discovery ? discovery : undefined;
  const sample = discovery && 'src' in discovery ? discovery : undefined;
  const matching = installed.find(item => item.id === discoverScene?.id);
  const variantValue = selection.id === discoverScene?.id ? selection.variant : '';
  const best = discoverScene?.autoVariant;
  const variantIndex = variantValue === '' ? best : Number(variantValue);
  const variant = variantIndex === undefined ? undefined : discoverScene?.variants[variantIndex];
  const status = state?.catalogueStatus;
  const busy = state?.transfer?.running === true;
  const online = status === 'ready';

  const remove = (scene: InstalledAmbientScene) => {
    setConfirm('');
    if (active === scene.id) onActivate('fireplace');
    ambientCommand('remove', { id: scene.id });
    activeTab.current?.focus();
  };

  const catalogueMessage = status === 'loading' ? 'Checking the online catalogue…' :
    status === 'offline' ? 'Catalogue unavailable. Saved scenes still play offline.' :
    status === 'cached' ? 'Saved catalogue. Refresh to enable downloads.' : '';

  return <div className="tv-ambient-body">
    <div className="tv-ambient-toolbar">
      <nav className="tv-ambient-tabs tv-controls" aria-label="Ambient scenes">
        {([['my', 'My Scenes'], ['discover', 'Discover'], ['import', 'Import']] as const).map(([id, name]) =>
          <button key={id} ref={section === id ? activeTab : undefined} aria-current={section === id ? 'page' : undefined}
            onClick={() => { setConfirm(''); onSection(id); }}>{name}</button>)}
      </nav>
      {section === 'discover' && nativeAmbient && status !== 'unconfigured' &&
        <button disabled={status === 'loading'} onClick={() => ambientCommand('refresh')}>Refresh catalogue</button>}
    </div>
    <TransferStatus state={state} />
    {section === 'my' && <>
      <p className="tv-ambient-subtitle">{state ? `${state.storageBytes ? size(state.storageBytes) : '0 MB'} on this TV` : 'Available offline'}</p>
      <div className="tv-ambient-layout">
        <div className="tv-ambient-list" aria-label="Installed scenes">
          {library.map(item => <button key={item.id} aria-pressed={myScene?.id === item.id} onClick={() => { setMyId(item.id); setConfirm(''); }}>
            {item.title}{item.id === active && <small>Active</small>}
          </button>)}
        </div>
        {myScene && <section className="tv-ambient-detail" aria-label={myScene.title}>
          <Thumbnail key={myScene.id} src={own?.thumbnail ? ambientPoster(own.id, true, own.version) : builtInScene?.poster} />
          <h3>{myScene.title}</h3>
          <p>{myScene.description ?? (myScene.id === 'fireplace' ? 'A warm fire with a blended loop.' : builtInScene?.src ? 'Bundled ambient video.' : 'A quiet still landscape.')}</p>
          <p className="tv-ambient-subtitle">{own
            ? `${format(own)} · ${duration(own.durationMs)} · ${size(own.bytes)} · ${own.hasSeparateAudio ? 'Separate audio available' : own.hasAudio ? 'Video audio' : 'Silent'}`
            : myScene.id === 'fireplace' ? '1920 × 1080 · Video audio · Built in' : builtInScene?.src ? 'Video · Built in' : 'Slideshow · Built in'}</p>
          <p className="tv-ambient-subtitle">{own ? own.available ? 'Installed · Available offline' : 'Missing or damaged media' : 'Available offline'}{myScene.id === active && ' · Active'}</p>
          {own && <Credit scene={own} />}
          <div className="tv-controls">
            <button disabled={own?.available === false} onClick={() => onPreview(myScene.id)}>Preview</button>
            {active !== myScene.id && <button disabled={own?.available === false} onClick={() => { activeTab.current?.focus(); onActivate(myScene.id); }}>Activate</button>}
            {own && confirm !== own.id && <button disabled={busy} onClick={() => setConfirm(own.id)}>Remove</button>}
            {own && confirm === own.id && <>
              <button onClick={() => remove(own)}>Remove scene</button>
              <button onClick={() => setConfirm('')}>Keep scene</button>
            </>}
          </div>
        </section>}
      </div>
    </>}
    {section === 'discover' && <>
      {catalogueMessage && <p role="status">{catalogueMessage}</p>}
      <div className="tv-ambient-layout">
        <div className="tv-ambient-list" aria-label="Discover scenes">
          {discoveries.map(scene => <button key={scene.id} aria-pressed={discovery?.id === scene.id} onClick={() => setDiscoverId(scene.id)}>
            {scene.title}{scene.id === active && <small>Active</small>}
          </button>)}
        </div>
        {sample && <section className="tv-ambient-detail" aria-label={sample.title}>
          <Thumbnail key={sample.id} src={sample.poster} />
          <h3>{sample.title}</h3>
          <p>{sample.description}</p>
          <p className="tv-ambient-subtitle">720p video · {sample.durationSeconds} seconds · Silent · On this TV{sample.id === active && ' · Active'}</p>
          <div className="tv-controls">
            <button onClick={() => onPreview(sample.id)}>Preview</button>
            {sample.id !== active && <button onClick={() => { activeTab.current?.focus(); onActivate(sample.id); }}>Activate</button>}
          </div>
        </section>}
        {discoverScene && <section className="tv-ambient-detail" aria-label={discoverScene.title}>
          <Thumbnail key={`${discoverScene.id}:${discoverScene.version}:${status}`} src={ambientPoster(discoverScene.id, false, discoverScene.version, status)} />
          <h3>{discoverScene.title}</h3>
          <p>{discoverScene.description}</p>
          <p className="tv-ambient-subtitle">{[discoverScene.category, ...discoverScene.seasons, discoverScene.loop === 'seamless' ? 'Prepared loop' : 'Repeat playback'].join(' · ')}</p>
          <Credit scene={discoverScene} />
          <label>Video quality <select value={variantValue} onChange={event => setSelection({ id: discoverScene.id, variant: event.target.value })}>
            <option value="">{best === undefined ? 'Automatic · No supported variant' : 'Automatic · Best for this TV'}</option>
            {discoverScene.variants.map((video, index) => <option key={index} value={index} disabled={!video.supported}>{format(video)} · {size(video.bytes + discoverScene.audioBytes)}{!video.supported && ' · Unsupported'}</option>)}
          </select></label>
          {variant && <p className="tv-ambient-subtitle">{format(variant)} · {duration(variant.durationMs)} · {size(variant.bytes + discoverScene.audioBytes)} · {discoverScene.audioBytes ? 'Separate audio available' : variant.hasAudio ? 'Video audio' : 'Silent'}</p>}
          {matching && <p className="tv-ambient-subtitle">{matching.available ? 'Installed' : 'Missing or damaged media'}{matching.version < discoverScene.version && ' · Update available'}</p>}
          <div className="tv-controls">
            {state?.previewId === discoverScene.id
              ? <button onClick={() => onPreview(discoverScene.id, true)}>Play preview</button>
              : <button disabled={!online || busy} onClick={() => ambientCommand('download-preview', { id: discoverScene.id })}>Get preview · {size(discoverScene.previewBytes)}</button>}
            {(!matching?.available || matching.version < discoverScene.version) &&
              <button disabled={!online || busy || !variant || Boolean(matching && matching.version > discoverScene.version)}
                onClick={() => ambientCommand('download', { id: discoverScene.id, ...(variantValue !== '' ? { variant: variantValue } : {}) })}>
                {matching?.available ? 'Download update' : 'Download scene'}
              </button>}
            {matching?.available && active !== matching.id && <button onClick={() => { activeTab.current?.focus(); onActivate(matching.id); }}>Activate installed scene</button>}
          </div>
        </section>}
      </div>
    </>}
    {section === 'import' && <section className="tv-ambient-import">
      <h3>Add a personal video</h3>
      <p>{nativeAmbient ? 'Choose an MP4 with H.264 or HEVC. VMN keeps a private copy on this TV.' : 'Personal video import is available in the Android TV app.'}</p>
      {nativeAmbient && <div className="tv-controls">
        <button disabled={busy} onClick={() => ambientCommand('import-url')}>Enter HTTPS address</button>
        <button disabled={busy} onClick={() => ambientCommand('import-file')}>Choose a video file</button>
      </div>}
      {nativeAmbient && <p className="tv-ambient-subtitle">Local and USB files appear when your TV has a compatible file picker.</p>}
    </section>}
  </div>;
}

type GalleryScene = { id: string; title: string; poster: string | undefined; kind: 'Video' | 'Slideshow'; unavailable?: boolean };

export function TvAmbientPage({ title, poster, scenes, active, onPlay, onChoose, onSelect }: {
  title: string; poster: string | undefined; scenes: readonly GalleryScene[]; active: string;
  onPlay: () => void; onChoose: () => void; onSelect: (id: string) => void;
}) {
  return <section className="tv-feature tv-ambient-page" aria-labelledby="tv-ambient-title">
    <header className="tv-feature-heading"><h1 id="tv-ambient-title">Ambient</h1></header>
    <section className="tv-ambient-current" aria-label="Active scene">
      <Thumbnail key={title} src={poster} />
      <div>
        <h2>{title}</h2>
        <div className="tv-controls">
          <button onClick={onPlay}>Play ambient scene</button>
          <button onClick={onChoose}>Choose a scene</button>
        </div>
      </div>
    </section>
    <div className="tv-ambient-gallery" role="group" aria-label="Available scenes">
      {scenes.map(scene => <button key={scene.id} aria-pressed={scene.id === active}
        disabled={scene.unavailable} onClick={() => onSelect(scene.id)}>
        {scene.poster ? <img src={scene.poster} alt="" loading="lazy" /> : <span className="tv-ambient-gallery-empty" aria-hidden="true" />}
        <span>{scene.title}</span><small>{scene.kind}</small>
      </button>)}
    </div>
  </section>;
}
