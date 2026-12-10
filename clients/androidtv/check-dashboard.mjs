import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const base = process.env.TV_TEST_ORIGIN ?? 'http://127.0.0.1:3000';
const output = new URL('../../.var/tv-checks/', import.meta.url).pathname;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath(), headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (!response.url().includes('/api/') && response.status() >= 400) errors.push(`Asset ${response.status()}: ${response.url()}`); });
  let requests = 0;
  await page.route('**/api/**', route => { requests++; return route.fulfill({ status: 500, json: { error: 'unexpected_demo_request' } }); });
  await page.goto(`${base}/tv.html?demo=1`);
  await expect(page.getByRole('heading', { name: 'What to do next' })).toBeVisible();
  expect(requests).toBe(0);
  await page.screenshot({ path: `${output}/dashboard-1080.png` });
  for (const [width, height] of [[1920, 1080], [1280, 720], [960, 540], [320, 740]]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width >= 960) expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('button', { name: '♨ Fireplace', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: '◈ Change scenery', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tv-dashboard')).toHaveClass(/tv-scene-1/);
  await page.getByRole('button', { name: '♨ Fireplace', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: `${output}/fireplace.png` });
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '♨ Fireplace', exact: true })).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: '♨ Fireplace', exact: true }).click();
  expect(await page.locator('.tv-flame').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  await page.keyboard.press('Escape');
  await page.clock.install();
  await page.getByRole('button', { name: 'Idle fireplace: off', exact: true }).click();
  await page.clock.fastForward(301_000);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.close();

  const live = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  live.on('pageerror', error => errors.push(error.message));
  const mutations = [];
  const workspaceReads = [];
  let denied = false; let tools = ['MOON']; let userId = 'demo-user';
  let memberships = ['garden', 'cabin'];
  const names = { garden: 'Garden', cabin: 'Cabin' };
  await live.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET') mutations.push(path);
    if (path.startsWith('/api/workspaces/')) workspaceReads.push(path);
    if (denied && path.startsWith('/api/workspaces/')) return route.fulfill({ status: 404, json: { error: 'workspace_not_found' } });
    let json;
    if (path === '/api/auth/session') json = { user: { id: userId, displayName: 'Demo', email: 'demo@example.invalid', serverAdmin: false } };
    else if (path === '/api/workspaces') json = { workspaces: memberships.map(id => ({ id, name: names[id], role: 'GUEST', tools })) };
    else if (path === '/api/workspaces/garden' || path === '/api/workspaces/cabin') {
      const id = path.split('/').at(-1);
      expect(memberships).toContain(id);
      json = { workspace: { id, name: names[id], role: 'GUEST' }, tools, capabilities: [] };
    }
    else if (path.endsWith('/moon')) { expect(tools).toContain('MOON'); json = { location: null }; }
    else if (path.endsWith('/home')) json = { overdue: [], today: [{ id: 'water', schedule: { title: '<script>unsafe</script>', timeZone: 'Europe/Rome' }, dueDate: '2026-12-09', time: null, responsible: null }], upcoming: [] };
    else if (path.endsWith('/forecast')) json = { forecast: null, reason: 'weather_off' };
    else throw new Error(`Unexpected request: ${path}`);
    await route.fulfill({ json });
  });
  await live.goto(`${base}/tv.html`);
  await live.getByRole('button', { name: 'Garden', exact: true }).click();
  await expect(live.getByText('<script>unsafe</script>', { exact: true })).toBeVisible();
  await live.reload();
  await expect(live.locator('.tv-workspace')).toHaveText('Garden');
  await live.getByRole('button', { name: 'Change Workspace' }).click();
  await live.getByRole('button', { name: 'Cabin', exact: true }).click();
  await live.reload();
  await expect(live.locator('.tv-workspace')).toHaveText('Cabin');
  await expect(live.getByText('<script>unsafe</script>', { exact: true })).toBeVisible();
  userId = 'second-user';
  const readCount = workspaceReads.length;
  await live.reload();
  await expect(live.getByRole('button', { name: 'Cabin', exact: true })).toBeVisible();
  expect(workspaceReads).toHaveLength(readCount);
  userId = 'demo-user';
  memberships = ['garden'];
  await live.reload();
  await expect(live.getByRole('button', { name: 'Garden', exact: true })).toBeVisible();
  await expect(live.getByRole('button', { name: 'Cabin', exact: true })).toHaveCount(0);
  expect(workspaceReads).toHaveLength(readCount);
  await live.getByRole('button', { name: 'Garden', exact: true }).click();
  await expect(live.locator('.tv-panel').nth(1).getByText('Set Workspace location')).toHaveCount(3);
  await live.getByRole('button', { name: 'Load weather', exact: true }).click();
  await expect(live.getByText('Forecast unavailable: weather off')).toBeVisible();
  tools = [];
  await live.getByRole('button', { name: '↻ Refresh', exact: true }).click();
  await expect(live.getByText('02 / ABOVE', { exact: true })).toHaveCount(0);
  denied = true;
  await live.getByRole('button', { name: '↻ Refresh', exact: true }).click();
  await expect(live.getByText('<script>unsafe</script>', { exact: true })).toHaveCount(0);
  await expect(live.getByText('Unable to refresh.', { exact: false }).first()).toBeVisible();
  expect(mutations).toEqual([]);
  expect(errors).toEqual([]);
  console.log('Passed: demo isolation, TV/phone layouts, remote focus, fireplace, live reads, Workspace restore/account isolation/revocation, escaped content, weather-off and Moon gate.');
} finally { await browser.close(); }
/* global document, innerWidth, innerHeight, getComputedStyle */
