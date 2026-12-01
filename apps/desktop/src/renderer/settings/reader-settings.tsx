import { useForm, useStore } from '@tanstack/react-form';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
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
import { useAtomValue, useSetAtom } from 'jotai';
import {
  applyExecutableSelection,
  createInitialReaderValues,
  createNewReaderValues,
  deleteReaderProfiles,
  readerFormValuesForProfile,
  readerValidationError,
  reconcileReaderFormAfterListWrite,
  upsertReaderProfile,
} from './reader-settings-state.js';
import type { ReaderFormValues, ReaderListWrite } from './reader-settings-state.js';
import { errorMessage, Field, Check } from './settings-common.js';

function useReaderForm(
  defaultValues: ReaderFormValues,
  onSubmit: (value: ReaderFormValues) => Promise<void>,
  onInvalid: (message: string) => void,
) {
  return useForm({
    defaultValues,
    validators: { onSubmit: ({ value }) => readerValidationError(value.reader) },
    onSubmitInvalid: ({ formApi }) => {
      onInvalid(
        formApi.state.errors.find((error): error is string => typeof error === 'string') ?? '',
      );
    },
    onSubmit: async ({ value }) => onSubmit(value),
  });
}

type ReaderFormApi = ReturnType<typeof useReaderForm>;

type ReaderSettingsController = {
  form: ReaderFormApi;
  readers: Array<ReaderProfile>;
  pending: boolean;
  message: string;
  addReader: () => void;
  editReader: (reader: ReaderProfile) => void;
  deleteReader: (reader: ReaderProfile) => void;
  setDefaultReader: (reader: ReaderProfile) => void;
};

const ReaderSettingsContext = createContext<ReaderSettingsController | null>(null);

export function ReaderSettingsProvider({ children }: PropsWithChildren) {
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const config = useAtomValue(desktopConfigAtom);
  const configStatus = useAtomValue(desktopConfigStatusAtom);
  const setConfig = useSetAtom(desktopConfigAtom);
  const [formDefaultValues, setFormDefaultValues] = useState(() => createNewReaderValues(false));
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const initialized = useRef(false);
  const submitReader = useRef<(value: ReaderFormValues) => Promise<void>>(async () => {});

  const form = useReaderForm(formDefaultValues, (value) => submitReader.current(value), setMessage);

  const resetForm = useCallback(
    (values: ReaderFormValues) => {
      form.update({ ...form.options, defaultValues: values });
      setFormDefaultValues(values);
      form.reset(values);
    },
    [form],
  );

  const rebaseDefault = useCallback(
    (isDefault: boolean) => {
      const nextDefaults = {
        ...formDefaultValues,
        reader: { ...formDefaultValues.reader, isDefault },
      };
      form.update({ ...form.options, defaultValues: nextDefaults });
      setFormDefaultValues(nextDefaults);
      form.setFieldValue('reader.isDefault', isDefault, { dontUpdateMeta: true });
      form.setFieldMeta('reader.isDefault', (meta) => ({ ...meta, isDirty: false }));
    },
    [form, formDefaultValues],
  );

  const saveReaders = useCallback(
    async (write: ReaderListWrite) => {
      setSaving(true);
      try {
        const readers = await window.henshin.saveReaders(write.readers);
        setConfig((current) => ({ ...current, readers }));
        const result = reconcileReaderFormAfterListWrite(
          form.state.values,
          form.getFieldMeta('reader.isDefault')?.isDirty ?? false,
          write,
        );
        if (result.resetBaseline) {
          resetForm(result.values);
        } else if (result.rebaseDefault) {
          rebaseDefault(result.values.reader.isDefault);
        }
        setNotice('Reader settings saved on this device.');
        setMessage(write.deletedReaderId ? 'Reader deleted.' : 'Reader saved.');
      } catch (error) {
        const messageText = errorMessage(error);
        setError(messageText);
        setMessage(messageText);
        throw error;
      } finally {
        setSaving(false);
      }
    },
    [form, rebaseDefault, resetForm, setConfig, setError, setNotice],
  );

  useEffect(() => {
    submitReader.current = async (value) => {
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
          submittedDefaultDirty: form.getFieldMeta('reader.isDefault')?.isDirty ?? false,
          action: 'form',
        });
      } catch {
        // The save handler displays the error and leaves the form values untouched.
      }
    };
  }, [config.readers, form, saveReaders]);

  useEffect(() => {
    if (configStatus !== 'ready' || initialized.current) {
      return;
    }
    initialized.current = true;
    if (form.state.isDirty || form.state.isTouched) {
      return;
    }
    const initial = createInitialReaderValues(config.readers);
    form.update({ ...form.options, defaultValues: initial });
    // oxlint-disable-next-line react/set-state-in-effect
    setFormDefaultValues(initial);
    form.reset(initial);
  }, [config.readers, configStatus, form]);

  const saveList = (
    readers: Array<ReaderProfile>,
    action: 'default' | 'delete',
    deletedReaderId?: string,
  ) => {
    void saveReaders({
      readers,
      deletedReaderId,
      submittedDraft: form.state.values,
      submittedDefaultDirty: form.getFieldMeta('reader.isDefault')?.isDirty ?? false,
      action,
    }).catch(() => undefined);
  };

  const addReader = () => {
    const next = createNewReaderValues(config.readers.length === 0);
    resetForm(next);
  };

  const editReader = (reader: ReaderProfile) => resetForm(readerFormValuesForProfile(reader));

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

  return (
    <ReaderSettingsContext.Provider
      value={{
        form,
        readers: config.readers,
        pending: saving || configStatus !== 'ready',
        message,
        addReader,
        editReader,
        deleteReader,
        setDefaultReader,
      }}
    >
      {children}
    </ReaderSettingsContext.Provider>
  );
}

export function ReaderSettings({ className }: { className?: string }) {
  const controller = useContext(ReaderSettingsContext);
  if (!controller) {
    throw new Error('ReaderSettings must be rendered inside ReaderSettingsProvider.');
  }
  const { form, readers, pending, message, addReader, editReader, deleteReader, setDefaultReader } =
    controller;
  const setError = useSetAtom(errorAtom);
  const values = useStore(form.baseStore, (state) => state.values);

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
        {readers.map((reader) => (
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
