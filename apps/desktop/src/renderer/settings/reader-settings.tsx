import { useForm, useStore } from '@tanstack/react-form';
import { useIsMutating, useMutation } from '@tanstack/react-query';
import { useAtom, useAtomValue, useSetAtom, useStore as useAtomStore } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ReaderProfile } from '../../shared/ipc.js';
import { noticeAtom, errorAtom } from '../shell/shell-state.js';
import { desktopConfigAtom, desktopConfigStatusAtom } from '../shell/local-config-state.js';
import { applyExecutableSelection, applyReaderListDefaultSelection, createInitialReaderValues, createNewReaderValues, deleteReaderProfiles, readerDraftAtom, readerFormValuesEqual, readerFormValuesForProfile, readerListMutationKey, readerValidationError, reconcileReaderSnapshotAfterSave, restoreReaderDraftSnapshot, upsertReaderProfile } from './reader-settings-state.js';
import type { ReaderFormValues } from './reader-settings-state.js';
import { errorMessage, Field, Check } from './settings-common.js';

type ReaderListWrite = {
  readers: Array<ReaderProfile>;
  deletedReaderId?: string;
  submittedDraft: ReaderFormValues;
  action: 'form' | 'default' | 'delete';
};

export function ReaderSettings({ className }: { className?: string }) {
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const [draft, setDraft] = useAtom(readerDraftAtom);
  const [message, setMessage] = useState('');
  const config = useAtomValue(desktopConfigAtom);
  const configStatus = useAtomValue(desktopConfigStatusAtom);
  const setConfig = useSetAtom(desktopConfigAtom);
  const atomStore = useAtomStore();
  const [initialValues] = useState(() => draft
    ? restoreReaderDraftSnapshot(draft, config.readers)
    : createInitialReaderValues(config.readers));
  const previousReaders = useRef(config.readers);
  const isReaderWritePending = useIsMutating({ mutationKey: readerListMutationKey }) > 0;
  const form = useForm({
    defaultValues: initialValues,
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
        setDraft({
          values: value,
          defaultFieldDirty: form.getFieldMeta('reader.isDefault')?.isDirty ?? false,
        });
        await saveMutation.mutateAsync({
          readers: upsertReaderProfile(config.readers, saved),
          submittedDraft: value,
          action: 'form',
        });
      } catch {
        // The mutation error handler displays the error and leaves the form values untouched.
      }
    },
  });
  const clearValidation = () => {
    setMessage('');
    form.setErrorMap({});
  };
  const values = useStore(form.baseStore, (state) => state.values);
  const isDefaultFieldDirty = useStore(form.baseStore, (state) => state.fieldMetaBase['reader.isDefault']?.isDirty ?? false);
  const isFormDirty = useStore(form.store, (state) => state.isDirty);

  const saveMutation = useMutation({
    mutationKey: readerListMutationKey,
    mutationFn: ({ readers }: ReaderListWrite) => window.henshin.saveReaders(readers),
    onSuccess: (readers, variables) => {
      const currentSnapshot = atomStore.get(readerDraftAtom);
      const snapshotMatchesSubmission = currentSnapshot !== null
        && readerFormValuesEqual(currentSnapshot.values, variables.submittedDraft);
      setConfig((current) => ({ ...current, readers }));
      setDraft((current) => reconcileReaderSnapshotAfterSave(
        current,
        variables.submittedDraft,
        readers,
        variables.action,
        variables.deletedReaderId,
      ));
      if (variables.action === 'form' && variables.submittedDraft
        && readerFormValuesEqual(form.state.values, variables.submittedDraft)
        && snapshotMatchesSubmission) {
        const savedReader = readers.find((reader) => reader.id === variables.submittedDraft.reader.id);
        if (savedReader) {
          const baseline = readerFormValuesForProfile(savedReader);
          form.reset(baseline);
          setDraft((current) => current && readerFormValuesEqual(current.values, variables.submittedDraft)
            ? { values: baseline, defaultFieldDirty: false }
            : current);
        }
      } else if (variables.action === 'default' && variables.submittedDraft
        && form.state.values.reader.id === variables.submittedDraft.reader.id
        && form.state.values.reader.isDefault === variables.submittedDraft.reader.isDefault
        && currentSnapshot?.values.reader.id === variables.submittedDraft.reader.id
        && currentSnapshot.values.reader.isDefault === variables.submittedDraft.reader.isDefault) {
        const defaults = form.options.defaultValues ?? initialValues;
        form.update({
          ...form.options,
          defaultValues: { ...defaults, reader: { ...defaults.reader, isDefault: variables.submittedDraft.reader.isDefault } },
        });
        form.setFieldMeta('reader.isDefault', (meta) => ({ ...meta, isDirty: false }));
      }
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
    if (configStatus !== 'ready' || draft || !config.readers.length || isFormDirty) { return; }
    const initial = createInitialReaderValues(config.readers);
    form.reset(initial);
    setDraft({ values: initial, defaultFieldDirty: false });
  }, [config.readers, configStatus, draft, form, isFormDirty, setDraft]);

  useEffect(() => {
    if (!draft && !isFormDirty && configStatus !== 'ready') { return; }
    if (!draft && !isFormDirty && config.readers.length) { return; }
    setDraft((current) => {
      const next = { values, defaultFieldDirty: isDefaultFieldDirty };
      if (current && readerFormValuesEqual(current.values, values) && current.defaultFieldDirty === next.defaultFieldDirty) { return current; }
      return next;
    });
  }, [config.readers.length, configStatus, draft, isDefaultFieldDirty, isFormDirty, setDraft, values]);

  useEffect(() => {
    if (draft?.defaultFieldDirty === undefined) { return; }
    const current = form.getFieldMeta('reader.isDefault')?.isDirty ?? false;
    if (current !== draft.defaultFieldDirty) {
      form.setFieldMeta('reader.isDefault', (meta) => ({ ...meta, isDirty: draft.defaultFieldDirty }));
    }
  }, [draft?.defaultFieldDirty, form]);

  useEffect(() => {
    if (previousReaders.current === config.readers) { return; }
    const priorReaders = previousReaders.current;
    previousReaders.current = config.readers;
    const selectedId = form.state.values.reader.id;
    const wasSaved = priorReaders.some((reader) => reader.id === selectedId);
    const isStillSaved = config.readers.some((reader) => reader.id === selectedId);
    if (wasSaved && !isStillSaved) {
      const fresh = createNewReaderValues(config.readers.length === 0);
      form.reset(fresh);
      setDraft({ values: fresh, defaultFieldDirty: false });
      return;
    }
    const savedReader = config.readers.find((reader) => reader.id === selectedId);
    if (savedReader && !isDefaultFieldDirty && form.state.values.reader.isDefault !== savedReader.isDefault) {
      form.setFieldValue('reader.isDefault', savedReader.isDefault, { dontUpdateMeta: true });
      const defaults = form.options.defaultValues ?? initialValues;
      form.update({
        ...form.options,
        defaultValues: { ...defaults, reader: { ...defaults.reader, isDefault: savedReader.isDefault } },
      });
      form.setFieldMeta('reader.isDefault', (meta) => ({ ...meta, isDirty: false }));
    }
  }, [config.readers, form, initialValues, isDefaultFieldDirty, setDraft]);

  const saveList = (readers: Array<ReaderProfile>, action: 'default' | 'delete', deletedReaderId?: string) => {
    const submittedDraft = form.state.values;
    setDraft({
      values: submittedDraft,
      defaultFieldDirty: form.getFieldMeta('reader.isDefault')?.isDirty ?? false,
    });
    saveMutation.mutate({ readers, deletedReaderId, submittedDraft, action });
  };
  const setDefaultReader = (reader: ReaderProfile) => {
    const next = applyReaderListDefaultSelection(form.state.values, reader.id);
    if (next.reader.isDefault !== form.state.values.reader.isDefault) {
      form.setFieldValue('reader.isDefault', next.reader.isDefault);
    }
    saveList(config.readers.map((candidate) => ({
      ...candidate,
      isDefault: candidate.id === reader.id,
    })), 'default');
  };
  const addReader = () => {
    const next = createInitialReaderValues();
    next.reader.isDefault = config.readers.length === 0;
    form.reset(next);
    setDraft({ values: next, defaultFieldDirty: false });
  };
  const chooseExecutable = async () => {
    const selectedReaderId = form.state.values.reader.id;
    setDraft({ values: form.state.values, defaultFieldDirty: isDefaultFieldDirty });
    try {
      const executable = await window.henshin.chooseExecutable();
      const current = form.state.values;
      if (executable) {
        if (current.reader.id === selectedReaderId) {
          clearValidation();
          form.setFieldValue('reader.executable', executable);
        }
        setDraft((latest) => applyExecutableSelection(latest, selectedReaderId, executable));
      }
    } catch (error) {
      setError(errorMessage(error));
    }
  };
  const editReader = (reader: ReaderProfile) => {
    const next = readerFormValuesForProfile(reader);
    form.reset(next);
    setDraft({ values: next, defaultFieldDirty: false });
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
            onClick={() => saveList(deleteReaderProfiles(config.readers, reader.id), 'delete', reader.id)}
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
              onChange={(event) => {
                clearValidation();
                field.handleChange(event.target.value);
              }}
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
                clearValidation();
                field.handleChange(mode);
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
                  onChange={(event) => {
                    clearValidation();
                    field.handleChange(event.target.value);
                  }}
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
                  clearValidation();
                  field.handleChange(event.target.value);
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
          onChange={(value) => {
            clearValidation();
            field.handleChange(value);
          }}
        />}
      </form.Field>
      <div className="flex items-center gap-3">
        <Button disabled={isReaderWritePending} onClick={() => void form.handleSubmit()}>Save reader</Button>
        {message && <span className={`text-sm ${message.startsWith('Enter ') || message.startsWith('Choose ') ? 'text-red-700' : 'text-stone-600'}`} role={message.startsWith('Enter ') || message.startsWith('Choose ') ? 'alert' : 'status'}>{message}</span>}
      </div>
    </CardContent>
  </Card>;
}
