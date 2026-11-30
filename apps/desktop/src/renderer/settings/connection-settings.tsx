import { useQueryClient } from '@tanstack/react-query';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { noticeAtom, errorAtom } from '../shell/shell-state.js';
import { canChangeServer, connectionDraftAtom, refreshOptionalEhSettings } from './connection-settings-state.js';
import { sameServerOrigin } from '../domain/library-state.js';
import { ehSettingsQueryOptions, rootsQueryOptions } from '../domain/query-options.js';
import { confirmBookDetailDraftDiscard, resetBookDetailState } from '../detail/book-detail-actions.js';
import { resetEhLookupBatchForServerSwitch } from '../library/eh-batch-runner.js';
import { resetLibraryBrowseState } from '../library/library-browse-state.js';
import { resetRootState } from '../roots-scans/root-state.js';
import { desktopConfigAtom, desktopConfigStatusAtom } from '../shell/local-config-state.js';
import { errorMessage, Field } from './settings-common.js';

export function ConnectionSettings() {
  const queryClient = useQueryClient();
  const store = useStore();
  const setNotice = useSetAtom(noticeAtom);
  const setError = useSetAtom(errorAtom);
  const [draft, setDraft] = useAtom(connectionDraftAtom);
  const config = useAtomValue(desktopConfigAtom);
  const configStatus = useAtomValue(desktopConfigStatusAtom);
  const setConfig = useSetAtom(desktopConfigAtom);
  const [token, setToken] = useState('');
  const [health, setHealth] = useState('');
  const [busy, setBusy] = useState(false);
  const requestGeneration = useRef(0);

  useEffect(() => () => { requestGeneration.current += 1; }, []);
  useEffect(() => {
    if (configStatus === 'ready' && !draft.connectionInitialized) {
      setDraft((current) => ({
        ...current,
        connectionUrl: config.connection.url,
        connectionInitialized: true,
      }));
    }
  }, [config.connection.url, configStatus, draft.connectionInitialized, setDraft]);

  const testConnection = async () => {
    setError('');
    setBusy(true);
    const sameServer = sameServerOrigin(config.connection.url, draft.connectionUrl);
    if (!canChangeServer(config.connection.url, draft.connectionUrl, () => confirmBookDetailDraftDiscard(store))) {
      setBusy(false);
      return;
    }

    setHealth('');
    const generation = ++requestGeneration.current;
    try {
      const saved = await window.henshin.saveConfig({
        ...config,
        connection: { ...config.connection, url: draft.connectionUrl, token },
      });
      if (!sameServer) {
        resetEhLookupBatchForServerSwitch(store);
        queryClient.removeQueries({ queryKey: ['server'] });
        resetBookDetailState(store);
        resetLibraryBrowseState(store);
        resetRootState(store);
      }
      setConfig(saved);
      setDraft((current) => ({ ...current, connectionUrl: saved.connection.url }));
      setToken('');

      const result = await window.henshin.request<{ serverId: string; version: string }>('/api/health');
      if (generation !== requestGeneration.current) { return; }
      setHealth(`Connected to ${result.serverId} · v${result.version}`);
      setNotice('Connection tested successfully.');

      const origin = new URL(saved.connection.url).origin;
      void queryClient.invalidateQueries({ queryKey: rootsQueryOptions(origin).queryKey })
        .catch((error: unknown) => setError(errorMessage(error)));
      await refreshOptionalEhSettings(() => queryClient.invalidateQueries({ queryKey: ehSettingsQueryOptions(origin).queryKey }));
    } catch (error) {
      if (generation === requestGeneration.current) {
        setHealth('');
        setError(errorMessage(error));
      }
    } finally {
      if (generation === requestGeneration.current) { setBusy(false); }
    }
  };

  return <Card>
    <CardHeader>
      <CardTitle>Server connection</CardTitle>
      <CardDescription>Connect this desktop to your Henshin server.</CardDescription>
    </CardHeader>
    <CardContent className="grid gap-4">
      <Field label="Server URL">
        <Input
          aria-label="Server URL"
          value={draft.connectionUrl}
          onChange={(event) => setDraft((current) => ({
            ...current,
            connectionUrl: event.target.value,
            connectionInitialized: true,
          }))}
          placeholder="http://127.0.0.1:4317"
        />
      </Field>
      <Field label="Bearer token">
        <Input
          aria-label="Bearer token"
          type="password"
          autoComplete="new-password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder={config.connection.tokenConfigured ? 'Saved; enter a new token to replace' : 'Enter token'}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy} onClick={() => void testConnection()}>
          {busy ? 'Testing…' : 'Save and test connection'}
        </Button>
        {health && <span className="text-sm text-stone-600" role="status">{health}</span>}
      </div>
    </CardContent>
  </Card>;
}
