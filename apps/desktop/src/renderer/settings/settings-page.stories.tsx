import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Decorator, Meta, StoryObj } from '@storybook/react';
import { createStore, Provider } from 'jotai';
import { useMemo } from 'react';
import type { PropsWithChildren } from 'react';
import { ConnectionSettings } from './connection-settings.js';
import { connectionDraftAtom } from './connection-settings-state.js';
import { EhSettings } from './eh-settings.js';
import { ehDraftAtom, ehDefaults } from './eh-settings-state.js';
import { ehSettingsQueryOptions, rootsQueryOptions } from '../domain/query-options.js';
import { desktopConfigAtom, desktopConfigStatusAtom } from '../shell/local-config-state.js';
import type { EhSettings as EhSettingsData, Root } from '../domain/query-options.js';
import { ReaderSettings } from './reader-settings.js';
import { createInitialReaderDraft, readerDraftAtom } from './reader-settings-state.js';
import { RootMappings } from './root-mappings.js';
import type { DesktopConfigView, ReaderProfile } from '../../shared/ipc.js';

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
  const { queryClient, store } = useMemo(() => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          staleTime: Infinity,
          refetchOnMount: false,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
        },
        mutations: { retry: false },
      },
    });
    const store = createStore();
    const inactiveConnection = scenario === 'Gallery preferences malformed URL' || scenario === 'Mapping malformed URL'
      ? { url: 'http://[invalid', tokenConfigured: true }
      : { url: '', tokenConfigured: false };
    const config = scenario === 'Gallery preferences disconnected'
      || scenario === 'Gallery preferences malformed URL'
      || scenario === 'Mapping disconnected'
      || scenario === 'Mapping malformed URL'
      ? { ...sampleConfig, connection: inactiveConnection }
      : sampleConfig;
    const reader = scenario === 'Reader' ? sampleReader : createInitialReaderDraft().reader;
    const ehSettings = scenario === 'Gallery Preferences And Credentials'
      ? sampleEhSettings
      : ehDefaults;

    store.set(desktopConfigAtom, config);
    store.set(desktopConfigStatusAtom, 'ready');
    const rootsKey = rootsQueryOptions(origin).queryKey;
    const ehSettingsKey = ehSettingsQueryOptions(origin).queryKey;
    queryClient.setQueryData(rootsKey, scenario === 'Mapping empty' ? [] : [sampleRoot]);
    queryClient.setQueryData(ehSettingsKey, sampleEhSettings);
    if (scenario === 'Mapping loading') {
      const query = queryClient.getQueryCache().find({ queryKey: rootsKey });
      query?.setState({ ...query.state, status: 'pending', fetchStatus: 'fetching', data: undefined, dataUpdatedAt: 0, error: null });
    }
    if (scenario === 'Mapping request failed') {
      const query = queryClient.getQueryCache().find({ queryKey: rootsKey });
      query?.setState({ ...query.state, status: 'error', fetchStatus: 'idle', data: undefined, dataUpdatedAt: 0, error: new Error('HTTP 401: Check the bearer token.') });
    }
    if (scenario === 'Gallery preferences loading') {
      const query = queryClient.getQueryCache().find({ queryKey: ehSettingsKey });
      query?.setState({ ...query.state, status: 'pending', fetchStatus: 'fetching', data: undefined, dataUpdatedAt: 0, error: null });
    }
    if (scenario === 'Gallery preferences request failed') {
      const query = queryClient.getQueryCache().find({ queryKey: ehSettingsKey });
      query?.setState({ ...query.state, status: 'error', fetchStatus: 'idle', data: undefined, dataUpdatedAt: 0, error: new Error('Could not reach the Henshin server.') });
    }
    store.set(connectionDraftAtom, {
      connectionUrl: scenario === 'Connection' ? origin : '',
      connectionInitialized: scenario === 'Connection',
    });
    store.set(ehDraftAtom, {
      ehSettings,
      ehBaseline: sampleEhSettings,
      ehOrigin: origin,
    });
    store.set(readerDraftAtom, {
      reader,
      readerArgs: reader.args.join('\n'),
      readerInitialized: true,
    });
    return { queryClient, store };
  }, [scenario]);

  return (
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>{children}</Provider>
    </QueryClientProvider>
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
  render: () => <div className="pt-6"><ConnectionSettings /></div>,
};
export const GalleryPreferencesAndCredentials: Story = {
  render: () => <div className="max-w-2xl pt-6"><EhSettings /></div>,
};
export const GalleryPreferencesLoading: Story = {
  name: 'Gallery preferences loading',
  render: () => <div className="max-w-2xl pt-6"><EhSettings /></div>,
};
export const GalleryPreferencesRequestFailed: Story = {
  name: 'Gallery preferences request failed',
  render: () => <div className="max-w-2xl pt-6"><EhSettings /></div>,
};
export const GalleryPreferencesDisconnected: Story = {
  name: 'Gallery preferences disconnected',
  render: () => <div className="max-w-2xl pt-6"><EhSettings /></div>,
};
export const GalleryPreferencesMalformedURL: Story = {
  name: 'Gallery preferences malformed URL',
  render: () => <div className="max-w-2xl pt-6"><EhSettings /></div>,
};
export const Reader: Story = {
  render: () => <div className="pt-6"><ReaderSettings /></div>,
};
export const Mapping: Story = {
  render: () => <div className="pt-6"><RootMappings /></div>,
};
export const MappingEmpty: Story = {
  name: 'Mapping empty',
  render: () => <div className="pt-6"><RootMappings /></div>,
};
export const MappingLoading: Story = {
  name: 'Mapping loading',
  render: () => <div className="pt-6"><RootMappings /></div>,
};
export const MappingRequestFailed: Story = {
  name: 'Mapping request failed',
  render: () => <div className="pt-6"><RootMappings /></div>,
};
export const MappingDisconnected: Story = {
  name: 'Mapping disconnected',
  render: () => <div className="pt-6"><RootMappings /></div>,
};
export const MappingMalformedURL: Story = {
  name: 'Mapping malformed URL',
  render: () => <div className="pt-6"><RootMappings /></div>,
};
