import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { checkAmbient } from './check-ambient.mjs';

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
  const channel = page.getByRole('note', { name: 'Use Channel Up and Down to change pages' });
  await expect(channel).toBeVisible();
  await expect(channel.getByRole('button')).toHaveCount(0);
  await expect(channel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(channel).toHaveCSS('flex-direction', 'column');
  await expect(channel).toHaveCSS('color', 'rgba(156, 163, 174, 0.67)');
  await expect(page.locator('.tv-brand .brand-accent')).toHaveText(['V', 'M', 'N']);
  const menu = page.getByRole('navigation', { name: 'TV pages' });
  await expect(menu.getByRole('button').last()).toHaveAccessibleName('Settings');
  await expect(menu.locator('button svg')).toHaveCount(4);
  await expect(menu).toHaveText('');
  await page.screenshot({ path: `${output}/dashboard-1080.png` });
  for (const [width, height] of [[1920, 1080], [1280, 720], [960, 540], [320, 740]]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width >= 960) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
      await expect(channel).toBeVisible();
      const rail = await channel.boundingBox();
      const panels = await page.locator('.tv-panels').boundingBox();
      expect(rail?.x).toBeGreaterThan((panels?.x ?? 0) + (panels?.width ?? 0));
    } else await expect(channel).toBeHidden();
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('button', { name: 'Home', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Apps', exact: true })).toBeFocused();
  await page.keyboard.press('PageUp');
  await expect(page.getByRole('heading', { name: 'Ambient', exact: true })).toBeVisible();
  await page.keyboard.press('PageUp');
  await expect(page.getByRole('heading', { name: 'Apps', exact: true })).toBeVisible();
  await page.keyboard.press('PageDown');
  await expect(page.getByRole('heading', { name: 'Ambient', exact: true })).toBeVisible();
  await page.keyboard.press('PageDown');
  await expect(page.getByRole('heading', { name: 'What to do next' })).toBeVisible();
  await page.setViewportSize({ width: 960, height: 540 });
  const clockTile = page.getByRole('button', { name: 'Clock tools', exact: true });
  await clockTile.focus();
  await page.keyboard.press('Enter');
  const clockTools = page.getByRole('dialog', { name: 'Clock tools' });
  await expect(clockTools.getByRole('button', { name: 'Clock', exact: true })).toBeFocused();
  const clockPane = clockTools.locator('.tv-tool-pane');
  const clockViewport = clockTools.locator('.tv-carousel-window');
  const clockOverflow = () => clockPane.evaluate(element => element.scrollHeight - element.clientHeight);
  await expect.poll(clockOverflow).toBeLessThan(2);
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: 'ChannelUp' })));
  await expect(clockTools.getByRole('button', { name: 'Stopwatch' })).toHaveAttribute('aria-current', 'true');
  await expect(clockViewport).toBeFocused();
  await expect(clockViewport).toHaveCSS('outline-style', 'none');
  await clockTools.getByRole('button', { name: 'Start', exact: true }).click();
  await clockTools.getByRole('button', { name: 'Record lap' }).click();
  await expect(clockTools.getByText('Lap 1', { exact: true })).toBeVisible();
  await page.keyboard.press('PageDown');
  await expect(clockTools.getByRole('button', { name: 'Timer', exact: true })).toHaveAttribute('aria-current', 'true');
  await expect.poll(clockOverflow).toBeLessThan(2);
  await expect(clockTools.getByRole('spinbutton')).toBeInViewport({ ratio: 1 });
  await expect(clockTools.getByRole('button', { name: 'Start', exact: true })).toBeInViewport({ ratio: 1 });
  await clockTools.getByRole('button', { name: /^5\s*min$/ }).click();
  await expect(clockTools.locator('.tv-carousel-slide .clock-time')).toHaveText('05:00');
  await clockTools.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(clockTools.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: 'ChannelDown' })));
  await expect(clockTools.locator('.tv-carousel')).toHaveAttribute('data-direction', 'backward');
  await expect(clockTools.getByText('Lap 1', { exact: true })).toBeVisible();
  await expect(clockTools.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(clockTools).toHaveCount(0);
  await expect(clockTile).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(clockTools.getByRole('button', { name: 'Stopwatch' })).toHaveAttribute('aria-current', 'true');
  await expect(clockTools.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await clockTools.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.keyboard.press('PageDown');
  await expect(clockTools.getByRole('button', { name: 'Timer', exact: true })).toHaveAttribute('aria-current', 'true');
  await expect(clockTools.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await clockTools.getByRole('button', { name: 'Back to Home' }).click();
  await expect(clockTile).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 720 });
  const celestialButton = page.getByRole('button', { name: 'Sun and Moon' });
  const skyCard = page.getByRole('region', { name: 'Moon', exact: true });
  await expect(skyCard.locator('.celestial-instrument')).toBeVisible();
  await expect(skyCard.getByText('Moonrise')).toHaveCount(0);
  await expect(skyCard.locator('.celestial-footer')).toHaveCount(0);
  await celestialButton.click();
  const sky = page.getByRole('dialog', { name: 'Sun and Moon' });
  await expect(sky.getByText('Sunrise')).toBeVisible();
  await expect(sky.getByText('Sunset')).toBeVisible();
  await expect(sky.getByText('Moonrise')).toBeVisible();
  await expect(sky.getByText('Moonset')).toBeVisible();
  await expect(sky.getByText(/next full moon/i)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(celestialButton).toBeFocused();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Change scenery', exact: true }).click();
  await expect(page.locator('.tv-dashboard')).toHaveClass(/tv-scene-1/);
  const idleDelay = page.getByRole('group', { name: 'Start after' });
  await expect(idleDelay.getByRole('button', { name: 'Never', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Preview active scene' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(idleDelay.locator('button:focus')).toHaveCount(1);
  await idleDelay.getByRole('button', { name: '1 min', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(idleDelay.getByRole('button', { name: '5 min', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(idleDelay.getByRole('button', { name: '5 min', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const topAmbient = page.getByRole('navigation', { name: 'TV pages' }).getByRole('button', { name: 'Ambient', exact: true });
  const playAmbient = page.getByRole('button', { name: 'Play ambient scene' });
  await expect(page.locator('.tv-dock').getByRole('button', { name: 'Ambient', exact: true })).toHaveCount(0);
  await topAmbient.click();
  await playAmbient.click();
  await expect(page.getByRole('dialog', { name: 'Fireplace screensaver' })).toBeVisible();
  await expect.poll(() => page.locator('video').evaluate(video => video.readyState)).toBeGreaterThan(1);
  await page.screenshot({ path: `${output}/fireplace.png` });
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(playAmbient).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await playAmbient.click();
  await expect(page.locator('.tv-saver video')).toHaveCount(0);
  await expect(page.locator('.tv-saver img')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.clock.install();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.clock.fastForward(301_000);
  await expect(page.getByRole('dialog', { name: 'Fireplace screensaver' })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(requests).toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('dialog', { name: 'TV settings' }).getByRole('button', { name: 'Choose a scene', exact: true }).click();
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  const discovery = page.getByLabel('Discover scenes', { exact: true });
  await expect(discovery.getByRole('button')).toHaveCount(7);
  await discovery.getByRole('button', { name: 'Ligurian Mist' }).click();
  const sample = page.getByRole('region', { name: 'Ligurian Mist' });
  await sample.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Ligurian Mist screensaver' })).toBeVisible();
  await expect.poll(() => page.locator('video').evaluate(video => video.readyState)).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await sample.getByRole('button', { name: 'Activate', exact: true }).click();
  await expect(discovery.getByRole('button', { name: 'Ligurian Mist Active' })).toBeVisible();
  await page.reload();
  await topAmbient.click();
  await playAmbient.click();
  await expect(page.getByRole('dialog', { name: 'Ligurian Mist screensaver' })).toBeVisible();
  await page.keyboard.press('Escape');
  const gallery = page.getByRole('group', { name: 'Available scenes' });
  for (const title of ['Polar Lights', 'Forest Sunbeams', 'Turquoise Coast', 'Alpine Cloud Sea']) {
    await expect(gallery.getByRole('button', { name: `${title} Video` })).toBeAttached();
  }
  await gallery.getByRole('button', { name: 'Polar Lights Video' }).click();
  await playAmbient.click();
  const polar = page.getByRole('dialog', { name: 'Polar Lights screensaver' });
  await expect(polar.locator('video')).toHaveAttribute('src', '/tv-media/polar-lights.mp4');
  await expect.poll(() => polar.locator('video').evaluate(video => video.readyState)).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await gallery.getByRole('button', { name: 'Still images Slideshow' }).click();
  await playAmbient.click();
  const slides = page.getByRole('dialog', { name: 'Still images screensaver' });
  await expect(slides.locator('video')).toHaveCount(0);
  await expect(slides.locator('img')).toHaveAttribute('src', '/tv-media/polar-lights.webp');
  await page.clock.fastForward(30_100);
  await expect(slides.locator('img')).toHaveAttribute('src', '/tv-media/forest-sunbeams.webp');
  expect(requests).toBe(0);
  await page.close();

  await checkAmbient(browser, base, output, errors);

  const live = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  live.on('pageerror', error => errors.push(error.message));
  const mutations = [];
  const workspaceReads = [];
  let denied = false; let tools = ['MOON', 'GAZETTE', 'CALENDAR', 'REMINDERS']; let userId = 'demo-user';
  let unreachable = true;
  let internetOff = false;
  let weatherReads = 0;
  let holdBoot;
  let snapshotHeld = false;
  let degreesUnit = 'C';
  let reportOnlineWeather = false;
  const forecastDays = [0, 1, 2].map(offset => ({
    date: new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10), min: 2, max: 11, condition: 'CLOUDY',
  }));
  let memberships = ['garden', 'cabin'];
  const names = { garden: 'Garden', cabin: 'Cabin' };
  await live.route('**/tv-public-weather?**', async route => {
    weatherReads++;
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    expect(query.get('latitude')).toBe('44.01');
    expect(query.get('longitude')).toBe('7.77');
    expect(await request.headerValue('cookie')).toBeNull();
    expect(await request.headerValue('referer')).toBeNull();
    if (internetOff) return route.abort('connectionfailed');
    return route.fulfill({ json: { current: { temperature_2m: 14.4, weather_code: 3 },
      daily: { time: forecastDays.map(day => day.date), temperature_2m_min: [2, 2, 2], temperature_2m_max: [14, 14, 14], weather_code: [3, 3, 3] } }, headers: { 'access-control-allow-origin': '*' } });
  });
  await live.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET') mutations.push(path);
    if (path.startsWith('/api/workspaces/')) workspaceReads.push(path);
    if (denied && path.startsWith('/api/workspaces/')) return route.fulfill({ status: 404, json: { error: 'workspace_not_found' } });
    let json;
    const user = { id: userId, displayName: 'Demo', email: 'demo@example.invalid', serverAdmin: false };
    if (path === '/api/auth/sign-in') {
      expect(request.postDataJSON()).toEqual({ email: 'demo@example.invalid', password: 'fictional test password' });
      return route.fulfill({ json: { user }, headers: { 'set-cookie': 'tv-check-session=mock; Path=/; HttpOnly; SameSite=Strict; Max-Age=600' } });
    }
    if (path === '/api/auth/tv-pairing/status') return route.fulfill({ status: 404, json: { error: 'not_found' } });
    if (path === '/api/auth/session') {
      if (unreachable) return route.abort('connectionfailed');
      if (!(await request.headerValue('cookie'))?.includes('tv-check-session=mock')) {
        return route.fulfill({ status: 401, json: { error: 'unauthenticated' } });
      }
      json = { user };
    }
    else if (path === '/api/workspaces') json = { workspaces: memberships.map(id => ({ id, name: names[id], role: 'GUEST', tools })) };
    else if (path === '/api/workspaces/garden' || path === '/api/workspaces/cabin') {
      const id = path.split('/').at(-1);
      expect(memberships).toContain(id);
      json = { workspace: { id, name: names[id], role: 'GUEST' }, tools, capabilities: [] };
    }
    else if (path.endsWith('/moon')) { expect(tools).toContain('MOON'); json = { location: { name: 'Triora', latitude: 44.013, longitude: 7.774, elevation: 650, timeZone: 'Europe/Rome' } }; }
    else if (path.endsWith('/home')) {
      if (holdBoot) {
        snapshotHeld = true;
        await holdBoot;
      }
      json = { overdue: [], today: [{ id: 'water', schedule: { title: '<script>unsafe</script>', timeZone: 'Europe/Rome', kind: 'PROCEDURE' }, dueDate: '2026-12-09', time: null, responsible: null }], upcoming: [
        { id: 'reminder', schedule: { title: 'Water the herbs', timeZone: 'Europe/Rome', kind: 'REMINDER' }, dueDate: '2026-12-12', time: '09:00', responsible: null },
      ], recentlyDone: [] };
    }
    else if (path.endsWith('/gazette/today')) json = { preview: { date: '2026-12-09' } };
    else if (path.endsWith('/gazette/editions/2026-12-09')) json = { edition: { date: '2026-12-09', state: 'PUBLISHED', content: { title: 'The Daily Planet · Wednesday, 9 December', greeting: 'A new day in the valley', sections: [
      { type: 'weather', summary: 'Snow in the valleys', locations: [{ name: 'Triora', warnings: [], days: [{ date: '2026-12-09', low: -2, high: 5, condition: 'SNOW' }] }] },
      { type: 'articles', items: [{ id: 'one', title: 'A new walking trail', source: 'Local press', summary: 'A short trail opened this week. '.repeat(64) },
      { id: 'two', title: 'Morning fog', source: 'Local press', summary: 'The valley woke up under a grey sky.' },
      { id: 'three', title: 'The old station', source: 'Local press', summary: 'The station reopened its waiting room.' },
      { id: 'four', title: 'Avian visitors', source: 'Local press', summary: 'Migrating birds stopped at the lake.' }] }] } } };
    else if (path.endsWith('/calendar')) {
      const from = new URL(request.url()).searchParams.get('from');
      json = { from, occurrences: [], projected: [{ schedule: { id: 'projected', title: 'Walk in the valley' }, dueDate: from }], truncated: false };
    }
    else if (path.endsWith('/forecast')) json = reportOnlineWeather ? {
      forecast: { current: { temperature: 1, condition: 'CLOUDY' }, provider: 'OPEN_METEO', days: forecastDays },
      showTomorrow: true, history: [], fellBackFrom: null,
      location: { name: 'Triora', timeZone: 'Europe/Rome' }, fetchedAt: new Date().toISOString(), unit: degreesUnit, stale: false,
    } : { forecast: null, reason: 'weather_off' };
    else throw new Error(`Unexpected request: ${path}`);
    await route.fulfill({ json });
  });
  await live.goto(`${base}/tv.html`);
  await expect(live.locator('.tv-agenda').getByRole('status')).toHaveText('Offline mode');
  await expect(live.getByRole('region', { name: 'Clock' })).toBeVisible();
  await expect(live.getByRole('region', { name: 'Moon' })).toBeVisible();
  expect(weatherReads).toBe(0);
  await expect(live.getByLabel('Password')).toHaveCount(0);
  unreachable = false;
  await live.getByRole('button', { name: 'Retry VMN', exact: true }).click();
  await live.getByLabel('Email').fill('demo@example.invalid');
  await live.getByLabel('Password').fill('fictional test password');
  await live.getByRole('button', { name: 'Sign in', exact: true }).click();
  const picker = live.getByRole('region', { name: 'Connect to VMN' });
  const gardenChoice = picker.getByRole('button', { name: 'Garden', exact: true });
  const cabinChoice = picker.getByRole('button', { name: 'Cabin', exact: true });
  const liveChannel = live.getByRole('note', { name: 'Use Channel Up and Down to change pages' });
  await expect(gardenChoice).toBeVisible();
  for (const [width, height] of [[1920, 1080], [1280, 720], [960, 540]]) {
    await live.setViewportSize({ width, height });
    const panel = await picker.boundingBox();
    const channel = await liveChannel.boundingBox();
    const first = await gardenChoice.boundingBox();
    const second = await cabinChoice.boundingBox();
    expect(second.x - first.x - first.width).toBeGreaterThanOrEqual(20);
    expect(channel.x - panel.x - panel.width).toBeGreaterThanOrEqual(12);
  }
  await live.setViewportSize({ width: 1280, height: 720 });
  await gardenChoice.focus();
  await live.keyboard.press('ArrowRight');
  await expect(cabinChoice).toBeFocused();
  await live.keyboard.press('ArrowLeft');
  await expect(gardenChoice).toBeFocused();
  await live.keyboard.press('Enter');
  await expect(live.getByText('<script>unsafe</script>', { exact: true })).toBeVisible();
  await live.evaluate(() => {
    localStorage.setItem('vmn.tv.last-appearance', JSON.stringify({ theme: 'horizon', scene: 1 }));
    localStorage.setItem('vmn.tv.appearance.demo-user.garden', JSON.stringify({ theme: 'space-guide', scene: 1 }));
  });
  const bootGate = Promise.withResolvers();
  holdBoot = bootGate.promise;
  reportOnlineWeather = true;
  await live.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => snapshotHeld).toBe(true);
  await expect(live.locator('#tv-boot img')).toBeVisible();
  await expect(live.locator('.tv-dashboard')).toHaveCount(0);
  holdBoot = undefined;
  bootGate.resolve();
  await expect(live.locator('.tv-dock small')).toHaveText('Garden');
  await expect(live.locator('#tv-boot')).toHaveCount(0);
  const dashboard = live.locator('.tv-dashboard');
  const weather = live.getByRole('region', { name: 'Weather' });
  await expect(dashboard).toHaveClass(/tv-theme-space-guide/);
  expect(await dashboard.evaluate(element => globalThis.getComputedStyle(element).backgroundImage)).toMatch(/space-.+\.webp/);
  await expect(weather.locator('.tv-reading')).toHaveText('1°C');
  await expect.poll(() => weather.locator('.instrument-picture-weather img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  const galactic = live.locator('.tv-galactic-panels');
  const clock = galactic.getByRole('region', { name: 'Clock' });
  await expect(galactic.locator('.tv-panel')).toHaveCount(4);
  const fullMenu = live.getByRole('navigation', { name: 'TV pages' });
  await expect(fullMenu.locator('button svg')).toHaveCount(6);
  await expect(fullMenu.getByRole('button').nth(4)).toHaveAccessibleName('Ambient');
  await expect(fullMenu.getByRole('button').nth(5)).toHaveAccessibleName('Settings');
  await expect(clock.getByRole('heading', { level: 1 })).toHaveText(/\d{1,2}:\d{2}/);
  await expect(clock.locator('.instrument-picture-clock img')).toBeVisible();
  await expect(galactic.locator('.celestial-art')).toBeVisible();
  const sunEvents = await galactic.locator('.celestial-sun .celestial-event').evaluateAll(events => events.map(event => {
    const label = event.querySelector('dt').getBoundingClientRect();
    const time = event.querySelector('dd').getBoundingClientRect();
    return { labelY: label.y + label.height / 2, timeY: time.y + time.height / 2, separate: label.right <= time.left };
  }));
  expect(sunEvents).toHaveLength(2);
  for (const event of sunEvents) {
    expect(Math.abs(event.labelY - event.timeY)).toBeLessThan(3);
    expect(event.separate).toBe(true);
  }
  await expect(galactic.locator('.tv-galactic-agenda-art')).toBeVisible();
  for (const [width, height] of [[1280, 720], [960, 540]]) {
    await live.setViewportSize({ width, height });
    const first = await clock.boundingBox();
    const moon = await galactic.getByRole('region', { name: 'Moon' }).boundingBox();
    expect(moon.y).toBeGreaterThan(first.y + first.height);
    expect(moon.height).toBeCloseTo(first.height, 0);
    const header = await live.locator('.tv-header').boundingBox();
    expect(first.y - header.y - header.height).toBeGreaterThan(30);
    expect(moon.y + moon.height).toBeLessThan(height);
  }
  await live.setViewportSize({ width: 1280, height: 720 });
  await live.screenshot({ path: `${output}/galactic-weather.png` });
  degreesUnit = 'F';
  await live.reload();
  await expect(weather.locator('.tv-reading')).toHaveText('34°F');
  const forecastButton = live.getByRole('button', { name: 'Weather forecast', exact: true });
  const forecast = live.getByRole('dialog', { name: 'Weather forecast' });
  await forecastButton.click();
  await expect(forecast.locator('.weather-temperature')).toHaveText('34°F');
  expect(await forecast.evaluate(element => globalThis.getComputedStyle(element).backgroundImage)).toMatch(/space-.+\.webp/);
  const expandedPaint = await forecast.locator('.tv-tool-frame').evaluate(element => globalThis.getComputedStyle(element).backgroundImage);
  expect(expandedPaint).toBe(await weather.evaluate(element => globalThis.getComputedStyle(element).backgroundImage));
  await live.evaluate(() => globalThis.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: 'ChannelUp' })));
  await expect(forecast.getByRole('heading', { name: 'Next days' })).toBeVisible();
  await expect(forecast.locator('.tv-carousel')).toHaveAttribute('data-direction', 'forward');
  await live.evaluate(() => globalThis.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: 'ChannelDown' })));
  await expect(forecast.locator('.tv-carousel-window')).toHaveAttribute('aria-label', 'Now');
  await expect(forecast.locator('.tv-carousel')).toHaveAttribute('data-direction', 'backward');
  await live.keyboard.press('Escape');
  await expect(forecastButton).toBeFocused();
  const remindersButton = live.getByRole('button', { name: 'Reminders', exact: true });
  const reminders = live.getByRole('dialog', { name: 'Reminders' });
  await remindersButton.focus();
  await live.keyboard.press('Enter');
  await expect(reminders.getByText('Water the herbs')).toBeVisible();
  await expect(reminders.locator('time')).toHaveAttribute('datetime', '2026-12-12');
  await expect.poll(() => reminders.locator('.tv-reminders-art img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect(reminders.getByText('<script>unsafe</script>', { exact: true })).toHaveCount(0);
  await live.keyboard.press('Escape');
  await expect(remindersButton).toBeFocused();
  reportOnlineWeather = false;
  await expect(live.getByLabel('Password')).toHaveCount(0);
  await live.keyboard.press('PageDown');
  const summary = live.getByRole('button', { name: /Read The Daily Planet/ });
  await expect(summary.getByText('A new walking trail', { exact: true })).toBeVisible();
  await expect(summary.getByText('Snow in the valleys')).toBeVisible();
  await expect(summary.getByText('High 5°C', { exact: false })).toBeVisible();
  await expect(summary.locator('.tv-paper-masthead')).toHaveCount(1);
  const initial = summary.locator('.tv-paper-initial');
  await expect(initial).toHaveText('T');
  await expect(initial).toHaveCSS('font-family', /UnifrakturMaguntia/);
  const loadedInitial = await initial.evaluate(async () => {
    const faces = await globalThis.document.fonts.load('400 64px UnifrakturMaguntia', 'T');
    return faces.some(face => face.status === 'loaded' && face.family.includes('UnifrakturMaguntia'));
  });
  expect(loadedInitial).toBe(true);
  await expect(summary.locator('.tv-edition-title')).toHaveCount(0);
  await expect(live.locator('.tv-planet .tv-feature-heading')).toHaveCount(0);
  await live.screenshot({ path: `${output}/daily-planet-front.png` });
  await expect(live.getByRole('navigation', { name: 'TV pages' }).getByRole('button', { name: 'News', exact: true })).toBeFocused();
  await live.keyboard.press('ArrowDown');
  await expect(summary).toBeFocused();
  await live.keyboard.press('Enter');
  const reader = live.getByRole('dialog', { name: 'The Daily Planet reader' });
  await expect(reader).toBeVisible();
  await expect(reader.locator('.tv-paper-masthead')).toHaveCount(1);
  await expect(reader.locator('.tv-paper-initial')).toHaveCSS('font-family', /UnifrakturMaguntia/);
  await expect(reader.getByText('Snow in the valleys')).toBeVisible();
  const editionReader = reader.getByRole('region', { name: 'Edition' });
  await expect(editionReader).toBeFocused();
  const readerBounds = await reader.boundingBox();
  expect(readerBounds).toMatchObject({ x: 0, y: 0, width: 1280, height: 720 });
  await expect(reader.getByRole('heading', { name: 'Avian visitors' })).toBeAttached();
  await live.keyboard.press('ArrowDown');
  await expect.poll(() => editionReader.evaluate(pane => pane.scrollTop)).toBeGreaterThan(0);
  await live.keyboard.press('ArrowUp');
  await expect.poll(() => editionReader.evaluate(pane => pane.scrollTop)).toBe(0);
  expect(await live.evaluate(() => globalThis.scrollY)).toBe(0);
  await live.screenshot({ path: `${output}/daily-planet.png` });
  await live.keyboard.press('Escape');
  await expect(reader).toHaveCount(0);
  await expect(summary).toBeFocused();
  await live.keyboard.press('PageDown');
  await expect(live.getByText('Walk in the valley', { exact: true })).toBeVisible();
  await live.screenshot({ path: `${output}/calendar.png` });
  await live.keyboard.press('PageDown');
  await expect(live.getByRole('heading', { name: 'Apps', exact: true })).toBeVisible();
  await live.keyboard.press('PageDown');
  await expect(live.getByRole('heading', { name: 'Ambient', exact: true })).toBeVisible();
  await live.keyboard.press('PageDown');
  await expect(live.getByRole('heading', { name: 'What to do next' })).toBeVisible();
  await live.getByRole('button', { name: 'Settings', exact: true }).click();
  await live.getByRole('button', { name: 'Tokyo Nights', exact: true }).click();
  await expect(live.locator('.tv-dashboard')).toHaveClass(/tv-theme-tokyo-nights/);
  await live.getByRole('button', { name: 'Change Workspace' }).click();
  await live.getByRole('button', { name: 'Cabin', exact: true }).click();
  await expect(live.locator('.tv-dock small')).toHaveText('Cabin');
  await live.reload();
  await expect(live.locator('.tv-dock small')).toHaveText('Cabin');
  await expect(live.getByText('<script>unsafe</script>', { exact: true })).toBeVisible();
  await expect(live.locator('.tv-dashboard')).toHaveClass(/tv-theme-horizon/);
  unreachable = true;
  await live.reload();
  await expect(live.locator('.tv-agenda').getByRole('status')).toHaveText('Offline mode');
  await expect(live.getByRole('button', { name: 'Calendar' })).toHaveCount(0);
  await expect(live.getByRole('button', { name: 'News', exact: true })).toHaveCount(0);
  await live.keyboard.press('PageDown');
  await expect(live.getByRole('heading', { name: 'Apps', exact: true })).toBeVisible();
  await live.keyboard.press('PageUp');
  await expect(live.getByRole('heading', { name: 'What to do next' })).toBeVisible();
  await expect(live.getByText('<script>unsafe</script>', { exact: true })).toHaveCount(0);
  await expect(live.getByText('14°C', { exact: true })).toBeVisible();
  await live.screenshot({ path: `${output}/offline.png` });
  await forecastButton.click();
  await expect(forecast.getByRole('button', { name: /channel up|channel down/i })).toHaveCount(0);
  await live.keyboard.press('PageDown');
  await expect(forecast.getByRole('heading', { name: 'Next days' })).toBeVisible();
  await live.keyboard.press('Escape');
  await expect(forecastButton).toBeFocused();
  await remindersButton.click();
  await expect(reminders.getByRole('status')).toHaveText('Connect a Workspace to see your reminders.');
  await expect(reminders.getByText('Water the herbs')).toHaveCount(0);
  await live.keyboard.press('Escape');
  internetOff = true;
  await live.reload();
  await expect(live.getByText('14°C', { exact: true })).toBeVisible();
  unreachable = false;
  await live.getByRole('button', { name: 'Retry VMN' }).click();
  await expect(live.locator('.tv-dock small')).toHaveText('Cabin');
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
  await expect(live.locator('.tv-dashboard')).toHaveClass(/tv-theme-tokyo-nights/);
  await expect(live.getByRole('region', { name: 'Moon' }).getByText('Sunrise')).toBeVisible();
  await expect(live.getByText('Forecast unavailable: weather off')).toBeVisible();
  tools = [];
  await live.getByRole('button', { name: 'Settings', exact: true }).click();
  await live.getByRole('button', { name: 'Refresh', exact: true }).click();
  await live.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(live.getByRole('region', { name: 'Moon' })).toHaveCount(0);
  await remindersButton.click();
  await expect(reminders.getByRole('status')).toHaveText('Reminders are disabled in this Workspace.');
  await expect(reminders.getByText('Water the herbs')).toHaveCount(0);
  await live.keyboard.press('Escape');
  denied = true;
  await live.getByRole('button', { name: 'Settings', exact: true }).click();
  await live.getByRole('button', { name: 'Refresh', exact: true }).click();
  await live.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(live.getByText('<script>unsafe</script>', { exact: true })).toHaveCount(0);
  await expect(live.getByRole('heading', { name: 'Choose a Workspace' })).toBeVisible();
  expect(mutations).toEqual(['/api/auth/sign-in']);
  await live.close();

  const linked = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  linked.on('pageerror', error => errors.push(error.message));
  let approved = false;
  let polls = 0;
  const deviceCode = 'X'.repeat(43);
  const user = { id: 'paired-user', displayName: 'Demo', email: 'demo@example.invalid', serverAdmin: false };
  await linked.route('**/api/**', async route => {
    const request = route.request();
    switch (new URL(request.url()).pathname) {
      case '/api/auth/session': return route.fulfill((await request.headerValue('cookie'))?.includes('tv-linked=mock')
        ? { json: { user } } : { status: 401, json: { error: 'unauthenticated' } });
      case '/api/auth/tv-pairing/status': return route.fulfill({ json: { available: true } });
      case '/api/auth/tv-pairing/start': return route.fulfill({ status: 201, json: { userCode: 'J6CP-W3ZM', deviceCode, expiresInSeconds: 300, pollIntervalSeconds: 1 } });
      case '/api/auth/tv-pairing/claim':
        expect(request.postDataJSON()).toEqual({ deviceCode });
        polls++;
        return route.fulfill(approved
          ? { json: { status: 'signed_in', user }, headers: { 'set-cookie': 'tv-linked=mock; Path=/; HttpOnly; SameSite=Strict; Max-Age=600' } }
          : { status: 202, json: { status: 'pending' } });
      case '/api/workspaces': return route.fulfill({ json: { workspaces: [{ id: 'cabin', name: 'Cabin', role: 'GUEST', tools: [] }] } });
      case '/api/workspaces/cabin': return route.fulfill({ json: { workspace: { id: 'cabin', name: 'Cabin' }, tools: [], capabilities: [] } });
      case '/api/workspaces/cabin/home': return route.fulfill({ json: { overdue: [], today: [], upcoming: [] } });
      case '/api/account/weather/forecast': return route.fulfill({ json: { forecast: null, reason: 'weather_off' } });
      default: throw new Error('Unexpected pairing request');
    }
  });
  await linked.goto(`${base}/tv.html`);
  const getTvCode = linked.getByRole('button', { name: 'Get a TV code' });
  const usePassword = linked.getByRole('button', { name: 'Use password' });
  await expect(getTvCode).toBeVisible();
  const codeButton = await getTvCode.boundingBox();
  const passwordButton = await usePassword.boundingBox();
  expect(passwordButton.x - codeButton.x - codeButton.width).toBeGreaterThanOrEqual(20);
  await getTvCode.focus();
  await linked.keyboard.press('ArrowRight');
  await expect(usePassword).toBeFocused();
  await linked.keyboard.press('Enter');
  await expect(linked.getByLabel('Password')).toBeVisible();
  await linked.getByRole('button', { name: 'Use a TV code instead' }).click();
  await getTvCode.click();
  await expect(linked.getByText('J6CP-W3ZM')).toBeVisible();
  await expect(linked.getByText(`${base}/tv-pairing`, { exact: true })).toBeVisible();
  await expect.poll(() => polls).toBeGreaterThan(0);
  approved = true;
  await linked.getByRole('button', { name: 'Cabin', exact: true }).click();
  await expect(linked.locator('.tv-dock small')).toHaveText('Cabin');
  await linked.reload();
  await expect(linked.locator('.tv-dock small')).toHaveText('Cabin');
  await expect(linked.getByRole('button', { name: 'Get a TV code' })).toHaveCount(0);
  expect(errors).toEqual([]);
  console.log('Passed: TV layouts, page cycle, Daily Planet and Calendar, offline and cached weather, Workspace themes, Ambient scene picker and idle, sign-in and pairing, authenticated Workspace isolation, and tool gates.');
} finally { await browser.close(); }
/* global document, innerWidth, innerHeight */
