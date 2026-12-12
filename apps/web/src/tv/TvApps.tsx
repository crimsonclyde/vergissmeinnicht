import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { nativeDashboard, tvAction, tvResource } from './tv-local.ts';

type AppTile = { id: string; label: string; hasArt: boolean };
type AppsState = { pins: AppTile[]; music: AppTile };

function PinnedApp({ app }: { app: AppTile }) {
  const holding = useRef(false);
  const launch = () => tvAction('apps', 'open', { id: app.id });
  const manage = () => tvAction('apps', 'manage', { id: app.id });

  function selectDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!event.repeat) {
      holding.current = false;
    } else if (!holding.current) {
      holding.current = true;
      manage();
    }
  }

  function selectUp(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!holding.current) launch();
  }

  return <button className="tv-app-tile" onClick={launch} onKeyDown={selectDown} onKeyUp={selectUp}
    onContextMenu={event => { event.preventDefault(); manage(); }}>
    <TileArt app={app} fallback={app.label.slice(0, 1)} />
    <span>{app.label}</span>
  </button>;
}

function TileArt({ app, fallback }: { app: AppTile; fallback: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="tv-app-art" aria-hidden="true">
    {app.hasArt && !failed ? <img src={tvResource('apps', 'art', { id: app.id })} alt="" onError={() => setFailed(true)} /> : fallback}
  </span>;
}

export function TvApps() {
  const [apps, setApps] = useState<AppsState | null>(null);
  useEffect(() => {
    if (!nativeDashboard) return;
    let pending: AbortController | undefined;
    function load() {
      pending?.abort();
      const request = new AbortController();
      pending = request;
      void fetch(tvResource('apps', 'state'), { credentials: 'omit', cache: 'no-store', signal: request.signal })
        .then(async response => {
          if (!response.ok) return;
          const state = await response.json() as AppsState;
          if (!request.signal.aborted) setApps(state);
        }).catch(() => undefined);
    }
    load();
    window.addEventListener('vmn-apps-changed', load);
    return () => { pending?.abort(); window.removeEventListener('vmn-apps-changed', load); };
  }, []);

  return <section className="tv-feature tv-apps" aria-labelledby="tv-apps-title">
    <header className="tv-feature-heading"><h1 id="tv-apps-title">Apps</h1></header>
    {nativeDashboard ? <div className="tv-app-grid">
      {apps?.pins.map(app => <PinnedApp key={app.id} app={app} />)}
      {apps && <button className="tv-app-tile" onClick={() => tvAction('apps', 'music')}>
        <TileArt app={apps.music} fallback="♫" /><span>{apps.music.label}</span>
      </button>}
      <button className="tv-app-tile" onClick={() => tvAction('apps', 'pick')}>
        <span className="tv-app-art tv-add-app-art" aria-hidden="true"></span><span>Add apps</span>
      </button>
    </div> : <div className="tv-feature-content"><p>Installed apps and pins appear here on the TV.</p></div>}
  </section>;
}
