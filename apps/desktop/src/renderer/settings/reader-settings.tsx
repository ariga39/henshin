import { useForm, useStore } from '@tanstack/react-form';
import { useIsMutating, useMutation } from '@tanstack/react-query';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ReaderProfile } from '../../shared/ipc.js';
import { noticeAtom, errorAtom } from '../shell/shell-state.js';
import { desktopConfigAtom } from '../shell/local-config-state.js';
import { applyExecutableSelection, applyReaderListDefaultSelection, createInitialReaderDraft, deleteReaderProfiles, readerDraftAtom, readerListMutationKey, readerValidationError, reconcileReaderDraftAfterSave, upsertReaderProfile } from './reader-settings-state.js';
import type { ReaderDraft } from './reader-settings-state.js';
import { errorMessage, Field, Check } from './settings-common.js';

export function ReaderSettings({ className }: { className?: string }) {
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const [draft, setDraft] = useAtom(readerDraftAtom);
  const [message, setMessage] = useState('');
  const config = useAtomValue(desktopConfigAtom);
  const setConfig = useSetAtom(desktopConfigAtom);
  const isReaderWritePending = useIsMutating({ mutationKey: readerListMutationKey }) > 0;
  const form = useForm({
    defaultValues: draft,
    validators: {
      onSubmit: ({ value }) => readerValidationError(value.reader),
    },
    onSubmitInvalid: ({ formApi }) => {
      setMessage(formApi.state.errors.find((error): error is string => typeof error === 'string') ?? '');
    },
    onSubmit: async ({ value }) => {
      const saved = {
        ...value.reader,
        args: value.reader.mode === 'system' ? [] : value.readerArgs.split('\n').filter(Boolean),
      };
      setMessage('');
      try {
        await saveMutation.mutateAsync({
          readers: upsertReaderProfile(config.readers, saved),
          submittedDraft: { ...value, readerInitialized: true },
          previousReaders: config.readers,
        });
      } catch {
        // The mutation error handler displays the error and leaves the form values untouched.
      }
    },
  });
  const values = useStore(form.baseStore, (state) => state.values);

  const saveMutation = useMutation({
    mutationKey: readerListMutationKey,
    mutationFn: ({ readers }: { readers: Array<ReaderProfile>; deletedReaderId?: string; submittedDraft: ReaderDraft; previousReaders: Array<ReaderProfile> }) => window.henshin.saveReaders(readers),
    onSuccess: (readers, variables) => {
      setConfig((current) => ({ ...current, readers }));
      setDraft((current) => reconcileReaderDraftAfterSave(
        current,
        variables.submittedDraft,
        variables.previousReaders,
        readers,
        variables.deletedReaderId,
      ));
      setNotice('Reader settings saved on this device.');
      setMessage(variables.deletedReaderId ? 'Reader deleted.' : 'Reader saved.');
    },
    onError: (cause) => {
      const messageText = errorMessage(cause);
      setError(messageText);
      setMessage(messageText);
    },
  });

  useEffect(() => {
    if (!config.readers.length || draft.readerInitialized) { return; }
    const selected = config.readers.find((reader) => reader.isDefault) ?? config.readers[0];
    const initial = { reader: selected, readerArgs: selected.args.join('\n'), readerInitialized: true };
    form.reset(initial);
    setDraft(initial);
  }, [config.readers, draft.readerInitialized, form, setDraft]);

  useEffect(() => {
    if (draft.reader.id !== values.reader.id) {
      form.reset(draft);
      return;
    }
    if (draft.reader.isDefault !== values.reader.isDefault) {
      form.setFieldValue('reader.isDefault', draft.reader.isDefault);
    }
    if (draft.reader.executable !== values.reader.executable) {
      form.setFieldValue('reader.executable', draft.reader.executable);
    }
  }, [draft, form, values]);

  const updateReaderField = <K extends 'name' | 'mode' | 'executable' | 'isDefault'>(
    key: K,
    value: ReaderProfile[K],
    updateForm: () => void,
  ) => {
    const readerId = form.state.values.reader.id;
    updateForm();
    setDraft((current) => current.reader.id === readerId
      ? { ...current, reader: { ...current.reader, [key]: value }, readerInitialized: true }
      : current);
  };

  const saveList = (readers: Array<ReaderProfile>, deletedReaderId?: string) => saveMutation.mutate({
    readers,
    deletedReaderId,
    submittedDraft: { ...form.state.values, readerInitialized: true },
    previousReaders: config.readers,
  });
  const setDefaultReader = (reader: ReaderProfile) => {
    if (form.state.values.reader.id === reader.id) {
      form.setFieldValue('reader.isDefault', true);
    }
    setDraft((current) => applyReaderListDefaultSelection(current, reader.id));
    saveList(config.readers.map((candidate) => ({
      ...candidate,
      isDefault: candidate.id === reader.id,
    })));
  };
  const addReader = () => {
    const fresh = createInitialReaderDraft();
    const next = {
      ...fresh,
      reader: { ...fresh.reader, isDefault: config.readers.length === 0 },
      readerInitialized: true,
    };
    form.reset(next);
    setDraft(next);
  };
  const chooseExecutable = async () => {
    const selectedReaderId = form.state.values.reader.id;
    try {
      const executable = await window.henshin.chooseExecutable();
      const current = form.state.values;
      if (executable) {
        setDraft((latest) => applyExecutableSelection(latest, selectedReaderId, executable));
        if (current.reader.id === selectedReaderId) {
          form.setFieldValue('reader.executable', executable);
        }
      }
    } catch (error) {
      setError(errorMessage(error));
    }
  };
  const editReader = (reader: ReaderProfile) => {
    const next = { reader, readerArgs: reader.args.join('\n'), readerInitialized: true };
    form.reset(next);
    setDraft(next);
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
            disabled={isReaderWritePending}
            onClick={() => saveList(deleteReaderProfiles(config.readers, reader.id), reader.id)}
          >
            Delete
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={isReaderWritePending}
            onClick={() => setDefaultReader(reader)}
          >
            Set default
          </Button>
        </div>
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        <form.Field name="reader.name">
          {(field) => <Field label="Reader name">
            <Input
              aria-label="Reader name"
              required
              value={field.state.value}
              onChange={(event) => updateReaderField('name', event.target.value, () => field.handleChange(event.target.value))}
            />
          </Field>}
        </form.Field>
        <form.Field name="reader.mode">
          {(field) => <Field label="Mode">
            <select
              className="h-10 rounded-md border border-stone-300 bg-white px-3 text-sm"
              value={field.state.value}
              onChange={(event) => {
                const mode = event.target.value === 'system' ? 'system' : 'executable';
                updateReaderField('mode', mode, () => field.handleChange(mode));
              }}
            >
              <option value="executable">Executable</option>
              <option value="system">System default app</option>
            </select>
          </Field>}
        </form.Field>
      </div>

      {values.reader.mode === 'executable' && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <form.Field name="reader.executable">
              {(field) => <Field label="Executable path">
                <Input
                  required
                  value={field.state.value ?? ''}
                  onChange={(event) => updateReaderField('executable', event.target.value, () => field.handleChange(event.target.value))}
                />
              </Field>}
            </form.Field>
            <Button variant="outline" onClick={() => void chooseExecutable()}>Choose executable</Button>
          </div>
          <form.Field name="readerArgs">
            {(field) => <Field label="Arguments (one per line)">
              <Textarea
                rows={3}
                value={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.value);
                  const readerId = form.state.values.reader.id;
                  setDraft((current) => current.reader.id === readerId
                    ? { ...current, readerArgs: event.target.value, readerInitialized: true }
                    : current);
                }}
              />
              <p className="mt-1 text-xs text-stone-600">
                Executables receive the file path after these arguments. For a macOS .app bundle, the file is opened with the app; configured arguments are passed after --args and start a new instance. With no arguments, macOS may reuse a running instance.
              </p>
            </Field>}
          </form.Field>
        </>
      )}

      <form.Field name="reader.isDefault">
        {(field) => <Check
          label="Use as default reader"
          checked={field.state.value}
          onChange={(value) => updateReaderField('isDefault', value, () => field.handleChange(value))}
        />}
      </form.Field>
      <div className="flex items-center gap-3">
        <Button disabled={isReaderWritePending} onClick={() => void form.handleSubmit()}>Save reader</Button>
        {message && <span className={`text-sm ${message.startsWith('Enter ') || message.startsWith('Choose ') ? 'text-red-700' : 'text-stone-600'}`} role={message.startsWith('Enter ') || message.startsWith('Choose ') ? 'alert' : 'status'}>{message}</span>}
      </div>
    </CardContent>
  </Card>;
}
