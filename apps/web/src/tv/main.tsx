import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { WeatherLocation } from '@vergissmeinnicht/domain';
import { api, ApiError, type CurrentUser, type WorkspaceSummary, type MyForecast } from '../api.ts';
import { moonAt } from '../moon.ts';
import { lunarLightPath } from '../CelestialArt.tsx';
import { temperature, ATTRIBUTION, WEATHER_SHOW_MAX_MS } from '../weather-view.ts';
import { t, formatTvTime, formatTvDate } from '../i18n/index.ts';
import { remoteNavigation } from './navigation.ts';
import { TvSignIn } from './TvSignIn.tsx';
import './tv.css';

type Task = { id: string; title: string; when: string };
type Snapshot = { tasks: Task[]; location: WeatherLocation | null; celestial: boolean; weather: MyForecast | null; updated: Date; issue: string | null };
const demo = new URLSearchParams(location.search).get('demo') === '1';
const demoLocation: WeatherLocation = { name: 'Northern coast', latitude: 58.2, longitude: -5.3, elevation: null, timeZone: 'Europe/London' };
const demoSnapshot: Snapshot = { tasks: [{ id: 'walk', title: 'Take the coastal path', when: 'An idea for this afternoon' }, { id: 'plants', title: 'Water the kitchen herbs', when: 'Today · Shared' }, { id: 'bag', title: 'Pack the bag for tomorrow', when: 'This evening' }], location: demoLocation, celestial: true, weather: null, updated: new Date(), issue: null };

function useRemote() {
  useEffect(() => { window.addEventListener('keydown', remoteNavigation); return () => window.removeEventListener('keydown', remoteNavigation); }, []);
}

function Fireplace({ onExit }: { onExit: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
    const leave = (event: KeyboardEvent) => { event.preventDefault(); onExit(); };
    window.addEventListener('keydown', leave);
    return () => { window.removeEventListener('keydown', leave); document.querySelector<HTMLElement>('[data-fireplace]')?.focus(); };
  }, [onExit]);
  return <div className="tv-fireplace" role="dialog" aria-modal="true" aria-label="Fireplace">
    <div className="tv-hearth" aria-hidden="true"><div className="tv-embers" />{Array.from({ length: 7 }, (_, i) => <i key={i} className={`tv-flame tv-flame-${i}`} />)}<div className="tv-log tv-log-one" /><div className="tv-log tv-log-two" /></div>
    <div className="tv-fireplace-copy"><span>Stay a little.</span><button ref={button} onClick={onExit}>Return to the day</button><small>Silent illustrated fireplace · any remote key returns</small></div>
  </div>;
}

