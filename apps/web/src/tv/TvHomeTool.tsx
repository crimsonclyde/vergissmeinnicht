import { useCallback, useEffect, useRef, type KeyboardEvent } from 'react';
import type { WeatherLocation } from '@vergissmeinnicht/domain';
import type { MyForecast, Occurrence } from '../api.ts';
import { ClockScreen } from '../applets/ClockScreen.tsx';
import { clockModes, useClockTools } from '../applets/ClockToolsProvider.tsx';
import { hoursMinutes } from '../applets/clock-view.ts';
import { ForecastDetails } from '../applets/WeatherScreen.tsx';
import { formatCalendarDate, formatWallTime, t } from '../i18n/index.ts';
import { moonAt } from '../moon.ts';
import type { remindersView } from '../reminders-view.ts';
import { todayIn } from '../schedule-dates.ts';
import { CelestialCard } from '../TodayMoon.tsx';
import remindersDesk from './reminders-desk.webp';
import { TvCarousel } from './TvCarousel.tsx';
import type { LocalWeather } from './offline-weather.ts';

export const homeToolNames = { clock: 'Clock tools', weather: 'Weather forecast', moon: 'Sun and Moon', reminders: 'Reminders' } as const;
export type HomeTool = keyof typeof homeToolNames;

export function occurrenceTime(item: Occurrence) {
  return [item.dueDate, item.time, item.schedule.timeZone, item.responsible?.name ?? 'Shared'].filter(Boolean).join(' · ');
}

function TvReminders({ groups, unavailable, zone }: {
  groups: ReturnType<typeof remindersView> | null; unavailable: string; zone: string;
}) {
  const sections = groups ? [
    { title: t('home.overdueSection'), entries: groups.overdue, status: 'overdue' },
    { title: t('home.todaySection'), entries: groups.today, status: 'today' },
    { title: t('home.upcoming'), entries: groups.upcoming, status: 'upcoming' },
    { title: t('home.recentlyDone'), entries: groups.done, status: 'done' },
  ] : [];
  const quiet = groups && !groups.overdue.length && !groups.today.length && !groups.upcoming.length;
  return <div className="tv-reminders-layout">
    <div className="tv-reminder-sections">
      {!groups && <p className="tv-reminder-message" role="status">{unavailable}</p>}
      {quiet && <p className="tv-reminder-message">Nothing due.</p>}
      {sections.filter(({ entries }) => entries.length > 0).map(({ title, entries, status }) => <section key={status} aria-labelledby={`tv-reminders-${status}`}>
        <h2 id={`tv-reminders-${status}`}>{title}</h2>
        <ul>{entries.map(item => <li key={item.id} data-status={status}>
          <div className="tv-reminder-date">
            <time dateTime={item.dueDate}>{formatCalendarDate(item.dueDate)}</time>
            {item.time && <span>{formatWallTime(`${item.dueDate}T${item.time}`)}</span>}
          </div>
          <div className="tv-reminder-copy">
            <strong>{item.schedule.title}</strong>
            <span>{[
              item.responsible?.name ?? 'Shared',
              item.schedule.timeZone !== zone ? item.schedule.timeZone : null,
            ].filter(Boolean).join(' · ')}</span>
          </div>
          {status === 'done' && <span className="tv-reminder-check" aria-hidden="true">✓</span>}
        </li>)}</ul>
      </section>)}
    </div>
    <div className="tv-reminders-art"><img src={remindersDesk} alt="" /></div>
  </div>;
}

function TvForecast({ forecast, place, local, now }: { forecast: MyForecast | null; place: WeatherLocation | null; local: LocalWeather | null; now: Date }) {
  if (forecast?.forecast) return <ForecastDetails data={forecast} renderSections={sections =>
    <TvCarousel label="Forecast cards" initialId="now" sections={sections.filter(section => section.id !== 'history' || forecast.history.length > 0)} />} />;
  if (!place || !local) return <p role="status">{forecast?.forecast === null ? `Forecast unavailable: ${forecast.reason.replaceAll('_', ' ')}` : 'Forecast unavailable.'}</p>;
  const date = todayIn(place.timeZone, now);
  const days = (local.days ?? []).filter(day => day.date >= date);
  return <div>
    <p className="tv-tool-note">Open-Meteo · Public forecast</p>
    <ForecastDetails renderSections={sections => <TvCarousel label="Forecast cards" initialId="now" sections={sections.filter(section => section.id !== 'history')} />} data={{
      forecast: {
        provider: 'OPEN_METEO',
        current: { temperature: local.temperature, ...(local.condition ? { condition: local.condition } : {}) },
        days,
      },
      location: place,
      unit: 'C',
      fetchedAt: new Date(local.fetchedAt).toISOString(),
      stale: now.getTime() - local.fetchedAt > 30 * 60_000,
      fellBackFrom: null,
      showTomorrow: true,
      horizon: days.length,
      history: [],
    }} />
    {days.length === 0 && <p>Daily forecast unavailable.</p>}
  </div>;
}

