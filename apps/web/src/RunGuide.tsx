import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { RunDetail, RunSection, RunStep, StepState } from './api.ts';
import { HoldToConfirm } from './HoldToConfirm.tsx';
import { MoreMenu, type MoreMenuItem } from './MoreMenu.tsx';
import { formatWhen, t } from './i18n/index.ts';
import { usePreferences } from './preferences.tsx';
import { AppIcon, sectionIcon } from './procedure-icons.tsx';
import { ReasonForm, StateBadge, policyFor, type StepAction } from './Runs.tsx';
import { navigate, paths } from './router.tsx';
import { StepImage } from './StepImage.tsx';
import { StepMarks } from './StepMarks.tsx';
import { TapToConfirm } from './TapToConfirm.tsx';
import { UiIcon } from './ui-icons.tsx';

/**
 * The guided Run (22.2): the Sections as tiles, then the Steps of one Section one at a time, with normal
 * confirmed-state feedback when a Step is resolved. Presentation only — every change goes through the same `onStep` as the
 * list, and the server decides as before.
 */

export const resolvedCount = (steps: readonly RunStep[]): number => steps.filter((step) => step.state !== 'PENDING').length;

/** The next pending Step after `from` (wrapping round), or -1 when nothing is pending. */
export function nextPendingIndex(steps: readonly RunStep[], from: number): number {
  for (let offset = 1; offset <= steps.length; offset += 1) {
    const index = (from + offset) % steps.length;
    if (steps[index]?.state === 'PENDING') return index;
  }
  return -1;
}

/** The first Section with a pending Step, starting after `afterId` (wrapping round). */
export function nextOpenSection(sections: readonly RunSection[], afterId: string | null): RunSection | undefined {
  const start = afterId === null ? -1 : sections.findIndex((section) => section.id === afterId);
  for (let offset = 1; offset <= sections.length; offset += 1) {
    const section = sections[(start + offset + sections.length) % sections.length];
    if (section !== undefined && section.id !== afterId && section.steps.some((step) => step.state === 'PENDING')) return section;
  }
  return undefined;
}

/**
 * The lit part of a moon for a share between 0 and 1, waxing from the right: a thin crescent, half, then
 * gibbous, then full. The outer edge is the right half of the disc; the terminator is half an ellipse.
 */
export function moonPath(cx: number, cy: number, r: number, share: number): string {
  const lit = Math.min(1, Math.max(0, share));
  if (lit <= 0) return '';
  if (lit >= 1) return `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`;
  const rx = Math.abs(1 - 2 * lit) * r;
  return `M${cx} ${cy - r}A${r} ${r} 0 0 1 ${cx} ${cy + r}A${rx} ${r} 0 0 ${lit < 0.5 ? 0 : 1} ${cx} ${cy - r}Z`;
}

/** A progress ring; the numbers in the middle say the same as the ring (colour is never the only sign). */
export function Ring(props: { done: number; total: number; size?: number; label?: string; children?: ReactNode }) {
  const size = props.size ?? 56;
  const stroke = Math.max(4, Math.round(size / 10));
  const radius = (size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  const share = props.total === 0 ? 0 : props.done / props.total;
  const complete = props.total > 0 && props.done >= props.total;
  return (
    <span className="ring" data-complete={complete} style={{ width: size, height: size }} role="img" aria-label={props.label ?? t('guide.ringLabel', { done: props.done, total: props.total })}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
        {/* The moon (drawn only by themes that want it, Witch Forest): the dark disc, and the lit part growing with progress. */}
        <circle className="ring-moon-disc" cx={size / 2} cy={size / 2} r={size / 2 - 1.5} />
        <path className="ring-moon-lit" d={moonPath(size / 2, size / 2, size / 2 - 1.5, share)} />
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" />
        <circle
          className="ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - share)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="ring-center" aria-hidden="true">
        {props.children ?? (complete ? <UiIcon name="check" size="1.4em" /> : `${props.done}/${props.total}`)}
      </span>
    </span>
  );
}

/**
 * Shared paint for the rings, referenced from the stylesheet only by themes that want it (Tokyo Nights:
 * `stroke: url(#vmn-neon-ring)`). The colours are theme tokens; other themes never reference it.
 */
export function RingPaint() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: 'absolute' }}>
      <defs>
        <linearGradient id="vmn-neon-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--neon-a, var(--state-done))' }} />
          <stop offset="0.5" style={{ stopColor: 'var(--neon-c, var(--state-done))' }} />
          <stop offset="1" style={{ stopColor: 'var(--neon-b, var(--state-done))' }} />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** The Sections of a Run as tiles (22.2): icon, title, how far it is, a check when finished. */
