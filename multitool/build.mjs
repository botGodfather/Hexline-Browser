// Builds the MultiTool into dist/: bundles the TypeScript entry points and copies the static files.
import { build } from 'esbuild';
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(join(here, 'static'), dist, { recursive: true });
await build({
  entryPoints: ['background', 'popup', 'options'].map((n) => join(here, 'src', `${n}.ts`)),
  outdir: dist,
  bundle: true,
  format: 'iife',
  target: 'firefox128',
  legalComments: 'none',
});
console.log('MultiTool built into', dist);