function TvClock({ zone, onBack }: { zone: string; onBack: () => void }) {
  const { state, update } = useClockTools();
  return <TvCarousel label="Clock cards" initialId={state.mode} onSelect={mode => update({ mode })}
    sections={clockModes.map(mode => ({
      id: mode, label: t(`clock.mode.${mode}`),
      content: <ClockScreen hour24={true} timeZone={zone} withinDialog displayMode={mode} onBack={onBack} />,
    }))} />;
}

function TvCelestial({ now, place }: { now: Date; place: WeatherLocation | null }) {
  const { sunrise, sunset } = moonAt(now, place);
  return <>
    <CelestialCard now={now} location={place} />
    {sunrise && sunset && sunset > sunrise && <p className="tv-tool-note">
      {t('clock.daylight', hoursMinutes((sunset.getTime() - sunrise.getTime()) / 60_000))}
    </p>}
  </>;
}

export function TvHomeTool({ tool, now, zone, place, forecast, local, reminders, reminderStatus, onClose }: {
  tool: HomeTool;
  now: Date;
  zone: string;
  place: WeatherLocation | null;
  forecast: MyForecast | null;
  local: LocalWeather | null;
  reminders: ReturnType<typeof remindersView> | null;
  reminderStatus: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const origin = useRef<string | null>(null);
  const transition = useRef<Animation | null>(null);
  const closing = useRef(false);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const finish = () => { dialog.current?.close(); onClose(); };
    transition.current?.cancel();
    if (!frame.current || !origin.current || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish();
      return;
    }
    const animation = frame.current.animate([
      { clipPath: 'inset(0 round 0)' },
      { clipPath: origin.current },
    ], { duration: 185, easing: 'ease-in-out' });
    transition.current = animation;
    void animation.finished.then(finish, () => undefined);
  }, [onClose]);

  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    const tile = document.activeElement?.getBoundingClientRect();
    if (tile && tile.width > 0 && tile.height > 0) {
      origin.current = `inset(${Math.max(0, tile.top)}px ${Math.max(0, innerWidth - tile.right)}px ${Math.max(0, innerHeight - tile.bottom)}px ${Math.max(0, tile.left)}px round 1rem)`;
    }
    if (!modal.open) modal.showModal();
    if (frame.current && origin.current && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      transition.current = frame.current.animate([
        { clipPath: origin.current },
        { clipPath: 'inset(0 round 0)' },
      ], { duration: 250, easing: 'cubic-bezier(.22,.62,.32,1)' });
    }
    if (tool === 'clock') modal.querySelector<HTMLButtonElement>('.tv-carousel-tabs [aria-current]')?.focus();
    else (tool === 'weather' ? pane.current?.querySelector<HTMLElement>('.tv-carousel-window') ?? pane.current : pane.current)?.focus();
    return () => transition.current?.cancel();
  }, [tool]);

  useEffect(() => {
    function back(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
    }
    window.addEventListener('keydown', back, true);
    return () => window.removeEventListener('keydown', back, true);
  }, [close]);

  function scroll(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    event.stopPropagation();
    const viewport = event.currentTarget;
    if (event.key === 'ArrowUp' && viewport.scrollTop === 0) {
      dialog.current?.querySelector<HTMLButtonElement>('.tv-tool-toolbar button')?.focus();
      return;
    }
    viewport.scrollBy(0, (event.key === 'ArrowDown' ? 1 : -1) * Math.round(viewport.clientHeight * 0.6));
  }

  return <dialog className={`tv-home-tool tv-tool-${tool}`} ref={dialog} onCancel={event => { event.preventDefault(); close(); }} aria-label={homeToolNames[tool]}>
    <div className="tv-tool-morph" ref={frame}>
      <div className="tv-tool-frame">
        <header className="tv-tool-toolbar">
          <button type="button" onClick={close}>Back to Home</button>
          <h1>{tool === 'clock' ? t('today.clock') : homeToolNames[tool]}</h1>
        </header>
        <div className="tv-tool-pane" tabIndex={0} ref={pane} onKeyDown={scroll} role="region" aria-label="Details">
          {tool === 'clock' && <TvClock zone={zone} onBack={close} />}
          {tool === 'weather' && <div className="weather-page"><TvForecast forecast={forecast} local={local} place={place} now={now} /></div>}
          {tool === 'moon' && <TvCelestial place={place} now={now} />}
          {tool === 'reminders' && <TvReminders groups={reminders} unavailable={reminderStatus} zone={zone} />}
        </div>
      </div>
    </div>
  </dialog>;
}
