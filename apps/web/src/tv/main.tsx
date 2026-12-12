import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { WeatherLocation } from '@vergissmeinnicht/domain';
import { api, ApiError, type CurrentUser, type WorkspaceSummary, type MyForecast } from '../api.ts';
import { CelestialCard } from '../TodayMoon.tsx';
import { ClockToolsProvider } from '../applets/ClockToolsProvider.tsx';
import { remindersView } from '../reminders-view.ts';
import { temperature, ATTRIBUTION, WEATHER_SHOW_MAX_MS } from '../weather-view.ts';
import { InstrumentPicture } from '../applets/InstrumentPicture.tsx';
import agendaArt from '../guide/art/procedures.webp';
import { browserTimeZone } from '../schedule-dates.ts';
import { t, formatTvTime, formatTvDate } from '../i18n/index.ts';
import { UiIcon, type UiIconName } from '../ui-icons.tsx';
import { remoteNavigation } from './navigation.ts';
import { TvApps } from './TvApps.tsx';
import { nativeDashboard, tvAction } from './tv-local.ts';
import { TvHomeTool, homeToolNames, occurrenceTime, type HomeTool } from './TvHomeTool.tsx';
import { TvSignIn } from './TvSignIn.tsx';
import { DailyPlanet, TvCalendar, cyclePage, pageNames, type TvPage } from './TvPages.tsx';
import { TvScreensaver, scenicSaver, useSaverClips, type SaverClip } from './TvScreensaver.tsx';
import { TvAmbientPage, TvAmbientPicker, type AmbientSection } from './TvAmbientPicker.tsx';
import { ambientCommand, ambientPoster, defaultAmbientSettings, nativeAmbient, readAmbientSettings, useAmbientLibrary, type AmbientSettings } from './ambient.ts';
import { fetchLocalWeather, readLocalWeather, readOfflineLocation, saveOfflineLocation, setTvPreference, tvPreference, type LocalWeather } from './offline-weather.ts';
import './tv.css';
import '../celestial.css';

type Task = { id: string; title: string; when: string };
type Snapshot = { tasks: Task[]; reminders: ReturnType<typeof remindersView> | null; location: WeatherLocation | null; celestial: boolean; weather: MyForecast | null; updated: Date; tools: readonly string[] };
type Session = { kind: 'connecting' } | { kind: 'offline' } | { kind: 'signin' } | { kind: 'choose'; user: CurrentUser; workspaces: readonly WorkspaceSummary[] } | { kind: 'online'; user: CurrentUser; workspaces: readonly WorkspaceSummary[]; workspace: WorkspaceSummary; data: Snapshot };
type Appearance = { theme: 'horizon' | 'space-guide' | 'tokyo-nights'; scene: number };
type AmbientPlayback = { clip: SaverClip; manual: boolean; native: boolean };
const params = new URLSearchParams(location.search);
const demo = params.get('demo') === '1';
const pageIcons: Record<TvPage, UiIconName> = {
  home: 'today', planet: 'gazette', calendar: 'calendar', apps: 'grid', ambient: 'atmosphere',
};
const defaultLook: Appearance = { theme: 'horizon', scene: 0 };
const appearanceKey = 'vmn.tv.last-appearance';
const saverKey = 'vmn.tv.screensaver';
const demoPlace: WeatherLocation = { name: 'Northern coast', latitude: 58.2, longitude: -5.3, elevation: null, timeZone: 'Europe/London' };
const demoSnapshot: Snapshot = { tasks: [{ id: 'walk', title: 'Take the coastal path', when: 'This afternoon' }, { id: 'plants', title: 'Water the kitchen herbs', when: 'Today' }, { id: 'bag', title: 'Pack the bag for tomorrow', when: 'This evening' }], reminders: null, location: demoPlace, celestial: true, weather: null, updated: new Date(), tools: [] };

function readAppearance(key: string, fallback = defaultLook): Appearance {
  const value = tvPreference<Appearance>(key, fallback);
  return { theme: value.theme === 'space-guide' || value.theme === 'tokyo-nights' ? value.theme : 'horizon', scene: Number.isInteger(value.scene) && value.scene >= 0 && value.scene <= 2 ? value.scene : 0 };
}

