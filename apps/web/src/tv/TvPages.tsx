import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, type CalendarRange, type GazetteEditionView, type GazetteSectionContent } from '../api.ts';
import { InstrumentPicture } from '../applets/InstrumentPicture.tsx';
import { t } from '../i18n/index.ts';
import { temperature } from '../weather-view.ts';
import { addDays, todayIn } from '../schedule-dates.ts';

export type TvPage = 'home' | 'planet' | 'calendar' | 'apps' | 'ambient';
export const pageNames: Record<TvPage, string> = { home: 'Home', planet: 'News', calendar: 'Calendar', apps: 'Apps', ambient: 'Ambient' };

export function cyclePage(pages: readonly TvPage[], current: TvPage, forward: boolean): TvPage {
  const index = Math.max(0, pages.indexOf(current));
  return pages[(index + (forward ? 1 : pages.length - 1)) % pages.length] ?? 'home';
}

const artDate = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'long', day: 'numeric', timeZone: 'UTC' });
function dateLabel(date: string): string {
  return artDate.format(new Date(`${date}T00:00:00Z`));
}

const newspaperName = 'The Daily Planet';

function editionSubtitle(edition: GazetteEditionView): string | null {
  const title = edition.content.title.trim();
  const match = /^The Daily Planet(?:\s*[·—–:]\s*(.+))?$/i.exec(title);
  if (!match) return title || null;
  const suffix = match[1];
  if (!suffix) return null;
  const day = new Date(`${edition.date}T00:00:00Z`);
  const dateLabels = [
    edition.date, dateLabel(edition.date),
    ...['en-GB', 'en-US', 'de-DE', 'it-IT'].flatMap(locale => [undefined, 'numeric' as const].map(year =>
      new Intl.DateTimeFormat(locale, {
        weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC', ...(year ? { year } : {}),
      }).format(day))),
  ];
  const simple = (value: string) => value.toLocaleLowerCase().replace(/[\p{P}\s]+/gu, '');
  return dateLabels.some(label => simple(label) === simple(suffix)) ? null : title;
}

function Masthead({ date }: { date: string }) {
  return <span className="tv-paper-masthead">
    <span className="tv-paper-name" role="heading" aria-level={1}>
      <span className="tv-paper-initial">{newspaperName[0]}</span>{newspaperName.slice(1)}
    </span>
    <span className="tv-paper-date">{dateLabel(date)}</span>
  </span>;
}

type WeatherSection = Extract<GazetteSectionContent, { type: 'weather' }>;

function EditionWeather({ sections, date, compact = false }: { sections: readonly WeatherSection[]; date: string; compact?: boolean }) {
  const locations = sections.flatMap(section => section.locations).slice(0, compact ? 2 : 4);
  const statement = sections.find(section => section.summary)?.summary;
  if (!locations.length && !statement) return null;
  const condition = locations[0]?.days.find(day => day.date === date)?.condition ?? locations[0]?.days[0]?.condition;
  return <span className={`tv-edition-weather${compact ? ' tv-edition-weather-compact' : ''}`}>
    {condition && <InstrumentPicture kind="weather" condition={condition} />}
    <span className="tv-edition-weather-text">
      <strong>Weather</strong>
      {statement && <span className="tv-edition-weather-note">{statement}</span>}
      {locations.map((location, index) => {
        const days = compact ? [location.days.find(day => day.date === date) ?? location.days[0]] : location.days.slice(0, 3);
        return <span className="tv-edition-weather-location" key={`${location.name}:${index}`}>
          <b>{location.name}</b>
          {days.map(day => day && <span key={day.date}>
            {!compact && `${dateLabel(day.date)} · `}{t(`weather.condition.${day.condition}`)}
            {day.low != null && ` · Low ${temperature(day.low, 'C')}C`}
            {day.high != null && ` · High ${temperature(day.high, 'C')}C`}
          </span>)}
          {!compact && location.warnings.map((warning, index) => <span className="tv-edition-warning" key={index}>{warning.text}</span>)}
        </span>;
      })}
    </span>
  </span>;
}

export function DailyPlanet({ workspaceId, paused, onUnavailable }: { workspaceId: string; paused: boolean; onUnavailable: (error: unknown) => void }) {
  const [edition, setEdition] = useState<GazetteEditionView | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const timer = window.setTimeout(() => controller.abort('timeout'), 8000);
    async function load() {
      try {
        const { preview } = await api.gazetteToday(workspaceId, signal);
        const result = preview ? await api.gazetteEdition(workspaceId, preview.date, signal) : null;
        if (!signal.aborted) setEdition(result?.state === 'PUBLISHED' ? result : null);
      } catch (error) {
        if (!signal.aborted || signal.reason === 'timeout') { setFailed(true); onUnavailable(error); }
      } finally { clearTimeout(timer); }
    }
    void load();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [workspaceId, paused, onUnavailable]);
  const content = edition?.content;
  const headlines = content?.sections.flatMap(section => section.type === 'articles' ? section.items : []) ?? [];
  const weather = content?.sections.filter(section => section.type === 'weather') ?? [];
  const subtitle = edition ? editionSubtitle(edition) : null;
  const [reading, setReading] = useState(false);
  const summary = useRef<HTMLButtonElement>(null);

  return <section className="tv-feature tv-planet" aria-label="The Daily Planet">
    {content && edition && !failed ? <>
      <button className="tv-edition-summary" ref={summary} onClick={() => setReading(true)}
        aria-haspopup="dialog" aria-label={`Read The Daily Planet, ${dateLabel(edition.date)}`}>
        <Masthead date={edition.date} />
        {subtitle && <span className="tv-edition-title">{subtitle}</span>}
        {content.greeting && <span className="tv-edition-greeting">{content.greeting}</span>}
        {headlines.length > 0 && <span className="tv-edition-headlines">
          {headlines.slice(0, 4).map(article => <span key={article.id} className="tv-edition-headline">
            <strong>{article.title}</strong>
            <span>{article.summary}</span>
          </span>)}
        </span>}
        <EditionWeather sections={weather} date={edition.date} compact />
        <span className="tv-edition-open">Read edition <span aria-hidden="true">→</span></span>
      </button>
      {reading && <Newspaper edition={edition} close={() => {
        setReading(false);
        requestAnimationFrame(() => summary.current?.focus());
      }} />}
    </> : <div className="tv-feature-content">
      <p role="status">{failed ? 'The edition is unavailable.' : edition === undefined ? 'Loading the edition…' : 'No published edition is available.'}</p>
    </div>}
  </section>;
}

