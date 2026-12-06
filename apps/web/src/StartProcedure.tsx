import { useEffect, useId, useRef, useState } from 'react';
import { api, messageFor, type ActiveExecution, type PersonRef, type RunDetail, type RunSummary, type Schedule } from './api.ts';
import { formatCalendarDate, formatDateTime, formatRelative, t } from './i18n/index.ts';
import { Link, navigate, paths } from './router.tsx';
import { ScheduleDialog } from './ScheduleDialog.tsx';
import { UiIcon } from './ui-icons.tsx';

/**
 * Warns before starting a Procedure that already has an active execution (13.18). Several active
 * executions stay allowed — this is guidance, not a rule: the server starts another one if asked.
 */
function ActiveWarning(props: { title: string; active: readonly RunSummary[]; onContinue: (runId: string) => void; onStartAnother: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  useEffect(() => {
    if (ref.current !== null && !ref.current.open) ref.current.showModal();
  }, []);
  const newest = props.active[0];
  if (newest === undefined) return null;
  const close = (then: () => void) => {
    ref.current?.close();
    then();
  };
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={headingId} onClose={props.onClose}>
      <div className="stack">
        <h2 id={headingId} style={{ margin: 0 }}>
          {t('start.alreadyActiveHeading')}
        </h2>
        <p>
          {t('start.alreadyActive', { count: props.active.length, title: props.title, name: newest.startedBy, ago: formatRelative(newest.startedAt) })}
        </p>
        <div className="row">
          <button type="button" className="primary" onClick={() => close(() => props.onContinue(newest.id))}>
            {t('start.continueExisting')}
          </button>
          <button type="button" onClick={() => close(props.onStartAnother)}>
            {t('start.startAnother')}
          </button>
          <button type="button" className="quiet" onClick={() => ref.current?.close()}>
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * Starting with a look at what is already running: fetches the Procedure's active executions first
 * and asks when there are any (13.18). `start` creates the Run (from the Procedure or a scheduled item).
 */
export function useStartFlow(props: {
  workspaceId: string;
  procedureId: string;
  title: string;
  start: () => Promise<RunDetail>;
  onOpenRun: (runId: string) => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<readonly RunSummary[] | null>(null);

  const run = async () => {
    setBusy(true);
    try {
      props.onOpenRun((await props.start()).id);
    } catch (caught) {
      props.onError(messageFor(caught));
    } finally {
      setBusy(false);
    }
  };

  const begin = async () => {
    setBusy(true);
    let running: readonly RunSummary[] = [];
    try {
      running = (await api.runs(props.workspaceId, { state: 'ACTIVE', procedureId: props.procedureId })).runs;
    } catch {
      // The warning is a convenience; without it the server still decides.
    }
    setBusy(false);
    if (running.length > 0) setActive(running);
    else await run();
  };

  const dialog =
    active === null ? null : (
      <ActiveWarning
        title={props.title}
        active={active}
        onContinue={(runId) => navigate(paths.resumeRun(props.workspaceId, runId))}
        onStartAnother={() => void run()}
        onClose={() => setActive(null)}
      />
    );
  return { busy, begin, dialog };
}

/**
 * Procedure actions use the current run state. The server still authorizes each operation.
 */
export function StartControl(props: {
  workspaceId: string;
  procedure: { readonly id: string; readonly title: string };
  active?: readonly ActiveExecution[] | undefined;
  explain?: boolean;
  canStart: boolean;
  canSchedule: boolean;
  onOpenRun: (runId: string) => void;
  onScheduled?: (schedule: Schedule) => void;
}) {
  const [viewing, setViewing] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [members, setMembers] = useState<readonly PersonRef[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const active = props.active ?? [];
  const [detailRun, setDetailRun] = useState<RunSummary | null>(null);
  const singleId = active.length === 1 ? active[0]?.runId : undefined;
  useEffect(() => {
    if (!props.explain || singleId === undefined) return;
    let mounted = true;
    api.runs(props.workspaceId, { state: 'ACTIVE', procedureId: props.procedure.id }).then(
      result => { if (mounted) setDetailRun(result.runs.find(run => run.id === singleId) ?? null); },
      () => undefined,
    );
    return () => { mounted = false; };
  }, [props.explain, props.workspaceId, props.procedure.id, singleId]);
  const activeDialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  const flow = useStartFlow({
    workspaceId: props.workspaceId,
    procedureId: props.procedure.id,
    title: props.procedure.title,
    start: () => api.startRun(props.workspaceId, props.procedure.id),
    onOpenRun: props.onOpenRun,
    onError: setMessage,
  });

  useEffect(() => {
    if (viewing && !activeDialog.current?.open) activeDialog.current?.showModal();
  }, [viewing]);

  const single = active.length === 1 ? active[0] : undefined;
  if (!props.canStart && !props.canSchedule && active.length === 0) return null;
  return (
    <div className="start-control">
      <div className="row">
        {single !== undefined && <Link className="button primary" href={paths.resumeRun(props.workspaceId, single.runId)}>
          {t('home.continue')} <UiIcon name="forward" />
        </Link>}
        {active.length > 1 && <button type="button" className="primary" onClick={() => setViewing(true)}>
          {t('start.viewActive')}
        </button>}
        {props.canStart && <button type="button" className={active.length === 0 ? 'primary' : undefined} disabled={flow.busy} onClick={() => { setMessage(null); void flow.begin(); }}>
          {t(active.length === 0 ? 'start.now' : 'start.startAnother')}
        </button>}
        {props.canSchedule && <button type="button" ref={buttonRef} onClick={() => {
          setScheduling(true);
          setMessage(null);
          api.members(props.workspaceId).then(
            list => setMembers(list.map(member => ({ id: member.userId, name: member.displayName }))),
            () => setMembers(null),
          );
        }}>{t('start.schedule')}</button>}
      </div>
      {props.explain && props.canStart && active.length === 0 && <small className="muted">{t('start.newRunHint')}</small>}
      {props.explain && single !== undefined && <small className="muted">
        {detailRun?.id === single.runId && t('home.progress', {
          resolved: detailRun.stepCounts.DONE + detailRun.stepCounts.SKIPPED + detailRun.stepCounts.NOT_APPLICABLE,
          total: Object.values(detailRun.stepCounts).reduce((sum, count) => sum + count, 0),
        }) + ' · '}
        {t('home.inProgressBy', { name: single.startedBy, ago: formatRelative(single.startedAt) })}
      </small>}
      {viewing && <dialog ref={activeDialog} className="dialog" aria-labelledby={headingId} onClose={() => setViewing(false)}>
        <div className="stack">
          <h2 id={headingId}>{t('start.viewActive')}</h2>
          <ul className="plain-list">{active.map(run => <li key={run.runId} className="row">
            <Link href={paths.resumeRun(props.workspaceId, run.runId)} className="button">{t('home.continue')}</Link>
            <span>{t('start.runStarted', { name: run.startedBy, time: formatDateTime(run.startedAt) })}</span>
          </li>)}</ul>
          <button type="button" onClick={() => activeDialog.current?.close()}>{t('common.cancel')}</button>
        </div>
      </dialog>}
      {message !== null && <p role="alert">{message}</p>}
      {status !== null && <p role="status">{status}</p>}
      {flow.dialog}
      {scheduling && (
        <ScheduleDialog
          kind="PROCEDURE"
          title={props.procedure.title}
          members={members}
          onClose={() => {
            setScheduling(false);
            buttonRef.current?.focus();
          }}
          onSubmit={async (input) => {
            const schedule = await api.createSchedule(props.workspaceId, { ...input, procedureId: props.procedure.id });
            setStatus(t('start.scheduled', { title: props.procedure.title, date: formatCalendarDate(schedule.date) }));
            props.onScheduled?.(schedule);
          }}
        />
      )}
    </div>
  );
}