function Dashboard({ workspace, data, status, onRefresh, onWeather, onSwitch, onSignOut }: { workspace: string; data: Snapshot | null; status: string; onRefresh: () => void; onWeather: () => void; onSwitch?: () => void; onSignOut?: () => void }) {
  const [now, setNow] = useState(() => new Date());
  const [scene, setScene] = useState(0);
  const [fire, setFire] = useState(false);
  const [idle, setIdle] = useState(false);
  const lastInput = useRef(0);
  useEffect(() => {
    lastInput.current = Date.now();
    const touch = () => { lastInput.current = Date.now(); };
    const timer = window.setInterval(() => { const next = new Date(); setNow(previous => Math.floor(previous.getTime() / 60_000) === Math.floor(next.getTime() / 60_000) ? previous : next); if (idle && Date.now() - lastInput.current > 300_000) setFire(true); }, 1000);
    for (const event of ['keydown', 'pointerdown', 'pointermove']) window.addEventListener(event, touch);
    return () => { clearInterval(timer); for (const event of ['keydown', 'pointerdown', 'pointermove']) window.removeEventListener(event, touch); };
  }, [idle]);
  const zone = data?.location?.timeZone ?? (data?.weather?.forecast ? data.weather.location.timeZone : undefined);
  const time = (date: Date | null) => date === null ? 'No event today' : formatTvTime(date, zone);
  const moon = data?.celestial ? moonAt(now, data.location) : null;
  const weather = data?.weather?.forecast && now.getTime() - Date.parse(data.weather.fetchedAt) < WEATHER_SHOW_MAX_MS ? data.weather : null;
  const current = weather?.forecast.current;
  return <main className={`tv-dashboard tv-scene-${scene}`}>
    <header className="tv-header"><a className="tv-brand" href="/tv.html"><img src="/icon.svg" width="28" height="28" alt="" />VergissMeinNicht<span>Open horizon</span></a><span className="tv-workspace">{demo ? 'SCENIC DEMO · FICTIONAL DATA' : workspace}</span><button onClick={onSwitch ?? onRefresh}>{onSwitch ? 'Change Workspace' : 'Refresh'}</button></header>
    <section className="tv-moment" aria-label="Clock"><p className="tv-eyebrow">A MOMENT IN YOUR DAY</p><h1>{formatTvTime(now, zone)}</h1><p>{formatTvDate(now, zone)}</p><p className="tv-invitation">There is a whole world outside.</p></section>
    <div className="tv-panels">
      <section className="tv-panel"><p className="tv-eyebrow">01 / OUTSIDE</p><h2>{weather ? weather.location.name : demo ? 'Northern coast' : 'Weather'}</h2>{weather ? <><div className="tv-reading">{temperature(current?.temperature, weather.unit) ?? '—'}°<small>{weather.unit}</small></div><p>{current?.condition ? t(`weather.condition.${current.condition}`) : 'Current conditions unavailable'}</p><small>{ATTRIBUTION[weather.forecast.provider].text} · {weather.stale ? 'Saved forecast' : 'Fetched'} {time(new Date(weather.fetchedAt))}</small></> : demo ? <><div className="tv-reading">12°<small>C</small></div><p>A little cloud, a little possibility.</p><small>Illustrative weather</small></> : <><p>Your existing VMN weather settings apply.</p><button onClick={onWeather}>Load weather</button>{data?.weather?.forecast === null && <small>Forecast unavailable: {data.weather.reason.replaceAll('_', ' ')}</small>}</>}</section>
      {moon !== null && <section className="tv-panel"><p className="tv-eyebrow">02 / ABOVE</p><svg className="tv-moon" viewBox="-85 -85 170 170" aria-hidden="true"><circle r="80" fill="#35454c" stroke="#b6c8c9" strokeWidth="2" /><path d={lunarLightPath(moon.fraction)} transform={moon.waxing ? undefined : 'scale(-1 1)'} fill="#ffe8b7" /></svg><h2>{t(`moon.phase.${moon.phase}`)}</h2><p>{Math.round(moon.fraction * 100)}% illuminated</p><dl><div><dt>Moonrise</dt><dd>{data?.location ? time(moon.rise) : 'Set Workspace location'}</dd></div><div><dt>Moonset</dt><dd>{data?.location ? time(moon.set) : 'Set Workspace location'}</dd></div><div><dt>Sunset</dt><dd>{data?.location ? time(moon.sunset) : 'Set Workspace location'}</dd></div></dl><small>Calculated estimates · {zone ?? 'TV local time'}</small></section>}
      <section className="tv-panel tv-agenda"><p className="tv-eyebrow">03 / A LITTLE DIRECTION</p><h2>What to do next</h2>{data === null ? <p>{status}</p> : data.tasks.length === 0 ? <p>Nothing due. Make room for a little wandering.</p> : <ol>{data.tasks.map(task => <li key={task.id}><span>{task.title}</span><small>{task.when}</small></li>)}</ol>}<p className="tv-status" role="status">{status || data?.issue || (data ? `Updated ${time(data.updated)} · Read only` : '')}</p></section>
    </div>
    <footer className="tv-dock"><div><button data-fireplace onClick={() => setFire(true)}>♨ Fireplace</button><button onClick={() => setScene(value => (value + 1) % 3)}>◈ Change scenery</button><button aria-pressed={idle} onClick={() => { lastInput.current = Date.now(); setIdle(value => !value); }}>Idle fireplace: {idle ? '5 min' : 'off'}</button><button onClick={onRefresh}>↻ Refresh</button>{onSignOut && <button onClick={onSignOut}>Sign out</button>}</div><small>Remote arrows · Select · Menu for TV apps</small></footer>
    <span className="tv-scene-caption">{['SCOTLAND / THE NORTHERN COAST', 'ITALY / TRIORA', 'GERMANY / AN OPEN HORIZON'][scene]}<small>VMN illustrated landscapes</small></span>
    {fire && <Fireplace onExit={() => { lastInput.current = Date.now(); setFire(false); }} />}
  </main>;
}

