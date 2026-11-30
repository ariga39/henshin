import { useForm, useStore as useFormStore } from '@tanstack/react-form';
import { useAtomValue, useStore } from 'jotai';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { Textarea } from '../../components/ui/textarea.js';
import { bookDetailDirtyAtom, bookDetailPersonalDraftAtom, detailBusyAtom, detailBusyScope } from './book-detail-state.js';
import type { BookDetailPersonalField } from './book-detail-state.js';
import { captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { effectiveTagOrigins, isComposingEnter } from '../domain/library-state.js';
import type { EntryPersonalFields } from '../domain/library-state.js';
import { useSavePersonalEntry } from '../api/books.js';
import { addLibraryTagFilter } from '../library/library-browse-state.js';
import type { LibraryEntry } from '../api/queries.js';

const personalFields = ['customTitle', 'note', 'localTags', 'hiddenTags'] as const satisfies ReadonlyArray<BookDetailPersonalField>;

export function BookDetailPersonal({ origin, book, version }: { origin: string; book: LibraryEntry; version: LibraryEntry }) {
  const store = useStore();
  const snapshot = useAtomValue(bookDetailPersonalDraftAtom);
  const { customTitle, hiddenTags, localTags, note } = book;
  const initial = useMemo(() => ({
    customTitle: customTitle ?? '',
    note: note ?? '',
    localTags: [...(localTags ?? [])],
    hiddenTags: [...(hiddenTags ?? [])],
  }), [customTitle, hiddenTags, localTags, note]);
  const savedDraft = snapshot?.origin === origin && snapshot.entryId === book.id ? snapshot : null;
  const [tagInput, setTagInput] = useState('');
  const hydrated = useRef(false);
  const appliedInitial = useRef(initial);
  const appliedDirtyFields = useRef<Array<BookDetailPersonalField>>([]);
  const mounted = useRef(false);
  const mutation = useSavePersonalEntry();
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => save(value),
    listeners: {
      onChange: ({ formApi }) => {
        const scope = { origin, entryId: book.id };
        const values = clonePersonalValues(formApi.state.values);
        const dirtyFields = personalFields.filter((field) => formApi.getFieldMeta(field)?.isDirty);
        setPersonalDraft(store, { ...scope, values, dirtyFields });
        store.set(bookDetailDirtyAtom, { ...scope, dirty: dirtyFields.length > 0 });
      },
    },
  });
  const values = useFormStore(form.store, (state) => state.values);
  const isDirty = useFormStore(form.store, (state) => state.isDirty);
  const busyState = useAtomValue(detailBusyAtom)[detailBusyScope(origin, book.id)];
  const saving = Boolean(busyState?.save);
  const attaching = Boolean(busyState?.attach);
  const disabled = attaching;
  const tags = effectiveTagOrigins({ ehTags: version.ehTags ?? [], localTags: values.localTags, hiddenTags: values.hiddenTags });

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    const scope = { origin, entryId: book.id };
    if (!hydrated.current) {
      hydrated.current = true;
      appliedInitial.current = initial;
      appliedDirtyFields.current = savedDraft?.dirtyFields ?? [];
      if (savedDraft?.dirtyFields.length) {
        const dirtyFields = new Set(savedDraft.dirtyFields);
        if (dirtyFields.has('customTitle')) { form.setFieldValue('customTitle', savedDraft.values.customTitle); }
        if (dirtyFields.has('note')) { form.setFieldValue('note', savedDraft.values.note); }
        if (dirtyFields.has('localTags')) { form.setFieldValue('localTags', [...savedDraft.values.localTags]); }
        if (dirtyFields.has('hiddenTags')) { form.setFieldValue('hiddenTags', [...savedDraft.values.hiddenTags]); }
      }
      const dirtyFields = personalFields.filter((field) => form.getFieldMeta(field)?.isDirty);
      setPersonalDraft(store, { ...scope, values: clonePersonalValues(form.state.values), dirtyFields });
      store.set(bookDetailDirtyAtom, { ...scope, dirty: dirtyFields.length > 0 });
      return;
    }
    const baselineChanged = !samePersonalValues(appliedInitial.current, initial);
    const acknowledged = appliedDirtyFields.current.some((field) => !savedDraft?.dirtyFields.includes(field));
    appliedDirtyFields.current = savedDraft?.dirtyFields ?? [];
    if (baselineChanged || acknowledged) {
      appliedInitial.current = initial;
      form.reset(initial);
      if (savedDraft?.dirtyFields.length) {
        const dirtyFields = new Set(savedDraft.dirtyFields);
        if (dirtyFields.has('customTitle')) { form.setFieldValue('customTitle', savedDraft.values.customTitle); }
        if (dirtyFields.has('note')) { form.setFieldValue('note', savedDraft.values.note); }
        if (dirtyFields.has('localTags')) { form.setFieldValue('localTags', [...savedDraft.values.localTags]); }
        if (dirtyFields.has('hiddenTags')) { form.setFieldValue('hiddenTags', [...savedDraft.values.hiddenTags]); }
      }
      const dirtyFields = personalFields.filter((field) => form.getFieldMeta(field)?.isDirty);
      setPersonalDraft(store, { ...scope, values: clonePersonalValues(form.state.values), dirtyFields });
      store.set(bookDetailDirtyAtom, { ...scope, dirty: dirtyFields.length > 0 });
      return;
    }
    if (!isDirty) {
      form.reset(initial);
      setPersonalDraft(store, { ...scope, values: clonePersonalValues(initial), dirtyFields: [] });
      store.set(bookDetailDirtyAtom, { ...scope, dirty: false });
    } else {
      const dirtyFields = personalFields.filter((field) => form.getFieldMeta(field)?.isDirty);
      setPersonalDraft(store, { ...scope, values: clonePersonalValues(form.state.values), dirtyFields });
      store.set(bookDetailDirtyAtom, { ...scope, dirty: dirtyFields.length > 0 });
    }
  }, [book.id, form, initial, isDirty, origin, savedDraft, store]);

  async function save(submitted: EntryPersonalFields) {
    const patch: Partial<EntryPersonalFields> = {};
    if (form.getFieldMeta('customTitle')?.isDirty) { patch.customTitle = submitted.customTitle; }
    if (form.getFieldMeta('note')?.isDirty) { patch.note = submitted.note; }
    if (form.getFieldMeta('localTags')?.isDirty) { patch.localTags = [...submitted.localTags]; }
    if (form.getFieldMeta('hiddenTags')?.isDirty) { patch.hiddenTags = [...submitted.hiddenTags]; }
    if (!Object.keys(patch).length) { return; }

    const action = captureBookDetailAction(store, origin, book.id);
    const submittedCopy = clonePersonalValues(submitted);
    let updated: LibraryEntry;
    try {
      updated = await mutation.mutateAsync({
        action: { origin: action.origin, entryId: action.entryId, isCurrent: () => isCurrentBookDetailAction(store, action) },
        patch,
      });
    } catch {
      return;
    }
    if (!mounted.current || !isCurrentBookDetailAction(store, action)) { return; }
    const latestDraft = store.get(bookDetailPersonalDraftAtom);
    const remountedDraft = latestDraft?.origin === origin && latestDraft.entryId === book.id ? latestDraft : null;
    const latest = clonePersonalValues(remountedDraft?.values ?? form.state.values);
    const fieldsChangedSinceSubmit = remountedDraft?.dirtyFields ?? personalFields.filter((field) => {
      if (field === 'localTags' || field === 'hiddenTags') { return !sameTags(latest[field], submittedCopy[field]); }
      return latest[field] !== submittedCopy[field];
    });
    const next = personalValues(updated);
    form.reset(next);
    if (fieldsChangedSinceSubmit.includes('customTitle')) { form.setFieldValue('customTitle', latest.customTitle); }
    if (fieldsChangedSinceSubmit.includes('note')) { form.setFieldValue('note', latest.note); }
    if (fieldsChangedSinceSubmit.includes('localTags')) { form.setFieldValue('localTags', latest.localTags); }
    if (fieldsChangedSinceSubmit.includes('hiddenTags')) { form.setFieldValue('hiddenTags', latest.hiddenTags); }
    const dirtyFields = personalFields.filter((field) => form.getFieldMeta(field)?.isDirty);
    store.set(bookDetailPersonalDraftAtom, { origin, entryId: book.id, values: clonePersonalValues(form.state.values), dirtyFields });
    store.set(bookDetailDirtyAtom, { origin, entryId: book.id, dirty: dirtyFields.length > 0 });
  }

  const addTag = (tag: string) => {
    if (!values.localTags.includes(tag)) { form.setFieldValue('localTags', [...values.localTags, tag]); }
  };

  return <section className="my-4 grid gap-3 border-t border-stone-200 pt-4" aria-labelledby="personal-heading">
    <form.Field name="localTags">{() => null}</form.Field>
    <form.Field name="hiddenTags">{() => null}</form.Field>
    <h3 id="personal-heading" className="m-0 text-base font-semibold">Personal details {isDirty && <Badge>Unsaved changes</Badge>}</h3>
    <div className="grid gap-1.5">
      <Label htmlFor="detail-custom-title">Custom title</Label>
      <form.Field name="customTitle">{(field) => <Input id="detail-custom-title" value={field.state.value} disabled={disabled}
        onChange={(event) => field.handleChange(event.target.value)} placeholder="Use source title when empty" />}</form.Field>
    </div>
    <div className="grid gap-1.5">
      <Label htmlFor="detail-note">Note</Label>
      <form.Field name="note">{(field) => <Textarea id="detail-note" rows={4} value={field.state.value} disabled={disabled}
        onChange={(event) => field.handleChange(event.target.value)} />}</form.Field>
    </div>
    <div className="grid gap-2">
      <span>Tags</span>
      <div className="flex flex-wrap gap-2">
        {tags.eh.map((tag) => <span className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs" key={`eh:${tag}`}>
          <Button type="button" variant="ghost" size="xs" className="h-auto whitespace-normal px-0 py-0 text-xs font-normal"
            aria-label={`Filter by ${tag}`} onClick={() => addLibraryTagFilter(store, tag)}>{tag}</Button>
          <Button type="button" variant="outline" size="xs" disabled={disabled}
            onClick={() => form.setFieldValue('hiddenTags', [...values.hiddenTags, tag])}>Hide</Button>
        </span>)}
        {tags.local.map((tag) => <span className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs" key={`local:${tag}`}>
          <Button type="button" variant="ghost" size="xs" className="h-auto whitespace-normal px-0 py-0 text-xs font-normal"
            aria-label={`Filter by ${tag}`} onClick={() => addLibraryTagFilter(store, tag)}>{tag}</Button>
          <Button type="button" variant="outline" size="xs" aria-label={`Remove ${tag}`} disabled={disabled}
            onClick={() => form.setFieldValue('localTags', values.localTags.filter((item) => item !== tag))}>×</Button>
        </span>)}
        {values.hiddenTags.map((tag) => <span
          className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-100 px-2.5 py-1 text-xs text-stone-600"
          key={`hidden:${tag}`}>
          {tag}<Button type="button" variant="outline" size="xs" disabled={disabled}
            onClick={() => form.setFieldValue('hiddenTags', values.hiddenTags.filter((item) => item !== tag))}>Restore</Button>
        </span>)}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Input aria-label="Add personal tag" placeholder="Add personal tag" value={tagInput} disabled={disabled}
        onChange={(event) => setTagInput(event.target.value)}
        onKeyDown={(event) => {
          if (isComposingEnter(event.key, event.nativeEvent.isComposing, event.nativeEvent.keyCode)) { return; }
          if (event.key === 'Enter' && tagInput.trim()) {
            event.preventDefault();
            addTag(tagInput.trim());
            setTagInput('');
          }
        }} />
      <Button type="button" variant="outline" disabled={disabled || !tagInput.trim()}
        onClick={() => { addTag(tagInput.trim()); setTagInput(''); }}>Add local tag</Button>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" disabled={!isDirty || saving || disabled} onClick={() => void form.handleSubmit()}>
        {saving ? 'Saving…' : 'Save'}
      </Button>
      <Button type="button" variant="outline" disabled={!isDirty || saving || disabled}
        onClick={() => {
          const next = personalValues(book);
          form.reset(next);
          store.set(bookDetailPersonalDraftAtom, { origin, entryId: book.id, values: clonePersonalValues(next), dirtyFields: [] });
          store.set(bookDetailDirtyAtom, { origin, entryId: book.id, dirty: false });
        }}>Discard</Button>
    </div>
  </section>;
}

