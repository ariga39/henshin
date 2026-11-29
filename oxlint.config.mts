import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: cloudflare.ignorePatterns,
  overrides: [
    {
      // Electron's main entry is bundled as CommonJS, so app readiness must stay inside an async function.
      files: ['apps/desktop/src/main/main.ts'],
      rules: { 'unicorn/prefer-top-level-await': 'off' },
    },
  ],
});
