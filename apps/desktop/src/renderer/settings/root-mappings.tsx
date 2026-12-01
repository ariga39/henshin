import { useAtomValue, useSetAtom } from 'jotai';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';
import { useRoots } from '../api/roots.js';
import { desktopConfigAtom } from '../shell/local-config-state.js';
import { errorMessage } from './settings-common.js';

export function RootMappings() {
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const config = useAtomValue(desktopConfigAtom);
  const setConfig = useSetAtom(desktopConfigAtom);
  const [saving, setSaving] = useState(false);
  const origin = getServerOrigin(config.connection.url);
  const connected = Boolean(origin && config.connection.tokenConfigured);
  const rootsQuery = useRoots(origin, connected);
  const roots = rootsQuery.data ?? [];

  const saveMapping = async (rootId: string, folder: string) => {
    setSaving(true);
    try {
      const mappings = await window.henshin.mapRoot(rootId, folder);
      setConfig((current) => ({ ...current, mappings }));
      setNotice('Local folder mapping saved on this device.');
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const chooseFolder = async (rootId: string) => {
    setError('');
    setNotice('');
    try {
      const folder = await window.henshin.chooseDirectory();
      if (folder) {
        await saveMapping(rootId, folder);
      }
    } catch (error) {
      setError(errorMessage(error));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Local root mappings</CardTitle>
        <CardDescription>
          Choose the local folder that corresponds to each server root.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {!connected ? (
          <p className="text-sm text-muted-foreground">Connect to the server to load roots.</p>
        ) : rootsQuery.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading roots…
          </p>
        ) : rootsQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load roots:{' '}
            {rootsQuery.error instanceof Error
              ? rootsQuery.error.message
              : String(rootsQuery.error)}
          </p>
        ) : roots.length === 0 ? (
          <p className="text-sm text-muted-foreground">No server roots configured.</p>
        ) : (
          roots.map((root) => (
            <div
              className="flex flex-wrap items-center gap-3 border-t border-border pt-3"
              key={root.id}
            >
              <strong className="min-w-32 flex-1">{root.label}</strong>
              <span className="min-w-36 flex-1 break-all text-sm text-muted-foreground">
                {config.mappings[root.id] || 'Not mapped'}
              </span>
              <Button
                variant="outline"
                disabled={saving}
                onClick={() => void chooseFolder(root.id)}
              >
                Choose local folder
              </Button>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function getServerOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}
