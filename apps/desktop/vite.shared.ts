import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import type { UserConfig } from 'vite';

export function rendererViteConfig(): UserConfig {
  return {
    plugins: [tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  };
}
