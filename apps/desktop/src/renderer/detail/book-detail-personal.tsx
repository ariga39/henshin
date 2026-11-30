import { useForm, useStore as useFormStore } from '@tanstack/react-form';
import { useAtomValue, useStore } from 'jotai';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { Textarea } from '../../components/ui/textarea.js';
import { bookDetailDirtyAtom, bookDetailPersonalDraftAtom, detailBusyAtom, detailBusyScope } from './book-detail-state.js';
import { captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { effectiveTagOrigins, isComposingEnter } from '../domain/library-state.js';
import type { EntryPersonalFields } from '../domain/library-state.js';
import { useSavePersonalEntry } from '../api/books.js';
import { addLibraryTagFilter } from '../library/library-browse-state.js';
import type { LibraryEntry } from '../api/queries.js';

export function BookDetailPersonal({ origin, book, version }: { origin: string; book: LibraryEntry; version: LibraryEntry }) {
  const store = useStore();
  const snapshot = store.get(bookDetailPersonalDraftAtom);
  const { customTitle, hiddenTags, localTags, note } = book;
  const initial = useMemo(() => ({
    customTitle: customTitle ?? '',
    note: note ?? '',
    localTags: [...(localTags ?? [])],
    hiddenTags: [...(hiddenTags ?? [])],
  }), [customTitle, hiddenTags, localTags, note]);
  const savedDraft = snapshot?.origin === origin && snapshot.entryId === book.id ? snapshot.values : null;
  const [tagInput, setTagInput] = useState('');
  const hydrated = useRef(false);
  const mutation = useSavePersonalEntry();
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => save(value),
    listeners: {
      onChange: ({ formApi }) => {
        const scope = { origin, entryId: book.id };
        const values = clonePersonalValues(formApi.state.values);
        store.set(bookDetailPersonalDraftAtom, { ...scope, values });
        store.set(bookDetailDirtyAtom, { ...scope, dirty: formApi.state.isDirty });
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

  useLayoutEffect(() => {
    const scope = { origin, entryId: book.id };
    if (!hydrated.current) {
      hydrated.current = true;
      if (savedDraft) {
        form.setFieldValue('customTitle', savedDraft.customTitle);
        form.setFieldValue('note', savedDraft.note);
        form.setFieldValue('localTags', [...savedDraft.localTags]);
        form.setFieldValue('hiddenTags', [...savedDraft.hiddenTags]);
      } else {
        store.set(bookDetailPersonalDraftAtom, { ...scope, values: clonePersonalValues(initial) });
      }
      store.set(bookDetailDirtyAtom, { ...scope, dirty: form.state.isDirty });
      return;
    }
    if (!isDirty) {
      form.reset(initial);
      store.set(bookDetailPersonalDraftAtom, { ...scope, values: clonePersonalValues(initial) });
      store.set(bookDetailDirtyAtom, { ...scope, dirty: false });
    } else {
      store.set(bookDetailPersonalDraftAtom, { ...scope, values: clonePersonalValues(form.state.values) });
      store.set(bookDetailDirtyAtom, { ...scope, dirty: true });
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
    if (!isCurrentBookDetailAction(store, action)) { return; }
    const latest = clonePersonalValues(form.state.values);
    const next = personalValues(updated);
    form.reset(next);
    if (latest.customTitle !== submittedCopy.customTitle) { form.setFieldValue('customTitle', latest.customTitle); }
    if (latest.note !== submittedCopy.note) { form.setFieldValue('note', latest.note); }
    if (!sameTags(latest.localTags, submittedCopy.localTags)) { form.setFieldValue('localTags', latest.localTags); }
    if (!sameTags(latest.hiddenTags, submittedCopy.hiddenTags)) { form.setFieldValue('hiddenTags', latest.hiddenTags); }
    store.set(bookDetailPersonalDraftAtom, { origin, entryId: book.id, values: clonePersonalValues(form.state.values) });
    store.set(bookDetailDirtyAtom, { origin, entryId: book.id, dirty: form.state.isDirty });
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
          store.set(bookDetailPersonalDraftAtom, { origin, entryId: book.id, values: clonePersonalValues(next) });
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
