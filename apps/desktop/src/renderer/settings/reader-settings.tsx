import { useForm, useStore } from '@tanstack/react-form';
import { useAtomValue, useSetAtom, useAtom, useStore as useJotaiStore } from 'jotai';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { ReaderProfile } from '../../shared/ipc.js';
import { noticeAtom, errorAtom } from '../shell/shell-state.js';
import { desktopConfigAtom, desktopConfigStatusAtom } from '../shell/local-config-state.js';
import {
  applyExecutableSelection,
  createInitialReaderValues,
  createNewReaderValues,
  deleteReaderProfiles,
  readerFormValuesForProfile,
  readerDefaultIsDirty,
  readerSettingsDraftAtom,
  readerValidationError,
  reconcileReaderFormAfterListWrite,
  upsertReaderProfile,
} from './reader-settings-state.js';
import type {
  ReaderFormValues,
  ReaderListWrite,
  ReaderSettingsDraft,
} from './reader-settings-state.js';
import { errorMessage, Field, Check } from './settings-common.js';

export function ReaderSettings({ className }: { className?: string }) {
  const config = useAtomValue(desktopConfigAtom);
  const configStatus = useAtomValue(desktopConfigStatusAtom);
  const [draft, setDraft] = useAtom(readerSettingsDraftAtom);
  useEffect(() => {
    if (configStatus === 'ready' && !draft) {
      const values = createInitialReaderValues(config.readers);
      setDraft({
        values,
        revision: 0,
        saving: false,
        defaultBaseline: values.reader.isDefault,
        defaultDirty: false,
        message: '',
      });
    }
  }, [config.readers, configStatus, draft, setDraft]);

  if (configStatus !== 'ready' || !draft) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle>External readers</CardTitle>
        </CardHeader>
        <CardContent>
          <p role="status" className="text-sm text-muted-foreground">
            Loading reader settings…
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <ReaderEditor
      key={`${draft.values.reader.id}\u0000${draft.revision}`}
      className={className}
      draft={draft}
    />
  );
}