function lastWorkspace(userId: string, workspaces: readonly WorkspaceSummary[]) {
  try { return workspaces.find(workspace => workspace.id === localStorage.getItem(`vmn.tv.lastWorkspace.${userId}`)); }
  catch { return undefined; }
}

function rememberWorkspace(userId: string, workspaceId: string | null) {
  try {
    if (workspaceId === null) localStorage.removeItem(`vmn.tv.lastWorkspace.${userId}`);
    else localStorage.setItem(`vmn.tv.lastWorkspace.${userId}`, workspaceId);
  } catch { /* The picker remains usable when storage is disabled. */ }
}

async function getSnapshot(workspaceId: string, signal: AbortSignal): Promise<Snapshot> {
  const info = await api.workspace(workspaceId, signal);
  const [home, moon, weather] = await Promise.all([
    api.home(workspaceId, 'ALL', undefined, signal),
    info.tools.includes('MOON') ? api.moon(workspaceId, signal) : Promise.resolve(null),
    api.myForecast(8, workspaceId, signal).catch(error => {
      if (signal.aborted || error instanceof ApiError && error.status === 401) throw error;
      return null;
    }),
  ]);
  const seen = new Set<string>();
  const tasks: Task[] = [];
  for (const item of [...home.overdue, ...home.today, ...home.upcoming]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    tasks.push({ id: item.id, title: item.schedule.title || item.schedule.procedure?.title || 'Scheduled procedure', when: occurrenceTime(item) });
    if (tasks.length === 3) break;
  }
  return { tasks, reminders: info.tools.includes('REMINDERS') ? remindersView(home) : null, location: moon?.location ?? null, celestial: moon !== null, weather, updated: new Date(), tools: info.tools };
}

function HomeCardAction({ tool, onOpen }: { tool: HomeTool; onOpen: (tool: HomeTool) => void }) {
  return <button type="button" className="tv-home-card-action" aria-label={homeToolNames[tool]} aria-haspopup="dialog"
    onClick={event => { event.currentTarget.focus({ preventScroll: true }); onOpen(tool); }} />;
}

function currentForecast(data: Snapshot | null, now: Date): MyForecast | null {
  const weather = data?.weather;
  return weather && (!weather.forecast || now.getTime() - Date.parse(weather.fetchedAt) < WEATHER_SHOW_MAX_MS) ? weather : null;
}

function WeatherPanel({ data, place, local, now, offline, illustrated, onOpen }: {
  data: Snapshot | null; place: WeatherLocation | null; local: LocalWeather | null; now: Date; offline: boolean; illustrated: boolean; onOpen: (tool: HomeTool) => void;
}) {
  const forecast = currentForecast(data, now);
  const weather = forecast?.forecast ? forecast : null;
  const current = weather?.forecast.current;
  const condition = weather ? current?.condition : local?.condition ?? (demo ? 'PARTLY_CLOUDY' : undefined);
  const unit = weather?.unit ?? 'C';
  const degrees = temperature(weather ? current?.temperature : local?.temperature ?? (demo ? 12 : undefined), unit);
  return <section className="tv-panel tv-weather tv-interactive-card" aria-label="Weather">
    <div className="tv-weather-content">
      <h2>{weather?.location.name ?? place?.name ?? 'Weather'}</h2>
      {degrees !== null ? <>
        <div className="tv-reading">{degrees}<small>{unit}</small></div>
        <p>{condition ? t(`weather.condition.${condition}`) : 'Current conditions'}</p>
        <small>{weather ? `${ATTRIBUTION[weather.forecast.provider].text} · ${weather.stale ? 'Saved' : 'Fetched'} ${formatTvTime(new Date(weather.fetchedAt), weather.location.timeZone)}` : demo ? 'Illustrative weather' : local && `Open-Meteo · ${now.getTime() - local.fetchedAt > 30 * 60_000 ? 'Last available' : 'Fetched'} ${formatTvTime(new Date(local.fetchedAt), place?.timeZone)}`}</small>
      </> : <p>{offline ? place ? 'Forecast unavailable' : 'Weather will use your Workspace location when available.' : data?.weather?.forecast === null ? `Forecast unavailable: ${data.weather.reason.replaceAll('_', ' ')}` : 'Current conditions unavailable'}</p>}
    </div>
    {illustrated && <InstrumentPicture kind="weather" condition={condition} />}
    <HomeCardAction tool="weather" onOpen={onOpen} />
  </section>;
}

