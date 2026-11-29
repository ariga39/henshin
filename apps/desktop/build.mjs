import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

await mkdir('dist', { recursive: true });
const require = createRequire(import.meta.url);
const tailwindCliPackagePath = require.resolve('@tailwindcss/cli/package.json');
const tailwindCliPackage = require(tailwindCliPackagePath);
execFileSync(process.execPath, [
  path.join(path.dirname(tailwindCliPackagePath), tailwindCliPackage.bin.tailwindcss),
  '--input', 'src/renderer/style.css', '--output', 'dist/style.css', '--minify',
], { stdio: 'inherit' });
await Promise.all([
  build({ entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs', bundle: true, platform: 'node', format: 'cjs', external: ['electron'], sourcemap: true }),
  build({ entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload.cjs', bundle: true, platform: 'node', format: 'cjs', external: ['electron'], sourcemap: true }),
  build({ entryPoints: ['src/renderer/index.tsx'], outfile: 'dist/renderer.js', bundle: true, platform: 'browser', format: 'iife', sourcemap: true }),
  build({ entryPoints: ['src/main/config.test.ts', 'src/main/paths.test.ts', 'src/main/reader.test.ts', 'src/main/api.test.ts', 'src/main/externalLinks.test.ts', 'src/renderer/libraryState.test.ts', 'src/renderer/library-browse-state.test.ts', 'src/renderer/queryOptions.test.ts', 'src/renderer/connection-settings-state.test.ts', 'src/renderer/eh-settings-state.test.ts', 'src/renderer/reader-settings-state.test.ts', 'src/renderer/book-detail-actions.test.ts', 'src/renderer/eh-batch-runner.test.ts', 'src/renderer/server-bound-state.test.ts', 'src/shared/versions.test.ts'], outdir: 'dist/tests', bundle: true, platform: 'node', format: 'esm', entryNames: '[name]', external: ['electron'], sourcemap: true }),
]);
await cp('src/renderer/index.html', 'dist/index.html');