export function SectionTiles(props: { run: RunDetail; onOpen: (sectionId: string) => void }) {
  const next = props.run.state === 'ACTIVE' ? nextOpenSection(props.run.sections, null) : undefined;
  return (
    <ul className="plain-list guide-tiles" aria-label={t('guide.sections')}>
      {props.run.sections.map((section) => {
        const done = resolvedCount(section.steps);
        const total = section.steps.length;
        const finished = total > 0 && done === total;
        return (
          <li key={section.id}>
            <button type="button" className="guide-tile" data-finished={finished} data-next={next?.id === section.id} onClick={() => props.onOpen(section.id)}>
              <span className="guide-tile-icon">
                <AppIcon name={sectionIcon(section)} decorative size="1.7em" />
              </span>
              <span className="guide-tile-text">
                <strong>{section.title}</strong>
              </span>
              <Ring done={done} total={total} size={40} label={t('guide.sectionRing', { title: section.title, done, total })} />
              {next?.id === section.id && <span className="next-chip guide-next">{t('step.next')}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Done, or the confirmation for a critical Step, as one large button. */
function MainAction(props: { step: RunStep; disabled: boolean; onDone: () => void }) {
  const { criticalConfirm } = usePreferences().preferences;
  if (props.step.critical) {
    return criticalConfirm === 'tap-confirm' ? (
      <TapToConfirm label={props.step.title} disabled={props.disabled} onConfirm={props.onDone} iconOnly />
    ) : (
      <HoldToConfirm label={props.step.title} disabled={props.disabled} onConfirm={props.onDone} />
    );
  }
  return (
    <button type="button" className="done-action guide-done" disabled={props.disabled} aria-label={t('step.doneName', { title: props.step.title })} title={t('guide.done')} onClick={props.onDone}>
      <UiIcon name="check" size={20} />
    </button>
  );
}


/**
 * One Section, one Step at a time (22.2). After a Step is resolved here, its saved status shows and the next
 * pending Step of the Section follows by itself; when none is left, the Section's finish screen appears.
 */
export function SectionGuide(props: {
  run: RunDetail;
  section: RunSection;
  workspaceId: string;
  offlineUserId: string | undefined;
  canExecute: boolean;
  busy: boolean;
  saving: ReadonlySet<string>;
  queued: ReadonlySet<string>;
  /** The Run has more than one Section (there is a Sections view to go back to). */
  hasOverview: boolean;
  /** Shown on the finish screen when nothing required is open any more (Complete / Abort). */
  finish: ReactNode;
  /** Nothing required is open: the Run can be completed. */
  canFinish: boolean;
  liveNotice: ReactNode;
  onStep: (step: RunStep, action: StepAction) => void;
  onBack: () => void;
  onOpenSection: (sectionId: string) => void;
  onList: () => void;
}) {
  const { section } = props;
  const steps = section.steps;
  const [index, setIndex] = useState(() => {
    const first = steps.findIndex((step) => step.state === 'PENDING');
    return first === -1 ? 0 : first;
  });
  const [transition, setTransition] = useState<{ stepId: string } | null>(null);
  const [finished, setFinished] = useState(false);
  const [asking, setAsking] = useState<StepState | null>(null);
  const [picker, setPicker] = useState<'steps' | 'sections' | null>(null);
  const pickerRef = useRef<HTMLDialogElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pickerTitleId = useId();
  useEffect(() => {
    if (picker !== null && !pickerRef.current?.open) {
      pickerRef.current?.showModal();
      pickerRef.current?.querySelector<HTMLButtonElement>('[aria-current]')?.focus();
    }
  }, [picker]);
  const latest = useRef(steps);
  useEffect(() => {
    latest.current = steps;
  }, [steps]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const cardRef = useRef<HTMLElement | null>(null);

  const step = steps[Math.min(index, steps.length - 1)];
  const position = Math.min(index, steps.length - 1);
  const done = resolvedCount(steps);
  const nextSection = nextOpenSection(props.run.sections, section.id);

  const go = (to: number) => {
    setAsking(null);
    setTransition(null);
    setIndex(to);
    // Keep the keyboard and screen-reader position on the new Step.
    window.requestAnimationFrame(() => cardRef.current?.focus({ preventScroll: true }));
  };

  /** Resolve the shown Step, wait for canonical state, then move on (to the next pending Step, or the Section's finish screen). */
  const act = (target: RunStep, action: StepAction) => {
    setAsking(null);
    props.onStep(target, action);
    if (action.to === 'PENDING') return;
    setTransition({ stepId: target.id });
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(
      () => {
        timer.current = null;
        setTransition(null);
        const current = latest.current;
        const from = current.findIndex((each) => each.id === target.id);
        if (current.find(each => each.id === target.id)?.state === 'PENDING') return;
        const next = nextPendingIndex(current, from === -1 ? 0 : from);
        if (next === -1) {
          setFinished(true);
        } else go(next);
      },
      450,
    );
  };

  const choose = (target: RunStep, to: StepState) => {
    if (policyFor(target, to) === 'DISABLED') act(target, { to });
    else setAsking(to);
  };

  const closePicker = () => {
    pickerRef.current?.close();
  };
  const menuItems: MoreMenuItem[] = [
    ...(steps.length > 0 ? [{ label: t('guide.steps'), onSelect: () => setPicker('steps') }] : []),
    { label: t('guide.sections'), onSelect: () => setPicker('sections') },
    { label: t('guide.procedureOverview'), onSelect: () => navigate(paths.procedure(props.workspaceId, props.run.procedureId)) },
    { label: t('guide.showList'), onSelect: props.onList },
    { label: t(props.hasOverview ? 'guide.runOverview' : 'guide.backToDashboard'), onSelect: props.onBack },
  ];
  if (!finished && steps.length > 0 && done === steps.length) {
    menuItems.splice(2, 0, { label: t('guide.finishSection'), onSelect: () => setFinished(true) });
  }
  const menuButton = (
    <div className="guide-menu" ref={menuRef}>
      <MoreMenu label={t('guide.moreActions')} items={menuItems} buttonText={<UiIcon name="more" size={20} />} />
    </div>
  );
  const navigationPicker = picker !== null && (
    <dialog ref={pickerRef} className="dialog guide-picker" aria-labelledby={pickerTitleId} onClose={() => {
      setPicker(null);
      menuRef.current?.querySelector<HTMLButtonElement>('.more-menu-button')?.focus();
    }}>
      <div className="stack">
        <h3 id={pickerTitleId}>{t(picker === 'steps' ? 'guide.steps' : 'guide.sections')}</h3>
        <ul className="plain-list">
          {picker === 'steps' ? steps.map((each, i) => (
            <li key={each.id}>
              <button type="button" aria-current={position === i ? 'step' : undefined} onClick={() => { closePicker(); setFinished(false); go(i); }}>
                <span>{i + 1}. {each.title}</span><StateBadge state={each.state} />
              </button>
            </li>
          )) : props.run.sections.map(each => (
            <li key={each.id}>
              <button type="button" aria-current={each.id === section.id ? 'location' : undefined} onClick={() => {
                closePicker();
                if (each.id !== section.id) props.onOpenSection(each.id);
              }}>
                <span>{each.title}</span><span>{resolvedCount(each.steps)}/{each.steps.length}</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={closePicker}>{t('common.cancel')}</button>
      </div>
    </dialog>
  );
  const header = (
    <div className="guide-head">
      <h2 className="guide-head-title">
        <AppIcon name={sectionIcon(section)} decorative />
        <strong>{section.title}</strong>
      </h2>
      <span className="guide-head-count" aria-hidden="true">
        {done}/{steps.length}
      </span>
    </div>
  );
  const bar = (
    <div
      className="progress guide-bar"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={steps.length}
      aria-valuenow={done}
      aria-label={t('run.progressLabel')}
      aria-valuetext={t('run.progress', { resolved: done, count: steps.length })}
    >
      <span style={{ width: `${steps.length === 0 ? 0 : Math.round((done / steps.length) * 100)}%` }} />
    </div>
  );

  if (step === undefined) {
    return (
      <section className="guide" aria-label={t('run.sectionLabel', { title: section.title })}>
        {header}
        <div className="card"><p className="muted">{t('guide.emptySection')}</p>{menuButton}{navigationPicker}</div>
      </section>
    );
  }

  if (finished && done === steps.length) {
    return (
      <section className="guide" aria-label={t('run.sectionLabel', { title: section.title })}>
        {header}
        {bar}
        <div className="card guide-finish" role="status">
          <Ring done={done} total={steps.length} size={96} />
          <h3>{nextSection === undefined && props.canFinish ? t('guide.allDone') : t('guide.sectionDone', { title: section.title })}</h3>
          {nextSection !== undefined ? (
            <button type="button" className="primary guide-big" onClick={() => props.onOpenSection(nextSection.id)}>
              <AppIcon name={sectionIcon(nextSection)} decorative /> {t('guide.nextSection', { title: nextSection.title })}
            </button>
          ) : (
            props.finish
          )}
          <div className="row guide-finish-more">
            <button type="button" className="quiet" onClick={() => { setFinished(false); go(0); }}>
              <UiIcon name="undo" /> {t('guide.review')}
            </button>
          </div>
          {menuButton}
          {navigationPicker}
        </div>
        {props.liveNotice}
      </section>
    );
  }

  const saving = props.saving.has(step.id);
  const busy = props.busy || saving;
  const transitioning = transition?.stepId === step.id;
  return (
    <section className="guide" aria-label={t('run.sectionLabel', { title: section.title })}>
      {header}
      {bar}
      <article ref={cardRef} tabIndex={-1} className="card guide-card" data-state={step.state} aria-labelledby={`guide-step-${step.id}`}>
        <p className="guide-count">{t('guide.stepOf', { number: position + 1, total: steps.length })}</p>
        <span className="guide-step-icon">
          <AppIcon name={step.icon ?? sectionIcon(section)} decorative size="2em" />
        </span>
        <h3 id={`guide-step-${step.id}`} className="guide-step-title">
          {step.title}
          <StepMarks required={step.required} critical={step.critical} />
        </h3>
        {step.state !== 'PENDING' && !transitioning && (
          <p className="guide-resolved">
            <StateBadge state={step.state} />
            {step.stateChange !== null && (
              <small className="muted">
                {t('step.by', { name: step.stateChange.by, time: formatWhen(step.stateChange.at) })}
                {step.stateChange.reason !== null && t('step.reason', { reason: step.stateChange.reason })}
              </small>
            )}
          </p>
        )}
        {props.queued.has(step.id) && <small className="muted">{t('offline.queuedStep')}</small>}
        {step.description !== '' && <p className="guide-description">{step.description}</p>}
        {step.image != null && <StepImage workspaceId={props.workspaceId} image={step.image} offlineUserId={props.offlineUserId} />}
        {transitioning && (
          <p className="muted" role="status">{step.state === 'PENDING' ? t('guide.saving') : t(`state.${step.state}`)}</p>
        )}
        <div className="guide-actions" role="group" aria-label={t('guide.stepActions')}>
          {asking !== null && <ReasonForm step={step} to={asking} deferLabel onCancel={() => setAsking(null)} onSubmit={(reason) => act(step, { to: asking, reason })} />}
          <div className="guide-action-strip">
            {props.canExecute && !transitioning && asking === null && (
              <div className="guide-primary-action">
                {step.state === 'PENDING'
                  ? <MainAction key={step.id} step={step} disabled={busy} onDone={() => act(step, { to: 'DONE' })} />
                  : <button type="button" className="quiet guide-undo" disabled={busy} aria-label={t('step.undo', { title: step.title })} title={t('step.undoShort')} onClick={() => act(step, { to: 'PENDING' })}>
                      <UiIcon name="undo" size={20} />
                    </button>}
              </div>
            )}
            <div className="guide-secondary">
              {props.canExecute && step.state === 'PENDING' && !transitioning && asking === null && (
                <>
                  <button type="button" aria-label={t('guide.later')} title={t('guide.later')} disabled={busy} onClick={() => choose(step, 'SKIPPED')}>
                    <UiIcon name="clock" size={20} />
                  </button>
                  <button type="button" aria-label={t('step.notApplicable')} title={t('step.notApplicable')} disabled={busy} onClick={() => choose(step, 'NOT_APPLICABLE')}>
                    <UiIcon name="notApplicable" size={20} />
                  </button>
                </>
              )}
              {menuButton}
            </div>
          </div>
          {navigationPicker}
        </div>
      </article>
      {props.liveNotice}
    </section>
  );
}