function Home({ data, place, local, now, zone, kind, illustrated, onOpen }: {
  data: Snapshot | null; place: WeatherLocation | null; local: LocalWeather | null; now: Date; zone: string; kind: Session['kind']; illustrated: boolean; onOpen: (tool: HomeTool) => void;
}) {
  const offline = kind === 'offline';
  const moonVisible = data?.celestial ?? true;
  const time = (date: Date | null) => date ? formatTvTime(date, zone) : '—';
  const clock = <><h1>{time(now)}</h1><p>{formatTvDate(now, zone)}</p></>;
  return <>
    {!illustrated && <section className="tv-moment tv-interactive-card" aria-label="Clock">{clock}<HomeCardAction tool="clock" onOpen={onOpen} /></section>}
    <div className={`tv-panels${illustrated ? ' tv-galactic-panels' : ''}`}>
      {illustrated && <section className="tv-panel tv-galactic-clock tv-interactive-card" aria-label="Clock">
        <div>{clock}</div>
        <InstrumentPicture kind="clock" now={now} timeZone={zone} />
        <HomeCardAction tool="clock" onOpen={onOpen} />
      </section>}
      <WeatherPanel data={data} place={place} local={local} now={now} offline={offline} illustrated={illustrated} onOpen={onOpen} />
      {moonVisible && <section className="tv-panel tv-home-moon tv-interactive-card" aria-label="Moon">
        <CelestialCard now={now} location={place} compact />
        <HomeCardAction tool="moon" onOpen={onOpen} />
      </section>}
      <section className="tv-panel tv-agenda tv-interactive-card">
        <div>
          <h2>What to do next</h2>
          {data ? <>
            {data.tasks.length ? <ol>{data.tasks.map(task => <li key={task.id}><span>{task.title}</span><small>{task.when}</small></li>)}</ol> : <p>Nothing due.</p>}
            {!demo && <p className="tv-status">Updated {time(data.updated)} · Read only</p>}
          </> : offline ? <><p role="status">Offline mode</p><p className="tv-muted">Currently not connected to VMN.</p></> : <p role="status">{kind === 'connecting' ? 'Connecting to VMN…' : 'Connect a Workspace to see your agenda.'}</p>}
        </div>
        {illustrated && <img className="tv-galactic-agenda-art" src={agendaArt} alt="" />}
        <HomeCardAction tool="reminders" onOpen={onOpen} />
      </section>
    </div>
  </>;
}

