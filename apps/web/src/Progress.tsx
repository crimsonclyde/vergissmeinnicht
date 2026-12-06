import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, messageFor } from './api.ts';
import { t } from './i18n/index.ts';
import { UiIcon } from './ui-icons.tsx';
import { usePreferences } from './preferences.tsx';
import { chooseCelebration, type CelebrationStyle } from './modules/gamification/celebrations.tsx';

type Cheer = { amount: number; listId: string | null; milestone: number; style?: CelebrationStyle; sequence: number };
const MILESTONE_INTERVAL = 50;

const ProgressContext = createContext<{ points: number | null; enabled: boolean; cheer?: Cheer | null }>({ points: null, enabled: false });
export const useGamification = () => useContext(ProgressContext).enabled;
export function ProgressPoints({ history = false }: { history?: boolean }) {
  const { points, enabled } = useContext(ProgressContext);
  return points === null || (!enabled && !history) ? null : <span className="personal-points"><UiIcon name="star" /> {t('progress.points', { count: points })}</span>;
}
export function ListPointFeedback({ listId }: { listId: string }) {
  const { enabled, cheer } = useContext(ProgressContext);
  return <span className="list-point-feedback" role="status">
    {enabled && cheer?.listId === listId && cheer.milestone === 0 ? t('progress.gain', { count: cheer.amount }) : ''}
  </span>;
}
export function ProgressSummary() {
  const { preferences, update } = usePreferences();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function change(enabled: boolean) {
    setBusy(true); setError(null);
    try { await update({ privateGamification: enabled }); }
    catch (caught) { setError(messageFor(caught)); }
    finally { setBusy(false); }
  }
  return <section className="card progress-summary"><h3>{t('progress.personalHeading')}</h3><ProgressPoints history /><p className="muted">{t('progress.hint')}</p><label className="row"><input type="checkbox" checked={preferences.privateGamification} disabled={busy} onChange={event => void change(event.target.checked)} />{t('gamification.private')}</label><p className="muted">{t('gamification.privateHint')}</p>{error && <p role="alert">{error}</p>}</section>;
}
/** One presentation for every tool. Only confirmed increases from the server claim earned points. */
export function ProgressProvider({ userId, workspaceId, tools, privateScope, children }: { userId: string; workspaceId: string | null; tools: readonly string[]; privateScope: boolean; children: ReactNode }) {
  const { preferences } = usePreferences();
  const hint = privateScope ? preferences.privateGamification : workspaceId !== null && tools.includes('GAMIFICATION');
  const [points, setPoints] = useState<number | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [cheer, setCheer] = useState<Cheer | null>(null);
  const last = useRef<number | null>(null);
  const scope = `${workspaceId ?? 'account'}:${privateScope}:${hint}`;
  const [receivedScope, setReceivedScope] = useState(scope);
  if (receivedScope !== scope) { setReceivedScope(scope); setCheer(null); setEnabled(false); }
  useEffect(() => {
    let active = true; let timer = 0; let request = 0; let sequence = 0; const changedPaths = new Set<string>();
    last.current = null;
    const load = () => {
      if (document.hidden) return;
      const current = ++request;
      const gate = privateScope ? Promise.resolve(preferences.privateGamification) : workspaceId === null ? Promise.resolve(false) : api.workspace(workspaceId).then(result => result.tools.includes('GAMIFICATION'));
      void Promise.all([api.personalProgress(), gate]).then(([{ points: next }, on]) => {
        if (!active || current !== request) return;
        setEnabled(on);
        if (!on) setCheer(null);
        else if (changedPaths.size > 0 && last.current !== null && next > last.current) {
          const boundary = Math.floor(next / MILESTONE_INTERVAL) * MILESTONE_INTERVAL;
          const milestone = boundary > last.current ? boundary : 0;
          const listIds = [...changedPaths].map(path => /^\/workspaces\/[^/]+\/lists\/([^/]+)\/items\/[^/]+\/check$/.exec(path)?.[1]);
          const listId = listIds[0] !== undefined && listIds.every(id => id === listIds[0]) ? listIds[0] : null;
          setCheer({
            milestone, listId, amount: next - last.current, sequence: ++sequence,
            ...(milestone > 0 ? { style: chooseCelebration() } : {}),
          });
        }
        changedPaths.clear();
        last.current = next; setPoints(next);
      }, () => { if (active && current === request) { setEnabled(false); setCheer(null); } });
    };
    const changed = (event: Event) => {
      const path = (event as CustomEvent<{ path?: string }>).detail?.path;
      if (path === undefined || !(privateScope ? path.startsWith('/account/journal') : workspaceId !== null && path.startsWith(`/workspaces/${encodeURIComponent(workspaceId)}/`))) return;
      changedPaths.add(path);
      window.clearTimeout(timer);
      timer = window.setTimeout(load, 250);
    };
    const refresh = () => load();
    load();
    const poll = window.setInterval(refresh, 30_000);
    window.addEventListener('vmn-mutation-succeeded', changed);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { active = false; window.clearTimeout(timer); window.clearInterval(poll); window.removeEventListener('vmn-mutation-succeeded', changed); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [userId, workspaceId, privateScope, preferences.privateGamification, hint]);
  useEffect(() => {
    if (!cheer) return;
    const timer = window.setTimeout(() => setCheer(null), cheer.milestone > 0 ? 5000 : 2200);
    return () => window.clearTimeout(timer);
  }, [cheer]);
  return <ProgressContext.Provider value={{ points, enabled, cheer }}>
    {children}
    {enabled && cheer && (cheer.listId === null || cheer.milestone > 0) &&
      <div key={cheer.sequence} className={cheer.milestone > 0 ? 'progress-milestone' : 'progress-gain'} data-celebration={cheer.style?.id} role="status">
        {cheer.style?.render()}
        {cheer.milestone > 0
          ? <strong>{t('progress.milestone', { count: cheer.milestone })}</strong>
          : t('progress.gain', { count: cheer.amount })}
      </div>}
  </ProgressContext.Provider>;
}
