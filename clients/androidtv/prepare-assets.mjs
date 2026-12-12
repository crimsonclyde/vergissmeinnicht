import { access, cp, mkdir, readFile, rm } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Copy only the TV dependency graph, not the editors, maps and unrelated application artwork.
const directory = dirname(fileURLToPath(import.meta.url));
const source = resolve(directory, '../../apps/web/dist');
const destination = resolve(directory, 'app/src/main/assets');
await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
const pending = ['tv.html', 'icon.svg', 'third-party-notices.txt'];
const visited = new Set();
while (pending.length > 0) {
  const file = pending.pop();
  if (visited.has(file)) continue;
  if (file.includes('..') || file.startsWith('/')) throw new Error('Invalid asset path');
  visited.add(file);
  await mkdir(dirname(resolve(destination, file)), { recursive: true });
  await cp(resolve(source, file), resolve(destination, file));
  if (!/\.(html|js|css)$/.test(file)) continue;
  const content = await readFile(resolve(source, file), 'utf8');
  // Vite emits absolute HTML/CSS assets and relative JS chunk imports. Hashed asset names contain no quotes.
  const references = [...content.matchAll(/["'`(]((?:\/assets\/|\.\/|\.\.\/)?[\w-]+(?:\/[\w-]+)*\.(?:js|css|webp|png|svg|woff2?))["'`) ]/g)];
  for (const [, reference] of references) {
    const absolute = reference.startsWith('/') ? reference.slice(1) : resolve(dirname(resolve(source, file)), reference).slice(source.length + 1);
    // Code also contains example file names (e.g. clipboard.png), which are not imports.
    try { await access(resolve(source, absolute)); pending.push(absolute); } catch { /* Not a build artifact. */ }
  }
}
await cp(resolve(source, 'tv-media'), resolve(destination, 'tv-media'), { recursive: true });
await cp(resolve(directory, '../../LICENSE'), resolve(destination, 'LICENSE.txt'));
console.log(`Prepared ${visited.size} TV assets.`);
