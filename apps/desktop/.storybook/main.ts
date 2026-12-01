import type { StorybookConfig } from '@storybook/react-vite';
import { mergeConfig } from 'vite';
import { rendererViteConfig } from '../vite.shared.ts';

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  framework: '@storybook/react-vite',
  async viteFinal(config) {
    return mergeConfig(config, rendererViteConfig());
  },
};

export default config;
