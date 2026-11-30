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
  '--input', 'src/renderer/styles.css', '--output', 'dist/style.css', '--minify',
], { stdio: 'inherit' });
await Promise.all([
  build({ entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs', bundle: true, platform: 'node', format: 'cjs', external: ['electron'], sourcemap: true }),
  build({ entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload.cjs', bundle: true, platform: 'node', format: 'cjs', external: ['electron'], sourcemap: true }),
  build({ entryPoints: ['src/renderer/shell/entry.tsx'], outfile: 'dist/renderer.js', bundle: true, platform: 'browser', format: 'iife', sourcemap: true }),
  build({ entryPoints: ['src/renderer/library/library-tag-filter-state.test.ts', 'src/main/config.test.ts', 'src/main/config-ipc.test.ts', 'src/main/connection-ipc.test.ts', 'src/main/paths.test.ts', 'src/main/reader.test.ts', 'src/main/api.test.ts', 'src/main/externalLinks.test.ts', 'src/main/coverProtocol.test.ts', 'src/renderer/domain/library-state.test.ts', 'src/renderer/library/library-batch-state.test.ts', 'src/renderer/library/library-browse-state.test.ts', 'src/renderer/domain/query-options.test.ts', 'src/renderer/settings/connection-settings-state.test.ts', 'src/renderer/settings/eh-settings-state.test.ts', 'src/renderer/settings/reader-settings-state.test.ts', 'src/renderer/detail/book-detail-actions.test.ts', 'src/renderer/detail/open-book.test.ts', 'src/renderer/api/eh-jobs.test.ts', 'src/renderer/roots-scans/root-state.test.ts', 'src/renderer/shell/server-bound-state.test.ts', 'src/renderer/shell/local-config-state.test.ts', 'src/renderer/api/gallery.test.ts', 'src/shared/versions.test.ts', 'src/shared/coverUrl.test.ts'], outdir: 'dist/tests', bundle: true, platform: 'node', format: 'esm', entryNames: '[name]', external: ['electron', 'react', 'react-dom/server', '@tanstack/react-router'], sourcemap: true }),
]);
await cp('src/renderer/index.html', 'dist/index.html');
