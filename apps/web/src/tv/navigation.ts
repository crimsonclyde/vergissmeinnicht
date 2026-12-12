/** Spatial remote navigation. Text fields keep their editing keys. */
export function nextTarget(current: DOMRect, candidates: readonly DOMRect[], key: string): number {
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  const positive = key === 'ArrowRight' || key === 'ArrowDown';
  const x = current.x + current.width / 2; const y = current.y + current.height / 2;
  let best = -1; let score = Infinity;
  candidates.forEach((rect, index) => {
    const dx = rect.x + rect.width / 2 - x; const dy = rect.y + rect.height / 2 - y;
    const forward = horizontal ? dx : dy; const sideways = horizontal ? dy : dx;
    if ((positive ? forward : -forward) < 1) return;
    const distance = Math.abs(forward) + Math.abs(sideways) * 3;
    if (distance < score) { score = distance; best = index; }
  });
  return best;
}

export function remoteNavigation(event: KeyboardEvent): void {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  if (document.activeElement?.matches('textarea') || ['ArrowLeft', 'ArrowRight'].includes(event.key) && document.activeElement?.matches('input')) return;
  const scope = document.querySelector('dialog[open]') ?? document;
  const controls = Array.from(scope.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, select, summary, [tabindex="0"]')).filter(el => el.getClientRects().length > 0);
  const active = document.activeElement as HTMLElement | null;
  if (active === null || !controls.includes(active)) { controls[0]?.focus(); event.preventDefault(); return; }
  const others = controls.filter(el => el !== active);
  const next = nextTarget(active.getBoundingClientRect(), others.map(el => el.getBoundingClientRect()), event.key);
  if (next >= 0) { others[next]?.focus(); event.preventDefault(); }
}
