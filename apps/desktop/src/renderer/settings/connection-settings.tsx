import { useForm } from '@tanstack/react-form';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { noticeAtom, errorAtom } from '../shell/shell-state.js';
import { canChangeServer, connectionDraftAtom, refreshOptionalEhSettings } from './connection-settings-state.js';
import { sameServerOrigin } from '../domain/library-state.js';
import { useServerCache } from '../api/connection.js';
import { confirmBookDetailDraftDiscard, resetBookDetailState } from '../detail/book-detail-actions.js';
import { resetLibraryBatchState } from '../library/library-batch-state.js';
import { resetLibraryBrowseState } from '../library/library-browse-state.js';
import { resetRootState } from '../roots-scans/root-state.js';
import { desktopConfigAtom, desktopConfigStatusAtom } from '../shell/local-config-state.js';
import { errorMessage, Field } from './settings-common.js';

type ConnectionValues = { connectionUrl: string; token: string };
type Phase = 'idle' | 'testing' | 'saving';

function originOf(url: string): string {
  try { return new URL(url).origin; }
  catch { return ''; }
}

export function ConnectionSettings() {
  const serverCache = useServerCache();
  const store = useStore();
  const setNotice = useSetAtom(noticeAtom);
  const setError = useSetAtom(errorAtom);
  const [draft, setDraft] = useAtom(connectionDraftAtom);
  const config = useAtomValue(desktopConfigAtom);
  const configStatus = useAtomValue(desktopConfigStatusAtom);
  const setConfig = useSetAtom(desktopConfigAtom);
  const [health, setHealth] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const requestGeneration = useRef(0);
  const mounted = useRef(true);
  const activeOrigin = useRef(originOf(config.connection.url));
  activeOrigin.current = originOf(config.connection.url);

  const form = useForm({
    defaultValues: { connectionUrl: draft.connectionUrl, token: '' } satisfies ConnectionValues,
    onSubmit: async ({ value }) => {
      setError('');
      setHealth('');
      const currentUrl = config.connection.url;
      const currentOrigin = originOf(currentUrl);
      const sameServer = sameServerOrigin(currentUrl, value.connectionUrl);
      if (!canChangeServer(currentUrl, value.connectionUrl, () => confirmBookDetailDraftDiscard(store))) {
        return;
      }

      const generation = ++requestGeneration.current;
      const submitted = { ...value };
      const isCurrent = () => mounted.current
        && requestGeneration.current === generation
        && form.state.values.connectionUrl === submitted.connectionUrl
        && form.state.values.token === submitted.token
        && activeOrigin.current === currentOrigin;

      setPhase('testing');
      try {
        const result = await window.henshin.testConnection({ url: submitted.connectionUrl, token: submitted.token });
        if (!isCurrent()) { return; }

        setPhase('saving');
        const saved = await window.henshin.saveConfig({
          ...config,
          connection: { url: submitted.connectionUrl, token: submitted.token },
        });

        if (!sameServer) {
          resetLibraryBatchState(store);
          serverCache.reset();
          resetBookDetailState(store);
          resetLibraryBrowseState(store);
          resetRootState(store);
        }
        setConfig(saved);
        const stillCurrent = isCurrent();
        if (stillCurrent) {
          setDraft((current) => ({ ...current, connectionUrl: saved.connection.url, connectionInitialized: true }));
          form.reset({ connectionUrl: saved.connection.url, token: '' });
          setHealth(`Connected to ${result.serverId} · v${result.version}`);
          setNotice('Connection tested successfully.');
        }

        const origin = originOf(saved.connection.url);
        void serverCache.refreshRoots(origin).catch((error: unknown) => setError(errorMessage(error)));
        await refreshOptionalEhSettings(() => serverCache.refreshEhSettings(origin));
      } catch (error) {
        if (isCurrent()) {
          setHealth('');
          setError(errorMessage(error));
        }
      } finally {
        if (mounted.current && requestGeneration.current === generation) { setPhase('idle'); }
      }
    },
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestGeneration.current += 1;
    };
  }, []);

  useEffect(() => {
    if (configStatus === 'ready' && !draft.connectionInitialized) {
      form.setFieldValue('connectionUrl', config.connection.url);
      setDraft((current) => ({ ...current, connectionUrl: config.connection.url, connectionInitialized: true }));
    }
  }, [config.connection.url, configStatus, draft.connectionInitialized, form, setDraft]);

  const updateField = <K extends keyof ConnectionValues>(key: K, value: ConnectionValues[K]) => {
    requestGeneration.current += 1;
    setPhase('idle');
    if (key === 'connectionUrl') {
      setDraft((current) => ({ ...current, connectionUrl: value as string, connectionInitialized: true }));
    }
  };

  return <Card>
    <CardHeader>
      <CardTitle>Server connection</CardTitle>
      <CardDescription>Connect this desktop to your Henshin server.</CardDescription>
    </CardHeader>
    <CardContent className="grid gap-4">
      <form.Field name="connectionUrl">
        {(field) => <Field label="Server URL">
          <Input
            aria-label="Server URL"
            value={field.state.value}
            disabled={phase === 'saving'}
            onChange={(event) => {
              updateField('connectionUrl', event.target.value);
              field.handleChange(event.target.value);
            }}
            placeholder="http://127.0.0.1:4317"
          />
        </Field>}
      </form.Field>
      <form.Field name="token">
        {(field) => <Field label="Bearer token">
          <Input
            aria-label="Bearer token"
            type="password"
            autoComplete="new-password"
            value={field.state.value}
            disabled={phase === 'saving'}
            onChange={(event) => {
              updateField('token', event.target.value);
              field.handleChange(event.target.value);
            }}
            placeholder={config.connection.tokenConfigured ? 'Saved; enter a new token to replace' : 'Enter token'}
          />
        </Field>}
      </form.Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={phase !== 'idle'} onClick={() => void form.handleSubmit()}>
          {phase === 'idle' ? 'Save and test connection' : phase === 'testing' ? 'Testing…' : 'Saving…'}
        </Button>
        {health && <span className="text-sm text-stone-600" role="status">{health}</span>}
      </div>
    </CardContent>
  </Card>;
}