function Newspaper({ edition, close }: { edition: GazetteEditionView; close: () => void }) {
  const subtitle = editionSubtitle(edition);
  const dialog = useRef<HTMLDialogElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reader = dialog.current;
    if (reader && !reader.open) reader.showModal();
    paper.current?.focus();
  }, []);

  function scrollEdition(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const pane = event.currentTarget;
    const direction = event.key === 'ArrowUp' ? -1 : 1;
    const top = pane.scrollTop;
    pane.scrollTop += direction * Math.floor(pane.clientHeight * 0.65);
    if (pane.scrollTop !== top) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return <dialog className="tv-news-reader" ref={dialog} onClose={close} aria-label="The Daily Planet reader">
    <div className="tv-paper-toolbar"><button onClick={() => dialog.current?.close()}>Back to News</button></div>
    <div className="tv-paper" ref={paper} role="region" aria-label="Edition" tabIndex={0} onKeyDown={scrollEdition}>
      <Masthead date={edition.date} />
      <div className="tv-paper-content">
        {subtitle && <h3>{subtitle}</h3>}
        <p className="tv-paper-intro">{edition.content.intro || edition.content.greeting}</p>
        {edition.content.sections.map((section, index) => <section key={section.sectionId || index} className="tv-paper-section">
          {section.type === 'weather' ? <EditionWeather sections={[section]} date={edition.date} /> :
            section.summary && <p className="tv-paper-section-summary">{section.summary}</p>}
          {section.type === 'articles' && <div className="tv-paper-stories">
            {section.items.map(article => <article key={article.id}>
              <p className="tv-paper-source">{article.source}</p>
              <h4>{article.title}</h4>
              <p>{article.summary}</p>
            </article>)}
          </div>}
          {section.type === 'rich' && section.body && <p>{section.body}</p>}
        </section>)}
      </div>
    </div>
  </dialog>;
}

export function TvCalendar({ workspaceId, zone, now, paused, onUnavailable }: { workspaceId: string; zone: string; now: Date; paused: boolean; onUnavailable: (error: unknown) => void }) {
  const today = todayIn(zone, now);
  const [week, setWeek] = useState(0);
  const from = addDays(today, week * 7);
  const to = addDays(from, 6);
  const [result, setResult] = useState<{ from: string; data: CalendarRange | null }>();
  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const timer = window.setTimeout(() => controller.abort('timeout'), 8000);
    void api.calendar(workspaceId, from, to, signal).then(data => {
      if (!signal.aborted) setResult({ from, data });
    }).catch(error => {
      if (!signal.aborted || signal.reason === 'timeout') { setResult({ from, data: null }); onUnavailable(error); }
    }).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [workspaceId, from, to, paused, onUnavailable]);
  const data = result?.from === from ? result.data : undefined;
  const entries = data ? [...data.occurrences, ...data.projected] : [];
  const days = Array.from({ length: 7 }, (_, index) => addDays(from, index));
  return <section className="tv-feature tv-calendar" aria-label="Calendar">
    <header className="tv-feature-heading"><h1>Calendar</h1><p>{dateLabel(from)} – {dateLabel(to)}</p></header>
    <div className="tv-feature-content">
      {data === undefined ? <p role="status">Loading the calendar…</p> : data === null ? <p role="status">The calendar is unavailable.</p> : <div className="tv-week">{days.map(day => {
        const scheduled = entries.filter(entry => entry.dueDate === day).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
        return <article key={day} aria-current={day === today ? 'date' : undefined}><h2>{dateLabel(day)}</h2>{scheduled.length === 0 ? <p className="tv-muted">Clear</p> : <ul>{scheduled.map(entry => <li key={'id' in entry && typeof entry.id === 'string' ? entry.id : entry.schedule.id}><small>{entry.time ?? 'All day'}</small><span>{entry.schedule.title || entry.schedule.procedure?.title || 'Scheduled procedure'}</span></li>)}</ul>}</article>;
      })}</div>}
      {data?.truncated && <p role="status">This week has more events than can be shown here.</p>}
      <nav className="tv-feature-paging" aria-label="Calendar weeks"><button onClick={() => setWeek(value => value - 1)}>Previous week</button><button onClick={() => setWeek(0)} disabled={week === 0}>This week</button><button onClick={() => setWeek(value => value + 1)}>Next week</button></nav>
    </div>
  </section>;
}