function TvApp() {
  const [appReady, setAppReady] = useState(demo);
  const [session, setSession] = useState<Session>({ kind: 'connecting' });
  const [attempt, setAttempt] = useState<{ workspaceId?: string | undefined } | null>(demo ? null : {});
  const [page, setPage] = useState<TvPage>('home');
  const [homeTool, setHomeTool] = useState<HomeTool | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [localWeather, setLocalWeather] = useState<{ latitude: number; longitude: number; reading: LocalWeather | null } | null>(null);
  const [settings, setSettings] = useState(false);
  const [authOpen, setAuthOpen] = useState(true);
  const [signOutError, setSignOutError] = useState(false);
  const [ambient, setAmbient] = useState<AmbientPlayback | null>(null);
  const [picker, setPicker] = useState<AmbientSection | null>(null);
  const [ambientRevision, setAmbientRevision] = useState(0);
  const previewSettings = useRef(false);
  const pickerDirect = useRef(false);
  const resumeFocus = useRef<HTMLElement | null>(null);
  const [look, setLook] = useState(() => readAppearance(demo ? 'vmn.tv.demo-appearance' : appearanceKey));
  const [saver, setSaver] = useState(() => readAmbientSettings(tvPreference(saverKey, defaultAmbientSettings)));
  const lastInput = useRef(0);
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const header = useRef<HTMLElement>(null);
  const clips = useSaverClips();
  const ambientLibrary = useAmbientLibrary(picker !== null && !ambient, picker === 'discover', ambientRevision);
  const ambientActive = ambient !== null;
  const online = session.kind === 'online' ? session : null;
  const workspaceId = online?.workspace.id;
  const offline = session.kind === 'offline';
  const data = demo ? demoSnapshot : online?.data ?? null;
  const place = data?.location ?? (offline ? readOfflineLocation() : null);
  const lat = place?.latitude;
  const lon = place?.longitude;
  const zone = place?.timeZone ?? (data?.weather?.forecast ? data.weather.location.timeZone : browserTimeZone());
  const planetAllowed = online?.data.tools.includes('GAZETTE') ?? false;
  const calendarAllowed = online?.data.tools.includes('CALENDAR') ?? false;
  const pages = useMemo<TvPage[]>(() => ['home', ...(planetAllowed ? ['planet' as const] : []), ...(calendarAllowed ? ['calendar' as const] : []), 'apps', 'ambient'], [planetAllowed, calendarAllowed]);
  const visiblePage = pages.includes(page) ? page : 'home';

  const recover = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      saveOfflineLocation(null);
      setSession({ kind: 'signin' });
      setAuthOpen(true);
    } else if (error instanceof ApiError && error.code === 'workspace_not_found') {
      saveOfflineLocation(null);
      setSession({ kind: 'connecting' });
      setAttempt({});
    } else if (!(error instanceof ApiError) || error.status >= 500) setSession({ kind: 'offline' });
  }, []);

  useEffect(() => {
    if (attempt === null || ambientActive) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const timer = window.setTimeout(() => controller.abort('timeout'), 8000);
    async function connect() {
      try {
        const user = await api.currentUser(signal);
        if (signal.aborted) return;
        if (user === null) {
          saveOfflineLocation(null);
          setSession({ kind: 'signin' });
          setAuthOpen(true);
          return;
        }
        if (tvPreference('vmn.tv.last-owner', '') !== user.id) saveOfflineLocation(null);
        setTvPreference('vmn.tv.last-owner', user.id);
        const workspaces = await api.workspaces(signal);
        if (signal.aborted) return;
        const workspace = attempt?.workspaceId ? workspaces.find(item => item.id === attempt.workspaceId) : lastWorkspace(user.id, workspaces);
        if (!workspace) {
          saveOfflineLocation(null);
          setSession({ kind: 'choose', user, workspaces });
          setAuthOpen(true);
          return;
        }
        try {
          const snapshot = await getSnapshot(workspace.id, signal);
          if (signal.aborted) return;
          rememberWorkspace(user.id, workspace.id);
          saveOfflineLocation(snapshot.location);
          const nextLook = readAppearance(`vmn.tv.appearance.${user.id}.${workspace.id}`, readAppearance(`vmn.tv.preferences.${user.id}`));
          setLook(nextLook);
          setTvPreference(appearanceKey, nextLook);
          setSession({ kind: 'online', user, workspaces, workspace, data: snapshot });
        } catch (error) {
          if (signal.aborted && signal.reason !== 'timeout') return;
          if (!(error instanceof ApiError) || ![403, 404].includes(error.status)) throw error;
          saveOfflineLocation(null);
          rememberWorkspace(user.id, null);
          setSession({ kind: 'choose', user, workspaces });
          setAuthOpen(true);
        }
      } catch (error) {
        if (!signal.aborted || signal.reason === 'timeout') {
          if (error instanceof ApiError && error.status === 401) recover(error);
          else setSession({ kind: 'offline' });
        }
      } finally {
        clearTimeout(timer);
        if (!signal.aborted || signal.reason === 'timeout') setAppReady(true);
      }
    }
    void connect();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [attempt, recover, ambientActive]);

  useEffect(() => {
    if (appReady) document.getElementById('tv-boot')?.remove();
  }, [appReady]);

  useEffect(() => {
    if (demo || ambientActive || (session.kind !== 'offline' && session.kind !== 'online')) return;
    const retry = () => { if (!document.hidden) setAttempt({ workspaceId }); };
    const timer = window.setInterval(retry, offline ? 30_000 : 60_000);
    document.addEventListener('visibilitychange', retry);
    window.addEventListener('online', retry);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', retry); window.removeEventListener('online', retry); };
  }, [session.kind, offline, workspaceId, ambientActive]);

  useEffect(() => {
    if (ambientActive || !offline || lat === undefined || lon === undefined) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const location = { latitude: lat, longitude: lon };
    let pending = false;
    async function refresh() {
      if (document.hidden || pending) return;
      pending = true;
      const request = new AbortController();
      const stop = () => request.abort();
      signal.addEventListener('abort', stop, { once: true });
      const timeout = window.setTimeout(stop, 7000);
      try {
        const result = await fetchLocalWeather(location, request.signal);
        if (!signal.aborted) setLocalWeather({ ...location, reading: result });
      } catch { if (!signal.aborted) setLocalWeather({ ...location, reading: readLocalWeather(location) }); }
      finally { clearTimeout(timeout); signal.removeEventListener('abort', stop); pending = false; }
    }
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 20 * 60_000);
    window.addEventListener('online', refresh);
    return () => { clearInterval(timer); window.removeEventListener('online', refresh); controller.abort(); };
  }, [offline, lat, lon, ambientActive]);

  const endSaver = useCallback(() => {
    lastInput.current = Date.now();
    setAmbient(null);
    setAmbientRevision(previous => previous + 1);
    requestAnimationFrame(() => { resumeFocus.current?.focus(); resumeFocus.current = null; });
  }, []);

  useEffect(() => {
    window.addEventListener('vmn-ambient-exit', endSaver);
    return () => window.removeEventListener('vmn-ambient-exit', endSaver);
  }, [endSaver]);

  const startSaver = useCallback((id: string, manual: boolean, fromSettings = false, remotePreview = false) => {
    const installed = ambientLibrary?.installed.find(scene => scene.id === id);
    const discovered = remotePreview ? ambientLibrary?.catalogue?.find(scene => scene.id === id) : undefined;
    const local = clips.find(scene => scene.id === id);
    const original = clips[0] ?? scenicSaver;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const managedId = id.startsWith('catalogue-') || id.startsWith('personal-');
    const useNative = nativeAmbient && !reduced && (managedId || discovered !== undefined);
    const clip = discovered || installed ? {
      id, title: discovered?.title ?? installed?.title ?? '',
      // Discover previews may use a network thumbnail in the picker. Ambient Mode uses only local media.
      poster: installed?.thumbnail ? ambientPoster(id, true, installed.version) : original.poster ?? scenicSaver.poster ?? '',
    } : local ?? (managedId ? { id: original.id, title: original.title, poster: original.poster ?? '' } : original);
    resumeFocus.current = document.activeElement as HTMLElement | null;
    previewSettings.current = fromSettings;
    if (fromSettings && !useNative) settingsDialog.current?.close();
    setAmbient({ clip, manual, native: useNative });
    if (useNative) ambientCommand(remotePreview ? 'play-preview' : 'play', {
      id, sound: manual && saver.sound ? saver.audio : 'muted', volume: String(saver.volume),
    });
  }, [ambientLibrary, clips, saver.sound, saver.audio, saver.volume]);
  const choosePage = useCallback((next: TvPage) => {
    setHomeTool(null);
    setPage(next);
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      header.current?.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus({ preventScroll: true });
    });
  }, []);
  useEffect(() => {
    function returnHome() {
      document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(dialog => dialog.close());
      setSettings(false);
      setPicker(null);
      if (ambientActive) endSaver();
      choosePage('home');
    }
    window.addEventListener('vmn-go-home', returnHome);
    return () => window.removeEventListener('vmn-go-home', returnHome);
  }, [ambientActive, choosePage, endSaver]);

  useEffect(() => {
    const touch = () => { lastInput.current = Date.now(); };
    if (!lastInput.current) touch();
    const inputEvents = ['keydown', 'pointerdown', 'pointermove', 'click', 'visibilitychange'];
    for (const event of inputEvents) window.addEventListener(event, touch);
    const timer = window.setInterval(() => {
      const next = new Date();
      setNow(previous => Math.floor(previous.getTime() / 60_000) === Math.floor(next.getTime() / 60_000) ? previous : next);
      if (saver.minutes > 0 && !ambient && !settings && !homeTool && !document.hidden && Date.now() - lastInput.current >= saver.minutes * 60_000) startSaver(saver.clip, false);
    }, 1000);
    return () => { clearInterval(timer); for (const event of inputEvents) window.removeEventListener(event, touch); };
  }, [saver.minutes, saver.clip, ambient, settings, homeTool, startSaver]);

  const switchPage = useCallback((forward: boolean) => {
    choosePage(cyclePage(pages, visiblePage, forward));
  }, [choosePage, pages, visiblePage]);

  const returnFromPicker = useCallback(() => {
    if (pickerDirect.current) {
      settingsDialog.current?.close();
    } else {
      setPicker(null);
      requestAnimationFrame(() => settingsDialog.current?.querySelector<HTMLButtonElement>('[data-open-ambient]')?.focus());
    }
  }, []);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (!settings && !ambient && !homeTool && ['ChannelUp', 'ChannelDown', 'PageUp', 'PageDown'].includes(event.key)) {
        event.preventDefault();
        if (event.repeat) return;
        switchPage(event.key === 'ChannelUp' || event.key === 'PageDown');
      } else if (event.key === 'Escape') {
        const reader = document.querySelector<HTMLDialogElement>('.tv-news-reader[open]');
        if (reader) {
          event.preventDefault();
          reader.close();
        } else if (settings) {
          event.preventDefault();
          if (picker) returnFromPicker();
          else settingsDialog.current?.close();
        } else if (visiblePage === 'apps') {
          event.preventDefault();
          choosePage('home');
        }
      } else remoteNavigation(event);
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [switchPage, settings, ambient, homeTool, picker, returnFromPicker, choosePage, visiblePage]);

  useEffect(() => {
    const dialog = settingsDialog.current;
    if (settings && dialog && !dialog.open && !ambient) {
      dialog.showModal();
      previewSettings.current = false;
    }
  }, [settings, ambient]);

  function openScenePicker(direct: boolean) {
    pickerDirect.current = direct;
    if (direct) setSettings(true);
    setPicker('my');
    requestAnimationFrame(() => settingsDialog.current?.querySelector<HTMLButtonElement>('.tv-ambient-tabs [aria-current]')?.focus());
  }

  function updateLook(value: Appearance) {
    setLook(value);
    if (online) setTvPreference(`vmn.tv.appearance.${online.user.id}.${online.workspace.id}`, value);
    else if (offline) {
      const owner = tvPreference('vmn.tv.last-owner', '');
      try {
        const last = owner && localStorage.getItem(`vmn.tv.lastWorkspace.${owner}`);
        if (last) setTvPreference(`vmn.tv.appearance.${owner}.${last}`, value);
      } catch { /* The scenery can still be changed for the current view. */ }
    }
    setTvPreference(demo ? 'vmn.tv.demo-appearance' : appearanceKey, value);
  }
  function updateSaver(update: Partial<AmbientSettings>) {
    const value = { ...saver, ...update };
    setSaver(value);
    setTvPreference(saverKey, value);
  }
  async function signOut() {
    try {
      await api.signOut();
      if (online) rememberWorkspace(online.user.id, null);
      saveOfflineLocation(null);
      setTvPreference('vmn.tv.last-owner', null);
      setAttempt(null);
      setSession({ kind: 'signin' });
      setAuthOpen(true);
      settingsDialog.current?.close();
      choosePage('home');
    } catch { setSignOutError(true); }
  }
  function selectWorkspace(userId: string, workspaceId: string) {
    saveOfflineLocation(null);
    rememberWorkspace(userId, workspaceId);
    setSession({ kind: 'connecting' });
    setAttempt({ workspaceId });
  }
  const auth = !demo && authOpen && (session.kind === 'signin' || session.kind === 'choose') && visiblePage === 'home';
  const latestWeather = localWeather?.latitude === lat && localWeather?.longitude === lon ? localWeather?.reading : null;
  const shownWeather = offline && place ? latestWeather && now.getTime() - latestWeather.fetchedAt < 3 * 60 * 60_000 ? latestWeather : readLocalWeather(place) : null;
  if (!appReady) return null;
  const activeInstalled = ambientLibrary?.installed.find(scene => scene.id === saver.clip);
  const activeClip = clips.find(scene => scene.id === saver.clip) ?? clips[0];
  const localScenes = clips.filter(scene => scene.src).map(scene => ({
    id: scene.id, title: scene.title, poster: scene.poster, kind: 'Video' as const,
  }));
  const installedScenes = ambientLibrary?.installed.map(scene => ({
    id: scene.id, title: scene.title, poster: scene.thumbnail ? ambientPoster(scene.id, true, scene.version) : undefined,
    kind: 'Video' as const, unavailable: !scene.available,
  })) ?? [];
  const gallery = [...localScenes, ...installedScenes, {
    id: scenicSaver.id, title: scenicSaver.title, poster: scenicSaver.poster, kind: 'Slideshow' as const,
  }];
  return <main className={`tv-dashboard tv-page-${visiblePage} tv-scene-${look.scene} tv-theme-${look.theme}`}>
    <header className="tv-header" ref={header}>
      <div className="tv-brand">
        <img src="/icon.svg" width="28" height="28" alt="" />
        <span className="brand-long"><span className="brand-accent">V</span>ergiss<span className="brand-accent">M</span>ein<span className="brand-accent">N</span>icht</span>
      </div>
      <nav className="tv-pages" aria-label="TV pages">
        {pages.map(item => <button key={item} type="button" aria-label={pageNames[item]} title={pageNames[item]}
          aria-current={visiblePage === item ? 'page' : undefined} onClick={() => choosePage(item)}>
          <UiIcon name={pageIcons[item]} />
        </button>)}
        <button type="button" data-tv-settings aria-label="Settings" title="Settings"
          onClick={() => { setSignOutError(false); setSettings(true); }}><UiIcon name="settings" /></button>
      </nav>
    </header>
    {pages.length > 1 && <span className="tv-page-switch tv-channel-hint" role="note" aria-label="Use Channel Up and Down to change pages">
      <UiIcon name="drawerUp" size="16" />CH<UiIcon name="expand" size="16" />
    </span>}
    {visiblePage === 'home' && <Home data={data} place={place} local={shownWeather} now={now} zone={zone} kind={session.kind} illustrated={look.theme === 'space-guide'} onOpen={setHomeTool} />}
    {visiblePage === 'planet' && online && <DailyPlanet key={workspaceId} workspaceId={online.workspace.id} paused={ambientActive} onUnavailable={recover} />}
    {visiblePage === 'calendar' && online && <TvCalendar key={workspaceId} workspaceId={online.workspace.id} now={now} zone={zone} paused={ambientActive} onUnavailable={recover} />}
    {visiblePage === 'apps' && <TvApps />}
    {visiblePage === 'ambient' && <TvAmbientPage
      title={activeInstalled?.title ?? activeClip?.title ?? 'Fireplace'}
      poster={activeInstalled?.thumbnail ? ambientPoster(activeInstalled.id, true, activeInstalled.version) : activeClip?.poster}
      scenes={gallery} active={saver.clip} onSelect={id => updateSaver({ clip: id })}
      onPlay={() => startSaver(saver.clip, true)} onChoose={() => openScenePicker(true)} />}
    <footer className="tv-dock">
      <div>
        {offline && <button onClick={() => setAttempt({})}>Retry VMN</button>}
        {!authOpen && (session.kind === 'signin' || session.kind === 'choose') && <button onClick={() => { setAuthOpen(true); choosePage('home'); }}>Connect to VMN</button>}
      </div>
      <small>{demo ? 'Scenic demo · no server requests' : online?.workspace.name}</small>
    </footer>
    {auth && <section className="tv-auth tv-setup-card" aria-label="Connect to VMN">
      <button className="tv-auth-close" onClick={() => setAuthOpen(false)}>Show Home</button>
      {session.kind === 'signin' ? <TvSignIn onSignedIn={() => setAttempt({})} /> : <>
        <h2>Choose a Workspace</h2>
        <p>Choose content everyone in the room may see.</p>
        <div className="tv-controls tv-auth-actions">
          {session.workspaces.map(workspace => <button key={workspace.id} onClick={() => selectWorkspace(session.user.id, workspace.id)}>{workspace.name}</button>)}
        </div>
        {session.workspaces.length === 0 && <p>No Workspaces available.</p>}
      </>}
    </section>}
    {settings && <dialog className={`tv-settings${picker ? ' tv-ambient-picker' : ''}`} ref={settingsDialog} onClose={event => {
      if (!previewSettings.current && !event.currentTarget.open) { pickerDirect.current = false; setPicker(null); setSettings(false); }
    }} aria-labelledby="tv-settings-title">
      <header><h2 id="tv-settings-title">{picker ? 'Ambient scenes' : 'TV settings'}</h2><button onClick={() => {
        if (picker) returnFromPicker();
        else settingsDialog.current?.close();
      }}>{picker ? 'Back' : 'Close'}</button></header>
      {picker ? <TvAmbientPicker section={picker} onSection={section => {
        setPicker(section);
        if (section === 'discover' && picker !== 'discover') ambientCommand('refresh');
      }} active={saver.clip} state={ambientLibrary} builtIn={clips} onActivate={id => updateSaver({ clip: id })}
        onPreview={(id, remote) => startSaver(id, true, true, remote)} /> : <div className="tv-settings-body">
        <section>
          <h3>Appearance{online ? ` · ${online.workspace.name}` : ''}</h3>
          <div className="tv-controls">
            <button onClick={() => updateLook({ ...look, scene: (look.scene + 1) % 3 })}>Change scenery</button>
            {(['horizon', 'space-guide', 'tokyo-nights'] as const).map((theme, index) => <button key={theme} aria-pressed={look.theme === theme} onClick={() => updateLook({ ...look, theme })}>
              {['Open Horizon', 'Galactic Guide', 'Tokyo Nights'][index]}
            </button>)}
          </div>
        </section>
        <section>
          <h3>Ambient Mode</h3>
          <div className="tv-controls">
            <button data-open-ambient onClick={() => {
              openScenePicker(false);
            }}>Choose a scene</button>
            <button onClick={() => startSaver(saver.clip, true, true)}>Preview active scene</button>
          </div>
          <fieldset className="tv-idle-delay">
            <legend>Start after</legend>
            <div className="tv-controls">
              {[0, 1, 5, 10, 15, 30].map(minutes => <button key={minutes} aria-pressed={saver.minutes === minutes}
                onClick={() => updateSaver({ minutes })}>{minutes ? `${minutes} min` : 'Never'}</button>)}
            </div>
          </fieldset>
          <div className="tv-controls">
            <button aria-pressed={saver.sound} onClick={() => updateSaver({ sound: !saver.sound })}>Sound {saver.sound ? 'on' : 'off'}</button>
          </div>
          <label>Audio source <select value={saver.audio} onChange={event => updateSaver({ audio: event.target.value === 'separate' ? 'separate' : 'original' })}>
            <option value="original">Original video audio</option>
            <option value="separate">Separate track when available</option>
          </select></label>
          <label>Ambient volume <select value={saver.volume} onChange={event => updateSaver({ volume: Number(event.target.value) })}>
            {[0, 10, 25, 50, 75, 100].map(level => <option key={level} value={level}>{level}%</option>)}
          </select></label>
        </section>
        {nativeDashboard && <section>
          <h3>Home button</h3>
          <button type="button" onClick={() => tvAction('settings', 'home')}>Use VMN as Home</button>
        </section>}
        {online && <section>
          <h3>VMN</h3>
          <div className="tv-controls">
            <button onClick={() => setAttempt({ workspaceId })}>Refresh</button>
            <button onClick={() => {
              settingsDialog.current?.close();
              setSession({ kind: 'choose', user: online.user, workspaces: online.workspaces });
              setAuthOpen(true);
              choosePage('home');
            }}>Change Workspace</button>
            <button onClick={() => { void signOut(); }}>Sign out</button>
          </div>
          {signOutError && <p role="alert">Sign-out could not reach VMN. Retry when connected.</p>}
        </section>}
      </div>}
    </dialog>}
    <ClockToolsProvider key={tvPreference('vmn.tv.last-owner', '')}>
      {visiblePage === 'home' && homeTool && <TvHomeTool tool={homeTool} now={now} zone={zone} place={place}
        forecast={currentForecast(data, now)} local={shownWeather} reminders={online?.data.reminders ?? null}
        reminderStatus={online ? 'Reminders are disabled in this Workspace.' : 'Connect a Workspace to see your reminders.'}
        onClose={() => setHomeTool(null)} />}
    </ClockToolsProvider>
    {ambient && !ambient.native && <TvScreensaver key={ambient.clip.id} clip={ambient.clip} sound={ambient.manual && saver.sound}
      volume={saver.volume / 100} onExit={endSaver} />}
  </main>;
}

const root = document.getElementById('root');
if (root === null) throw new Error('Missing TV root');
createRoot(root).render(<TvApp />);