function Connected({ workspace, onLeave, onExpired, onSignedOut }: { workspace: WorkspaceSummary; onLeave: () => void; onExpired: () => void; onSignedOut: () => void }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState('Loading your day…');
  const [revision, setRevision] = useState(0);
  const [weatherWanted, setWeatherWanted] = useState(false);
  useEffect(() => {
    let active = true; let running = false;
    async function refresh() {
      if (running || document.hidden) return;
      running = true;
      try {
        const info = await api.workspace(workspace.id);
        const [home, moon, weather] = await Promise.all([
          api.home(workspace.id),
          info.tools.includes('MOON') ? api.moon(workspace.id) : Promise.resolve(null),
          weatherWanted ? api.myForecast(2, workspace.id) : Promise.resolve(null),
        ]);
        if (!active) return;
        const seen = new Set<string>();
        const tasks = [...home.overdue, ...home.today, ...home.upcoming].filter(item => { if (seen.has(item.id)) return false; seen.add(item.id); return true; }).slice(0, 3).map(item => ({ id: item.id, title: item.schedule.title || item.schedule.procedure?.title || 'Scheduled procedure', when: `${item.dueDate}${item.time ? ` · ${item.time}` : ''} · ${item.schedule.timeZone}${item.responsible ? ` · ${item.responsible.name}` : ' · Shared'}` }));
        setData({ tasks, location: moon?.location ?? null, celestial: moon !== null, weather, updated: new Date(), issue: null });
        setStatus('');
      } catch (error) {
        if (!active) return;
        setData(null);
        if (error instanceof ApiError && error.status === 401) onExpired();
        else setStatus('Unable to refresh. Check your connection and Workspace access, then try again.');
      } finally { running = false; }
    }
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 60_000);
    const visible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [workspace.id, revision, weatherWanted, onExpired]);
  async function signOut() {
    setData(null);
    try { await api.signOut(); onSignedOut(); } catch { setStatus('Sign-out could not reach VMN. Retry when connected.'); }
  }
  return <Dashboard workspace={workspace.name} data={data} status={status} onRefresh={() => setRevision(value => value + 1)} onWeather={() => setWeatherWanted(true)} onSwitch={onLeave} onSignOut={() => { void signOut(); }} />;
}

// Storage is isolated by origin. Keep the TV choice separate from the web app's
// default Workspace and use it only after the current account's memberships load.
function workspacePreference(userId: string) {
  return `vmn.tv.lastWorkspace.${userId}`;
}

function rememberedWorkspace(userId: string, workspaces: readonly WorkspaceSummary[]) {
  try {
    const id = localStorage.getItem(workspacePreference(userId));
    return workspaces.find(workspace => workspace.id === id) ?? null;
  } catch { return null; }
}

function rememberWorkspace(userId: string, workspaceId: string | null) {
  try {
    if (workspaceId === null) localStorage.removeItem(workspacePreference(userId));
    else localStorage.setItem(workspacePreference(userId), workspaceId);
  } catch { /* The picker remains usable when storage is disabled. */ }
}

function TvApp() {
  useRemote();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(!demo);
  const [workspaces, setWorkspaces] = useState<readonly WorkspaceSummary[] | null>(null);
  const [selected, setSelected] = useState<WorkspaceSummary | null>(null);
  const [issue, setIssue] = useState('');
  useEffect(() => {
    if (demo) return;
    let active = true;
    void api.currentUser().then(result => { if (active) setUser(result); })
      .catch(() => { if (active) setIssue('Cannot reach VMN. Check the router connection and try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (user === null) return;
    let active = true;
    void api.workspaces().then(result => {
      if (!active) return;
      setWorkspaces(result);
      setSelected(rememberedWorkspace(user.id, result));
    }).catch(() => { if (active) setIssue('Cannot load Workspaces. Try again when connected.'); });
    return () => { active = false; };
  }, [user]);
  if (demo) return <Dashboard workspace="" data={demoSnapshot} status="Scenic demo · no server requests" onWeather={() => undefined} onRefresh={() => location.reload()} />;
  function returnToSignIn() {
    setUser(null);
    setSelected(null);
    setWorkspaces(null);
    setIssue('');
  }
  if (selected !== null && user !== null) return <Connected key={`${user.id}:${selected.id}`} workspace={selected} onLeave={() => setSelected(null)} onExpired={returnToSignIn} onSignedOut={() => { rememberWorkspace(user.id, null); returnToSignIn(); }} />;
  return <main className="tv-setup"><div className="tv-setup-card"><p className="tv-eyebrow">VERGISSMEINNICHT / OPEN HORIZON</p><h1>A window into your day.</h1>{issue ? <><p role="alert">{issue}</p><button onClick={() => location.reload()}>Try again</button></> : loading ? <p>Connecting…</p> : user === null ? <TvSignIn onSignedIn={setUser} /> : workspaces === null ? <p>Loading Workspaces…</p> : <><h2>Choose a Workspace</h2><p>This TV is a shared screen. Choose content everyone in the room may see.</p>{workspaces.map(workspace => <button key={workspace.id} onClick={() => { rememberWorkspace(user.id, workspace.id); setSelected(workspace); }}>{workspace.name}</button>)}{workspaces.length === 0 && <p>No Workspaces available.</p>}</>}</div></main>;
}

const root = document.getElementById('root');
if (root === null) throw new Error('Missing TV root');
createRoot(root).render(<TvApp />);
