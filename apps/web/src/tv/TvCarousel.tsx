import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export function TvCarousel<Id extends string>({ sections, label, initialId, onSelect }: {
  sections: readonly { id: Id; label: string; content: ReactNode }[];
  label: string;
  initialId: Id;
  onSelect?: (id: Id) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLElement>(null);
  const [slide, setSlide] = useState<{ id: Id; leaving?: Id; direction: 1 | -1 }>({ id: initialId, direction: 1 });
  const active = sections.find(({ id }) => id === slide.id) ?? sections[0];
  const leaving = sections.find(({ id }) => id === slide.leaving && id !== active?.id);
  const select = useCallback((id: Id, direction: 1 | -1) => {
    if (!active || active.id === id) return;
    setSlide({ id, leaving: active.id, direction });
    onSelect?.(id);
  }, [active, onSelect]);

  const rotate = useCallback((direction: 1 | -1) => {
    if (!active || sections.length < 2) return;
    const index = sections.indexOf(active);
    const next = sections[(index + direction + sections.length) % sections.length];
    if (next) select(next.id, direction);
  }, [active, sections, select]);

  useEffect(() => {
    function channel(event: globalThis.KeyboardEvent) {
      if (!['ChannelUp', 'ChannelDown', 'PageUp', 'PageDown'].includes(event.key)) return;
      event.preventDefault();
      if (event.repeat) return;
      const focused = document.activeElement;
      if (viewport.current?.contains(focused) || controls.current?.contains(focused)) viewport.current?.focus({ preventScroll: true });
      rotate(event.key === 'ChannelUp' || event.key === 'PageDown' ? 1 : -1);
    }
    window.addEventListener('keydown', channel, true);
    return () => window.removeEventListener('keydown', channel, true);
  }, [rotate]);

  function arrow(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) rotate(event.key === 'ArrowRight' ? 1 : -1);
  }

  return <div className="tv-carousel" data-direction={slide.direction === 1 ? 'forward' : 'backward'}>
    {sections.length > 1 && <nav className="tv-carousel-controls" ref={controls} aria-label={label} aria-description="Use Channel Up and Down to change cards">
      <span className="tv-channel-hint tv-carousel-channel" aria-hidden="true"><span className="tv-channel-arrow">‹</span>CH−</span>
      <div className="tv-carousel-tabs">
        {sections.map(({ id, label }, index) => <button key={id} type="button" aria-current={id === active?.id ? 'true' : undefined}
          onClick={() => {
            if (active) select(id, index > sections.indexOf(active) ? 1 : -1);
          }}>{label}</button>)}
      </div>
      <span className="tv-channel-hint tv-carousel-channel" aria-hidden="true">CH+<span className="tv-channel-arrow">›</span></span>
    </nav>}
    <span className="visually-hidden" aria-live="polite">{active?.label}</span>
    <div className="tv-carousel-window" ref={viewport} tabIndex={0} role="region" aria-label={active?.label ?? label} onKeyDown={arrow}>
      {leaving && <div key={leaving.id} className="tv-carousel-leaving" inert aria-hidden="true">{leaving.content}</div>}
      {active && <div key={active.id} className="tv-carousel-slide" data-animated={leaving ? 'true' : undefined}
        onAnimationEnd={event => {
          if (event.target === event.currentTarget) setSlide(current => current.id === active.id && current.leaving
            ? { id: current.id, direction: current.direction } : current);
        }}>{active.content}</div>}
    </div>
  </div>;
}
