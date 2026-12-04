import type { Decorator, Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { useMemo } from 'react';
import type { PropsWithChildren } from 'react';
import { ConnectionSettings } from './connection-settings.js';
import { connectionDraftAtom } from './connection-settings-state.js';
import { EhSettings } from './eh-settings.js';
import { ehDraftAtom, ehDefaults } from './eh-settings-state.js';
import { deferredStoryResponse } from '../api/story-bridge.js';
import type { StoryRequestHandler } from '../api/story-bridge.js';
import { desktopConfigAtom, desktopConfigStatusAtom } from '../shell/local-config-state.js';
import type { EhSettings as EhSettingsData, Root } from '../api/queries.js';
import { ReaderSettings } from './reader-settings.js';
import { RootMappings } from './root-mappings.js';
import type { DesktopConfigView, ReaderProfile } from '../../shared/ipc.js';
import { AppStoryProvider } from '../story-harness.js';
import type { StoryStore } from '../story-harness.js';
import { SettingsPage } from './settings-page.js';
import { ServerOriginStateProvider } from '../shell/server-origin-state.js';
import { readerSettingsDraftAtom } from './reader-settings-state.js';

const origin = 'http://settings-story.local';
const sampleReader: ReaderProfile = {
  id: 'demo-reader',
  name: 'Demo Reader',
  mode: 'executable',
  executable: '/usr/bin/demo-reader',
  args: ['--open'],
  isDefault: true,
};
const sampleRoot: Root = {
  id: 'demo-root',
  label: 'Comics',
  serverPath: '/srv/comics',
  exclusions: ['.staging'],
};
const sampleConfig: DesktopConfigView = {
  connection: { url: origin, tokenConfigured: true },
  mappings: { [sampleRoot.id]: '/media/demo-comics' },
  readers: [sampleReader],
};
const sampleEhSettings: EhSettingsData = {
  ...ehDefaults,
  credentialsConfigured: true,
  language: 'English',
  useThumbnails: true,
  searchGid: true,
  additionalTags: true,
};

const withSettingsFixture: Decorator = (Story, context) => (
  <SettingsScenario scenario={context.name}>
    <Story />
  </SettingsScenario>
);

function SettingsScenario({ children, scenario }: PropsWithChildren<{ scenario: string }>) {
  const fixture = useMemo(() => {
    const inactiveConnection =
      scenario === 'Gallery preferences malformed URL' || scenario === 'Mapping malformed URL'
        ? { url: 'http://[invalid', tokenConfigured: true }
        : { url: '', tokenConfigured: false };
    const config =
      scenario === 'Gallery preferences disconnected' ||
      scenario === 'Gallery preferences malformed URL' ||
      scenario === 'Mapping disconnected' ||
      scenario === 'Mapping malformed URL' ||
      scenario === 'Full settings page disconnected'
        ? { ...sampleConfig, connection: inactiveConnection }
        : sampleConfig;

    const initialStore = (store: StoryStore) => {
      store.set(desktopConfigAtom, config);
      store.set(desktopConfigStatusAtom, 'ready');
      store.set(connectionDraftAtom, {
        connectionUrl: scenario === 'Connection' ? origin : '',
        connectionInitialized: scenario === 'Connection',
        savePending: false,
      });
      store.set(ehDraftAtom, {});
      store.set(readerSettingsDraftAtom, null);
    };
    const request: StoryRequestHandler = async (path, method) => {
      if (path === '/api/roots' && method === 'GET') {
        if (scenario === 'Mapping loading') {
          return deferredStoryResponse();
        }
        if (scenario === 'Mapping request failed') {
          throw new Error('HTTP 401: Check the bearer token.');
        }
        return { roots: scenario === 'Mapping empty' ? [] : [sampleRoot] };
      }
      if (path === '/api/settings/eh' && method === 'GET') {
        if (scenario === 'Gallery preferences loading') {
          return deferredStoryResponse();
        }
        if (scenario === 'Gallery preferences request failed') {
          throw new Error('Could not reach the Henshin server.');
        }
        return sampleEhSettings;
      }
      throw new Error(`Unexpected story request: ${method} ${path}`);
    };
    return { initialStore, request, config };
  }, [scenario]);
  const shellState = useMemo(
    () => ({ config: fixture.config, configStatus: 'ready' as const }),
    [fixture.config],
  );

  return (
    <AppStoryProvider
      request={fixture.request}
      initialStore={fixture.initialStore}
      shellState={shellState}
    >
      {children}
    </AppStoryProvider>
  );
}

function FullSettingsPage({ connected }: { connected: boolean }) {
  return (
    <ServerOriginStateProvider>
      <SettingsPage serverOrigin={connected ? origin : ''} connected={connected} />
    </ServerOriginStateProvider>
  );
}

const meta = {
  title: 'Settings/Sections',
  parameters: { layout: 'fullscreen' },
  decorators: [withSettingsFixture],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Connection: Story = {
  render: () => (
    <div className="pt-6">
      <ConnectionSettings />
    </div>
  ),
};
export const GalleryPreferencesAndCredentials: Story = {
  render: () => (
    <div className="max-w-2xl pt-6">
      <EhSettings serverOrigin={origin} connected />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const site = canvas.getByRole('combobox', { name: 'Default site' });
    await userEvent.click(site);
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'exhentai.org' }),
    );
    await expect(site).toHaveTextContent('exhentai.org');
    await userEvent.click(site);
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'e-hentai.org' }),
    );
    await expect(site).toHaveTextContent('e-hentai.org');
  },
};
export const GalleryPreferencesLoading: Story = {
  name: 'Gallery preferences loading',
  render: () => (
    <div className="max-w-2xl pt-6">
      <EhSettings serverOrigin={origin} connected />
    </div>
  ),
};
export const GalleryPreferencesRequestFailed: Story = {
  name: 'Gallery preferences request failed',
  render: () => (
    <div className="max-w-2xl pt-6">
      <EhSettings serverOrigin={origin} connected />
    </div>
  ),
};
export const GalleryPreferencesDisconnected: Story = {
  name: 'Gallery preferences disconnected',
  render: () => (
    <div className="max-w-2xl pt-6">
      <EhSettings serverOrigin="" connected={false} />
    </div>
  ),
};
export const GalleryPreferencesMalformedURL: Story = {
  name: 'Gallery preferences malformed URL',
  render: () => (
    <div className="max-w-2xl pt-6">
      <EhSettings serverOrigin="" connected={false} />
    </div>
  ),
};
export const Reader: Story = {
  render: () => (
    <div className="pt-6">
      <ReaderSettings />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const mode = await canvas.findByRole('combobox', { name: 'Mode' });
    await expect(mode).toHaveTextContent('Executable');
    await userEvent.click(mode);
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'System default app' }),
    );
    await expect(mode).toHaveTextContent('System default app');
    await expect(canvas.queryByLabelText('Executable path')).not.toBeInTheDocument();
    await userEvent.click(mode);
    await userEvent.click(await within(document.body).findByRole('option', { name: 'Executable' }));
    await expect(canvas.getByLabelText('Executable path')).toBeVisible();
  },
};
export const Mapping: Story = {
  render: () => (
    <div className="pt-6">
      <RootMappings />
    </div>
  ),
};
export const MappingEmpty: Story = {
  name: 'Mapping empty',
  render: () => (
    <div className="pt-6">
      <RootMappings />
    </div>
  ),
};
export const MappingLoading: Story = {
  name: 'Mapping loading',
  render: () => (
    <div className="pt-6">
      <RootMappings />
    </div>
  ),
};
export const MappingRequestFailed: Story = {
  name: 'Mapping request failed',
  render: () => (
    <div className="pt-6">
      <RootMappings />
    </div>
  ),
};
export const MappingDisconnected: Story = {
  name: 'Mapping disconnected',
  render: () => (
    <div className="pt-6">
      <RootMappings />
    </div>
  ),
};
export const MappingMalformedURL: Story = {
  name: 'Mapping malformed URL',
  render: () => (
    <div className="pt-6">
      <RootMappings />
    </div>
  ),
};
export const FullSettingsPageConnected: Story = {
  name: 'Full settings page connected',
  render: () => <FullSettingsPage connected />,
  globals: { viewport: { value: 'desktopWide' } },
};
export const FullSettingsPageDisconnected: Story = {
  name: 'Full settings page disconnected',
  render: () => <FullSettingsPage connected={false} />,
  globals: { viewport: { value: 'desktopWide' } },
};
export const FullSettingsPageNarrow: Story = {
  name: 'Full settings page narrow',
  render: () => <FullSettingsPage connected />,
  globals: { viewport: { value: 'drawerNarrow' } },
};
