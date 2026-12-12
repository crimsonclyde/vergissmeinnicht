const dashboardToken = new URLSearchParams((globalThis.location?.hash ?? '').slice(1)).get('ambient');

export const nativeDashboard = /^[0-9a-f-]{36}$/.test(dashboardToken ?? '') &&
  new URLSearchParams(globalThis.location?.search).get('native') === '1';

export function tvResource(feature: 'ambient' | 'apps' | 'settings', path: string, values: Record<string, string> = {}) {
  const params = new URLSearchParams({ token: dashboardToken ?? '', ...values });
  return `/tv-${feature}/${path}?${params}`;
}

export function tvAction(feature: 'ambient' | 'apps' | 'settings', action: string, values: Record<string, string> = {}) {
  if (nativeDashboard) location.assign(tvResource(feature, 'action', { action, ...values }));
}
