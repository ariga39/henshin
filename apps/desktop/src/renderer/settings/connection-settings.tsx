import { useForm } from '@tanstack/react-form';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import type { createStore } from 'jotai';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { noticeAtom, errorAtom } from '../shell/shell-state.js';
import {
  canChangeServer,
  connectionDraftAtom,
  connectionSavePendingAtom,
  refreshOptionalEhSettings,
} from './connection-settings-state.js';
import { sameServerOrigin } from '../domain/library-state.js';
import { useServerCache } from '../api/connection.js';
import { confirmBookDetailDraftDiscard } from '../detail/book-detail-actions.js';
import { desktopConfigAtom, desktopConfigStatusAtom } from '../shell/local-config-state.js';
import { errorMessage, Field } from './settings-common.js';

type ConnectionValues = { connectionUrl: string; token: string };
type Phase = 'idle' | 'testing';

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export function ConnectionSettings({
  serverStore,
}: {
  serverStore?: ReturnType<typeof createStore>;
}) {
  const connectionSavePending = useAtomValue(connectionSavePendingAtom);
  const serverCache = useServerCache();
  const store = useStore();
  const activeServerStore = serverStore ?? store;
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

  useLayoutEffect(() => {
    activeOrigin.current = originOf(config.connection.url);
  }, [config.connection.url]);

  const form = useForm({
    defaultValues: { connectionUrl: draft.connectionUrl, token: '' } satisfies ConnectionValues,
    onSubmit: async ({ value }) => {
      setError('');
      setHealth('');
      const currentUrl = config.connection.url;
      const currentOrigin = originOf(currentUrl);
      if (
        !canChangeServer(currentUrl, value.connectionUrl, () =>
          confirmBookDetailDraftDiscard(activeServerStore),
        )
      ) {
        return;
      }

      const generation = ++requestGeneration.current;
      const submitted = { ...value };
      const isCurrent = () =>
        mounted.current &&
        requestGeneration.current === generation &&
        form.state.values.connectionUrl === submitted.connectionUrl &&
        form.state.values.token === submitted.token &&
        activeOrigin.current === currentOrigin;

      setPhase('testing');
      try {
        const result = await window.henshin.testConnection({
          url: submitted.connectionUrl,
          token: submitted.token,
        });
        if (!isCurrent()) {
          return;
        }

        if (store.get(connectionSavePendingAtom)) {
          return;
        }
        store.set(connectionSavePendingAtom, true);
        let saved;
        try {
          saved = await window.henshin.saveConnection({
            url: submitted.connectionUrl,
            token: submitted.token,
          });
        } finally {
          store.set(connectionSavePendingAtom, false);
        }

        if (!sameServerOrigin(activeOrigin.current, saved.connection.url)) {
          serverCache.reset();
        }
        setConfig(saved);
        const stillCurrent = isCurrent();
        if (stillCurrent) {
          setDraft((current) => ({
            ...current,
            connectionUrl: saved.connection.url,
            connectionInitialized: true,
          }));
          form.reset({ connectionUrl: saved.connection.url, token: '' });
          setHealth(`Connected to ${result.serverId} · v${result.version}`);
          setNotice('Connection tested successfully.');
        }

        const origin = originOf(saved.connection.url);
        void serverCache
          .refreshRoots(origin)
          .catch((error: unknown) => setError(errorMessage(error)));
        await refreshOptionalEhSettings(() => serverCache.refreshEhSettings(origin));
      } catch (error) {
        if (isCurrent()) {
          setHealth('');
          setError(errorMessage(error));
        }
      } finally {
        if (mounted.current && requestGeneration.current === generation) {
          setPhase('idle');
        }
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
      setDraft((current) => ({
        ...current,
        connectionUrl: config.connection.url,
        connectionInitialized: true,
      }));
    }
  }, [config.connection.url, configStatus, draft.connectionInitialized, form, setDraft]);

  const invalidatePendingRequest = () => {
    requestGeneration.current += 1;
    setPhase('idle');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Server connection</CardTitle>
        <CardDescription>Connect this desktop to your Henshin server.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <form.Field name="connectionUrl">
          {(field) => (
            <Field label="Server URL">
              <Input
                aria-label="Server URL"
                value={field.state.value}
                onChange={(event) => {
                  invalidatePendingRequest();
                  setDraft((current) => ({
                    ...current,
                    connectionUrl: event.target.value,
                    connectionInitialized: true,
                  }));
                  field.handleChange(event.target.value);
                }}
                placeholder="http://127.0.0.1:4317"
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="token">
          {(field) => (
            <Field label="Bearer token">
              <Input
                aria-label="Bearer token"
                type="password"
                autoComplete="new-password"
                value={field.state.value}
                onChange={(event) => {
                  invalidatePendingRequest();
                  field.handleChange(event.target.value);
                }}
                placeholder={
                  config.connection.tokenConfigured
                    ? 'Saved; enter a new token to replace'
                    : 'Enter token'
                }
              />
            </Field>
          )}
        </form.Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={phase !== 'idle' || connectionSavePending}
            onClick={() => void form.handleSubmit()}
          >
            {connectionSavePending
              ? 'Saving…'
              : phase === 'testing'
                ? 'Testing…'
                : 'Save and test connection'}
          </Button>
          {health && (
            <span className="text-sm text-muted-foreground" role="status">
              {health}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
