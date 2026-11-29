import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom, useSetAtom } from 'jotai';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ReaderProfile } from '../../shared/ipc.js';
import { noticeAtom, errorAtom } from '../shell/shell-state.js';
import { desktopConfigQueryOptions } from '../domain/query-options.js';
import { applyExecutableSelection, createInitialReaderDraft, readerDraftAtom } from './reader-settings-state.js';
import { configQueryKey, emptyConfig, errorMessage, Field, Check } from './settings-common.js';
import type { Config } from './settings-common.js';

export function ReaderSettings({ className }: { className?: string }) {
  const queryClient = useQueryClient();
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const [draft, setDraft] = useAtom(readerDraftAtom);
  const [message, setMessage] = useState('');
  const configQuery = useQuery(desktopConfigQueryOptions());
  const config = configQuery.data ?? emptyConfig;

  useEffect(() => {
    if (!config.readers.length || draft.readerInitialized) { return; }
    const selected = config.readers.find((reader) => reader.isDefault) ?? config.readers[0];
    setDraft((current) => ({
      ...current,
      reader: selected,
      readerArgs: selected.args.join('\n'),
      readerInitialized: true,
    }));
  }, [config.readers, draft.readerInitialized, setDraft]);

  const saveMutation = useMutation({
    mutationFn: (readers: Array<ReaderProfile>) => window.henshin.saveReaders(readers),
    onSuccess: (readers) => {
      queryClient.setQueryData<Config>(configQueryKey, (current) => ({ ...(current ?? config), readers }));
      setNotice('Reader settings saved on this device.');
      setMessage('Reader saved.');
    },
    onError: (cause) => {
      const messageText = errorMessage(cause);
      setError(messageText);
      setMessage(messageText);
    },
  });

  const updateDraft = (reader: ReaderProfile) => {
    setDraft((current) => ({ ...current, reader, readerInitialized: true }));
  };
  const saveList = (readers: Array<ReaderProfile>) => saveMutation.mutate(readers);
  const saveReader = () => {
    const saved = {
      ...draft.reader,
      args: draft.reader.mode === 'system' ? [] : draft.readerArgs.split('\n').filter(Boolean),
    };
    const updatedReaders = [
      ...config.readers
        .filter((reader) => reader.id !== saved.id)
        .map((reader) => ({ ...reader, isDefault: saved.isDefault ? false : reader.isDefault })),
      saved,
    ];
    setMessage('');
    saveList(updatedReaders);
  };
  const addReader = () => {
    const fresh = createInitialReaderDraft();
    setDraft((current) => ({
      ...current,
      reader: {
        ...fresh.reader,
        isDefault: config.readers.length === 0,
      },
      readerArgs: '',
      readerInitialized: true,
    }));
  };
  const chooseExecutable = async () => {
    const selectedReaderId = draft.reader.id;
    try {
      const executable = await window.henshin.chooseExecutable();
      if (executable) {
        setDraft((current) => applyExecutableSelection(current, selectedReaderId, executable));
      }
    } catch (error) {
      setError(errorMessage(error));
    }
  };
  const editReader = (reader: ReaderProfile) => {
    setDraft((current) => ({
      ...current,
      reader,
      readerArgs: reader.args.join('\n'),
      readerInitialized: true,
    }));
  };

  return <Card className={className}>
    <CardHeader>
      <div className="flex items-center justify-between gap-3">
        <div>
          <CardTitle>External readers</CardTitle>
          <CardDescription>Save device-specific apps used to open comic files.</CardDescription>
        </div>
        <Button variant="outline" onClick={addReader}>Add reader</Button>
      </div>
    </CardHeader>
    <CardContent className="grid gap-4">
      {config.readers.map((reader) => (
        <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3" key={reader.id}>
          <strong className="mr-auto">
            {reader.name}
            {reader.isDefault && <span className="ml-2 rounded-full bg-stone-100 px-2 py-1 text-xs">Default</span>}
          </strong>
          <Button variant="ghost" size="sm" onClick={() => editReader(reader)}>Edit</Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={saveMutation.isPending}
            onClick={() => saveList(config.readers.filter((candidate) => candidate.id !== reader.id))}
          >
            Delete
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={saveMutation.isPending}
            onClick={() => saveList(config.readers.map((candidate) => ({
              ...candidate,
              isDefault: candidate.id === reader.id,
            })))}
          >
            Set default
          </Button>
        </div>
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Reader name">
          <Input
            aria-label="Reader name"
            value={draft.reader.name}
            onChange={(event) => updateDraft({ ...draft.reader, name: event.target.value })}
          />
        </Field>
        <Field label="Mode">
          <select
            className="settings-select h-10 rounded-md border border-stone-300 bg-white px-3 text-sm"
            value={draft.reader.mode}
            onChange={(event) => updateDraft({
              ...draft.reader,
              mode: event.target.value === 'system' ? 'system' : 'executable',
            })}
          >
            <option value="executable">Executable</option>
            <option value="system">System default app</option>
          </select>
        </Field>
      </div>

      {draft.reader.mode === 'executable' && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Executable path">
              <Input
                value={draft.reader.executable ?? ''}
                onChange={(event) => updateDraft({ ...draft.reader, executable: event.target.value })}
              />
            </Field>
            <Button variant="outline" onClick={() => void chooseExecutable()}>Choose executable</Button>
          </div>
          <Field label="Arguments (one per line; file path is appended)">
            <Textarea
              rows={3}
              value={draft.readerArgs}
              onChange={(event) => setDraft((current) => ({ ...current, readerArgs: event.target.value }))}
            />
          </Field>
        </>
      )}

      <Check
        label="Use as default reader"
        checked={draft.reader.isDefault}
        onChange={(isDefault) => updateDraft({ ...draft.reader, isDefault })}
      />
      <div className="flex items-center gap-3">
        <Button disabled={saveMutation.isPending} onClick={saveReader}>Save reader</Button>
        {message && <span className="text-sm text-stone-600" role="status">{message}</span>}
      </div>
    </CardContent>
  </Card>;
}