function ReaderEditor({ className, draft }: { className?: string; draft: ReaderSettingsDraft }) {
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const config = useAtomValue(desktopConfigAtom);
  const setConfig = useSetAtom(desktopConfigAtom);
  const store = useJotaiStore();
  const setDraft = useSetAtom(readerSettingsDraftAtom);
  const pending = draft.saving;
  const message = draft.message;
  const setMessage = (next: string) =>
    setDraft((current) => (current ? { ...current, message: next } : current));
  const form = useForm({
    defaultValues: draft.values,
    validators: { onSubmit: ({ value }) => readerValidationError(value.reader) },
    onSubmitInvalid: ({ formApi }) => {
      const nextMessage =
        formApi.state.errors.find((error): error is string => typeof error === 'string') ?? '';
      setDraft((current) => (current ? { ...current, message: nextMessage } : current));
    },
    onSubmit: async ({ value }) => submitReader(value),
    listeners: {
      onChange: ({ formApi }) => {
        setDraft((current) =>
          current?.values.reader.id === formApi.state.values.reader.id
            ? {
                ...current,
                values: formApi.state.values,
                defaultDirty: readerDefaultIsDirty(formApi.state.values, current.defaultBaseline),
              }
            : current,
        );
      },
    },
  });
  const values = useStore(form.baseStore, (state) => state.values);
  const isDefaultDirty = draft.defaultDirty;

  const replaceDraft = (next: ReaderFormValues) => {
    setDraft((current) =>
      current
        ? {
            ...current,
            values: next,
            revision: current.revision + 1,
            defaultBaseline: next.reader.isDefault,
            defaultDirty: false,
          }
        : current,
    );
  };

  async function saveReaders(write: ReaderListWrite) {
    setDraft((current) => (current ? { ...current, saving: true } : current));
    try {
      const readers = await window.henshin.saveReaders(write.readers);
      setConfig((current) => ({ ...current, readers }));
      const current = store.get(readerSettingsDraftAtom);
      const result = reconcileReaderFormAfterListWrite(
        current?.values ?? form.state.values,
        current?.defaultDirty ?? isDefaultDirty,
        write,
      );
      if (result.resetBaseline || result.rebaseDefault) {
        replaceDraft(result.values);
      }
      setNotice('Reader settings saved on this device.');
      setMessage(write.deletedReaderId ? 'Reader deleted.' : 'Reader saved.');
    } catch (error) {
      const messageText = errorMessage(error);
      setError(messageText);
      setMessage(messageText);
      throw error;
    } finally {
      setDraft((current) => (current ? { ...current, saving: false } : current));
    }
  }

  async function submitReader(value: ReaderFormValues) {
    const saved = {
      ...value.reader,
      isDefault: config.readers.length === 0 || value.reader.isDefault,
      args: value.reader.mode === 'system' ? [] : value.readerArgs.split('\n').filter(Boolean),
    };
    setMessage('');
    try {
      await saveReaders({
        readers: upsertReaderProfile(config.readers, saved),
        submittedDraft: value,
        submittedDefaultDirty: isDefaultDirty,
        action: 'form',
      });
    } catch {
      // The save handler displays the error and leaves the form values untouched.
    }
  }

  const saveList = (
    readers: Array<ReaderProfile>,
    action: 'default' | 'delete',
    deletedReaderId?: string,
  ) => {
    void saveReaders({
      readers,
      deletedReaderId,
      submittedDraft: form.state.values,
      submittedDefaultDirty: isDefaultDirty,
      action,
    }).catch(() => undefined);
  };

  const addReader = () => replaceDraft(createNewReaderValues(config.readers.length === 0));
  const editReader = (reader: ReaderProfile) => replaceDraft(readerFormValuesForProfile(reader));
  const setDefaultReader = (reader: ReaderProfile) => {
    saveList(
      config.readers.map((candidate) => ({
        ...candidate,
        isDefault: candidate.id === reader.id,
      })),
      'default',
    );
  };
  const deleteReader = (reader: ReaderProfile) => {
    saveList(deleteReaderProfiles(config.readers, reader.id), 'delete', reader.id);
  };

  const chooseExecutable = async () => {
    const selectedReaderId = form.state.values.reader.id;
    try {
      const executable = await window.henshin.chooseExecutable();
      if (executable) {
        form.setFieldValue(
          'reader.executable',
          applyExecutableSelection(form.state.values, selectedReaderId, executable).reader
            .executable,
        );
      }
    } catch (error) {
      setError(errorMessage(error));
    }
  };

  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle>External readers</CardTitle>
            <CardDescription>Save device-specific apps used to open comic files.</CardDescription>
          </div>
          <Button variant="outline" disabled={pending} onClick={addReader}>
            Add reader
          </Button>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        {config.readers.map((reader) => (
          <div
            className="flex flex-wrap items-center gap-2 border-t border-border pt-3"
            key={reader.id}
          >
            <strong className="mr-auto">
              {reader.name}
              {reader.isDefault && (
                <span className="ml-2 rounded-full bg-muted px-2 py-1 text-xs">Default</span>
              )}
            </strong>
            <Button variant="ghost" size="sm" onClick={() => editReader(reader)}>
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => deleteReader(reader)}
            >
              Delete
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => setDefaultReader(reader)}
            >
              Set default
            </Button>
          </div>
        ))}

        <div className="grid gap-4 md:grid-cols-2">
          <form.Field name="reader.name">
            {(field) => (
              <Field label="Reader name">
                <Input
                  aria-label="Reader name"
                  required
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                />
              </Field>
            )}
          </form.Field>
          <form.Field name="reader.mode">
            {(field) => (
              <Field label="Mode">
                <Select
                  value={field.state.value}
                  onValueChange={(value) =>
                    field.handleChange(value === 'system' ? 'system' : 'executable')
                  }
                >
                  <SelectTrigger aria-label="Mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="executable">Executable</SelectItem>
                    <SelectItem value="system">System default app</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            )}
          </form.Field>
        </div>

        {values.reader.mode === 'executable' && (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <form.Field name="reader.executable">
                {(field) => (
                  <Field label="Executable path">
                    <Input
                      required
                      value={field.state.value ?? ''}
                      onChange={(event) => field.handleChange(event.target.value)}
                    />
                  </Field>
                )}
              </form.Field>
              <Button variant="outline" onClick={() => void chooseExecutable()}>
                Choose executable
              </Button>
            </div>
            <form.Field name="readerArgs">
              {(field) => (
                <Field label="Arguments (one per line)">
                  <Textarea
                    rows={3}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Executables receive the file path after these arguments. For a macOS .app
                    bundle, the file is opened with the app; configured arguments are passed after
                    --args and start a new instance. With no arguments, macOS may reuse a running
                    instance.
                  </p>
                </Field>
              )}
            </form.Field>
          </>
        )}

        <form.Field name="reader.isDefault">
          {(field) => (
            <Check
              label="Use as default reader"
              checked={field.state.value}
              onChange={(value) => field.handleChange(value)}
            />
          )}
        </form.Field>
        <div className="flex items-center gap-3">
          <Button disabled={pending} onClick={() => void form.handleSubmit()}>
            Save reader
          </Button>
          {message && (
            <span
              className={`text-sm ${message.startsWith('Enter ') || message.startsWith('Choose ') ? 'text-destructive' : 'text-muted-foreground'}`}
              role={
                message.startsWith('Enter ') || message.startsWith('Choose ') ? 'alert' : 'status'
              }
            >
              {message}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
