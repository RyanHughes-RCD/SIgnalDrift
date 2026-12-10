import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { rawData } from '../src/data';

// Collects every "art" value (string, list or {name: path} object) and standardBannerArt from the raw data files.
function artPaths(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((n) => artPaths(n, out));
  else if (node && typeof node === 'object')
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'art' || k === 'standardBannerArt') && typeof v === 'string') out.push(v);
      else if (k === 'art' && Array.isArray(v)) out.push(...v);
      else if (k === 'art' && v && typeof v === 'object') out.push(...(Object.values(v) as string[]));
      else artPaths(v, out);
    }
  return out;
}

test('every art path in the data files points at a file in public/', () => {
  const paths = artPaths(rawData);
  expect(paths.length).toBeGreaterThan(40);
  const missing = paths.filter((p) => !existsSync(resolve(__dirname, '../public', p)));
  expect(missing).toEqual([]);
});
