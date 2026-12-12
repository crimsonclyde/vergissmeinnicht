import { expect } from '@playwright/test';

export async function checkAmbient(browser, base, output, errors) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', error => errors.push(error.message));
  const nonce = '00000000-0000-4000-8000-000000000001';
  const baseVariant = { codec: 'h264', width: 1920, height: 1080, hasAudio: false, bytes: 12_000_000, durationMs: 20_000, supported: true };
  const scene = {
    id: 'catalogue-winter', version: 1, title: 'Winter Coast', description: 'A fictional coastal scene',
    category: 'Nature', seasons: ['Winter'], loop: 'seamless', artist: 'Example artist', licence: 'CC0-1.0',
    sourceUrl: 'https://ambient.example.invalid/source', licenceUrl: 'https://ambient.example.invalid/licence',
    variants: [baseVariant, { ...baseVariant, width: 3840, height: 2160, codec: 'hevc', supported: false }],
    autoVariant: 0, audioBytes: 2_000_000, previewBytes: 850_000,
  };
  let catalogueStatus = 'cached';
  let transfer;
  let installed = [];
  let previewId;
  let refreshes = 0;
  let downloads = 0;
  let plays = 0;
  let offline = false;
  let thumbnailUrl;
  await page.route('**/tv-ambient/**', async route => {
    const url = new URL(route.request().url());
    const query = url.searchParams;
    expect(query.get('token')).toBe(nonce);
    if (url.pathname.endsWith('/state')) {
      expect(await route.request().headerValue('cookie')).toBeNull();
      return route.fulfill({ json: {
        catalogueStatus, catalogue: query.get('discover') === '1' ? [scene] : undefined,
        installed, storageBytes: installed.length * 14_000_000, transfer, previewId,
      } });
    }
    if (url.pathname.endsWith('/poster')) {
      return route.fulfill({ response: await route.fetch({ url: thumbnailUrl }) });
    }
    const action = query.get('action');
    expect(route.request().isNavigationRequest()).toBe(true);
    if (action === 'refresh') { refreshes++; catalogueStatus = offline ? 'offline' : 'ready'; }
    if (action === 'download-preview') previewId = scene.id;
    if (action === 'download') {
      downloads++;
      expect(query.get('id')).toBe(scene.id);
      if (downloads === 1) transfer = { action: 'Download', id: scene.id, running: true, bytes: 2_000_000, total: 14_000_000 };
      else {
        installed = [{ ...scene, ...baseVariant, bytes: 14_000_000, hasSeparateAudio: true, thumbnail: true, available: true, personal: false }];
        transfer = { action: 'Download', running: false, message: 'Scene installed.' };
      }
    }
    if (action === 'cancel') transfer = { action: 'Download', running: false, message: 'Transfer cancelled.' };
    if (action === 'play') {
      plays++;
      expect(query.get('id')).toBe(scene.id);
      expect(query.get('sound')).toBe('separate');
      expect(query.get('volume')).toBe('25');
    }
    if (action === 'remove') { installed = []; transfer = { action: 'Remove', running: false, message: 'Scene removed.' }; }
    if (action === 'import-file') transfer = { action: 'Import', running: false, message: 'No compatible file picker is available.' };
    await route.fulfill({ status: 204 });
  });
  const appsActions = [];
  await page.route('**/tv-apps/**', async route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('token')).toBe(nonce);
    if (url.pathname.endsWith('/state')) {
      expect(await route.request().headerValue('cookie')).toBeNull();
      return route.fulfill({ json: {
        pins: [{ id: 'example.tv', label: 'Example TV', hasArt: false }],
        music: { id: 'music', label: 'YouTube Music', hasArt: false },
      } });
    }
    expect(route.request().isNavigationRequest()).toBe(true);
    appsActions.push([url.searchParams.get('action'), url.searchParams.get('id')]);
    await route.fulfill({ status: 204 });
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const chooseFromSettings = page.getByRole('dialog', { name: 'TV settings' }).getByRole('button', { name: 'Choose a scene' });
  const my = button('My Scenes');
  let homeActions = 0;
  await page.route('**/tv-settings/action?**', async route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('token')).toBe(nonce);
    expect(url.searchParams.get('action')).toBe('home');
    expect(route.request().isNavigationRequest()).toBe(true);
    homeActions++;
    await route.fulfill({ status: 204 });
  });
  await page.goto(`${base}/tv.html?native=1&demo=1#ambient=${nonce}`);
  thumbnailUrl = await page.locator('.tv-dashboard').evaluate(element =>
    globalThis.getComputedStyle(element).backgroundImage.match(/url\("(.*)"\)/)[1]);
  const pages = page.getByRole('navigation', { name: 'TV pages' });
  const rail = page.getByRole('note', { name: 'Use Channel Up and Down to change pages' });
  await page.keyboard.press('PageDown');
  await expect(pages.getByRole('button', { name: 'Apps', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.tv-header').getByText('VergissMeinNicht')).toBeVisible();
  await expect(button('Settings')).toBeVisible();
  expect(await rail.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return Math.abs(bounds.y + bounds.height / 2 - globalThis.innerHeight / 2);
  })).toBeLessThan(2);
  await expect(page.locator('.tv-app-tile > span:last-child')).toHaveText(['Example TV', 'YouTube Music', 'Add apps']);
  await button('Add apps').click();
  await expect.poll(() => appsActions).toEqual([['pick', null]]);
  appsActions.length = 0;
  const addArt = await button('Add apps').locator('.tv-app-art').boundingBox();
  const addTile = await button('Add apps').boundingBox();
  expect(addArt.width).toBeGreaterThan(addTile.width * 0.8);
  expect(addArt.x + addArt.width / 2).toBeCloseTo(addTile.x + addTile.width / 2);
  const pin = button('Example TV');
  await pin.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => appsActions).toEqual([['open', 'example.tv']]);
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect.poll(() => appsActions).toEqual([['open', 'example.tv'], ['manage', 'example.tv']]);
  await page.keyboard.press('PageDown');
  await expect(pages.getByRole('button', { name: 'Ambient', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('region', { name: 'Active scene' }).getByRole('button', { name: 'Choose a scene' }).click();
  await expect(page.getByRole('dialog', { name: 'Ambient scenes' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button('Settings').click();
  await button('Use VMN as Home').click();
  await expect.poll(() => homeActions).toBe(1);
  await button('Sound off').click();
  await page.getByLabel('Audio source').selectOption('separate');
  await page.getByLabel('Ambient volume').selectOption('25');
  await chooseFromSettings.click();
  await expect(my).toBeFocused();
  await button('Preview').click();
  await expect(page.getByRole('dialog', { name: 'Fireplace screensaver' })).toBeVisible();
  expect(await page.locator('video').evaluate(video => video.volume)).toBeCloseTo(0.25);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Ambient scenes' })).toBeVisible();
  await expect(button('Preview')).toBeFocused();
  expect(refreshes).toBe(0);
  await my.focus();
  await page.keyboard.press('ArrowRight');
  await expect(button('Discover')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Ambient scenes' }).getByRole('heading', { name: 'Winter Coast' })).toBeVisible();
  await expect.poll(() => refreshes).toBe(1);
  await expect(button('Download scene')).toBeEnabled();
  await expect(page.getByRole('option', { name: /3840 × 2160/ })).toHaveAttribute('disabled', '');
  const quality = page.getByLabel('Video quality');
  await quality.focus();
  await page.keyboard.press('ArrowUp');
  await expect(quality).not.toBeFocused();
  expect(await button('Download scene').evaluate(element =>
    element.getBoundingClientRect().bottom <= element.closest('dialog').getBoundingClientRect().bottom)).toBe(true);
  await page.screenshot({ path: `${output}/ambient-discover.png` });
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('button', { name: /^Get preview/ }).click();
  await expect(button('Play preview')).toBeVisible();
  await button('Download scene').click();
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '2000000');
  await button('Cancel transfer').click();
  await expect(page.getByText('Transfer cancelled.')).toBeVisible();
  await button('Download scene').click();
  await expect(page.getByText('Scene installed.')).toBeVisible();
  await button('Activate installed scene').click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'TV settings' })).toBeVisible();
  await expect(chooseFromSettings).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  offline = true;
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('vmn.tv.screensaver')).clip)).toBe(scene.id);
  // Let the packaged client load its local inventory before starting the selected scene.
  await button('Settings').click();
  await chooseFromSettings.click();
  await expect(button('Winter Coast Active')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await button('Ambient').click();
  await button('Play ambient scene').click();
  await expect.poll(() => plays).toBe(1);
  await page.evaluate(() => globalThis.dispatchEvent(new Event('vmn-ambient-exit')));
  await button('Settings').click();
  await chooseFromSettings.click();
  await button('Discover').click();
  await expect(page.getByText('Catalogue unavailable. Saved scenes still play offline.')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Ambient scenes' }).getByRole('heading', { name: 'Winter Coast' })).toBeVisible();
  await button('Import').click();
  await button('Choose a video file').click();
  await expect(page.getByText('No compatible file picker is available.')).toBeVisible();
  await my.click();
  await button('Remove').click();
  await button('Remove scene').click();
  await expect(page.getByText('Scene removed.')).toBeVisible();
  await expect(button('Fireplace Active')).toBeVisible();
  await page.close();
}