function personalValues(entry: Pick<LibraryEntry, 'customTitle' | 'note' | 'localTags' | 'hiddenTags'>): EntryPersonalFields {
  return { customTitle: entry.customTitle ?? '', note: entry.note ?? '', localTags: [...(entry.localTags ?? [])], hiddenTags: [...(entry.hiddenTags ?? [])] };
}

function clonePersonalValues(values: EntryPersonalFields): EntryPersonalFields {
  return { ...values, localTags: [...values.localTags], hiddenTags: [...values.hiddenTags] };
}

function sameTags(left: Array<string>, right: Array<string>): boolean {
  return left.length === right.length && left.every((tag, index) => tag === right[index]);
}

function samePersonalValues(left: EntryPersonalFields, right: EntryPersonalFields): boolean {
  return left.customTitle === right.customTitle
    && left.note === right.note
    && sameTags(left.localTags, right.localTags)
    && sameTags(left.hiddenTags, right.hiddenTags);
}

function setPersonalDraft(store: ReturnType<typeof useStore>, next: {
  origin: string;
  entryId: string;
  values: EntryPersonalFields;
  dirtyFields: Array<BookDetailPersonalField>;
}) {
  const current = store.get(bookDetailPersonalDraftAtom);
  if (current?.origin === next.origin && current.entryId === next.entryId
    && samePersonalValues(current.values, next.values)
    && current.dirtyFields.length === next.dirtyFields.length
    && current.dirtyFields.every((field, index) => field === next.dirtyFields[index])) { return; }
  store.set(bookDetailPersonalDraftAtom, next);
}
