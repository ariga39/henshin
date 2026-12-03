import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { Textarea } from '../../components/ui/textarea.js';
import {
  bookDetailPersonalDraftAtom,
  bookDetailPersonalPendingAtom,
  detailBusyAtom,
  detailBusyScope,
  personalDirtyFields,
  personalDirtyValues,
  personalEditsAfterFailure,
  personalValuesWithOverrides,
  remainingPersonalEdits,
  setDetailBusy,
  writePersonalDraft,
} from './book-detail-state.js';
import { captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { effectiveTagOrigins, isComposingEnter } from '../domain/library-state.js';
import type { EntryPersonalFields } from '../domain/library-state.js';
import { useSavePersonalEntry } from '../api/books.js';
import type { LibraryEntry } from '../api/queries.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';

export function BookDetailPersonal({
  origin,
  book,
  version,
  onFilterTag,
}: {
  origin: string;
  book: LibraryEntry;
  version: LibraryEntry;
  onFilterTag: (tag: string) => void;
}) {
  const store = useStore();
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const snapshot = useAtomValue(bookDetailPersonalDraftAtom);
  const pendingState = useAtomValue(bookDetailPersonalPendingAtom);
  const { customTitle, hiddenTags, localTags, note } = book;
  const initial = useMemo(
    () => ({
      customTitle: customTitle ?? '',
      note: note ?? '',
      localTags: [...(localTags ?? [])],
      hiddenTags: [...(hiddenTags ?? [])],
    }),
    [customTitle, hiddenTags, localTags, note],
  );
  const scope = detailBusyScope(origin, book.id);
  const savedOverrides =
    snapshot?.origin === origin && snapshot.entryId === book.id ? snapshot.overrides : {};
  const pendingPatch = pendingState?.scope === scope ? pendingState.patch : {};
  const baseline = personalValuesWithOverrides(initial, pendingPatch);
  const values = personalValuesWithOverrides(baseline, savedOverrides);
  const [tagInput, setTagInput] = useState('');
  const mutation = useSavePersonalEntry();
  const busyState = useAtomValue(detailBusyAtom)[scope];
  const saving = Boolean(busyState?.save);
  const attaching = Boolean(busyState?.attach);
  const isDirty = Boolean(personalDirtyFields(savedOverrides).length);
  const tags = effectiveTagOrigins({
    ehTags: version.ehTags ?? [],
    localTags: values.localTags,
    hiddenTags: values.hiddenTags,
  });
  const update = (next: EntryPersonalFields) =>
    writePersonalDraft(store, origin, book.id, personalDirtyValues(next, baseline));

  const addTag = (tag: string) => {
    if (!values.localTags.includes(tag)) {
      update({ ...values, localTags: [...values.localTags, tag] });
    }
  };

  async function save() {
    if (store.get(detailBusyAtom)[scope]?.save) {
      return;
    }
    const draft = store.get(bookDetailPersonalDraftAtom);
    const patch = draft?.origin === origin && draft.entryId === book.id ? draft.overrides : {};
    if (!Object.keys(patch).length) {
      return;
    }

    const action = captureBookDetailAction(store, origin, book.id);
    store.set(bookDetailPersonalPendingAtom, { scope, patch });
    setDetailBusy(store, scope, 'save', true);
    try {
      await mutation.mutateAsync({ origin, entryId: book.id, patch });
      if (!isCurrentBookDetailAction(store, action)) {
        return;
      }
      const current = store.get(bookDetailPersonalDraftAtom);
      const remaining =
        current?.origin === origin && current.entryId === book.id
          ? remainingPersonalEdits(current.overrides, patch)
          : {};
      writePersonalDraft(store, origin, book.id, remaining);
      setError('');
      setNotice('Personal details saved.');
    } catch (error) {
      if (isCurrentBookDetailAction(store, action)) {
        const current = store.get(bookDetailPersonalDraftAtom);
        const currentOverrides =
          current?.origin === origin && current.entryId === book.id ? current.overrides : {};
        const latestBook = mutation.getLatestEntry(origin, book.id);
        const serverValues = latestBook
          ? {
              customTitle: latestBook.customTitle ?? '',
              note: latestBook.note ?? '',
              localTags: [...(latestBook.localTags ?? [])],
              hiddenTags: [...(latestBook.hiddenTags ?? [])],
            }
          : initial;
        writePersonalDraft(
          store,
          origin,
          book.id,
          personalEditsAfterFailure(patch, currentOverrides, serverValues),
        );
        setError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (store.get(bookDetailPersonalPendingAtom)?.scope === scope) {
        store.set(bookDetailPersonalPendingAtom, null);
      }
      setDetailBusy(store, scope, 'save', false);
    }
  }

  return (
    <section
      className="my-4 grid gap-3 border-t border-stone-200 pt-4"
      aria-labelledby="personal-heading"
    >
      <h3 id="personal-heading" className="m-0 text-base font-semibold">
        Personal details {isDirty && <Badge>Unsaved changes</Badge>}
      </h3>
      <div className="grid gap-1.5">
        <Label htmlFor="detail-custom-title">Custom title</Label>
        <Input
          id="detail-custom-title"
          value={values.customTitle}
          disabled={attaching}
          onChange={(event) => update({ ...values, customTitle: event.target.value })}
          placeholder="Use source title when empty"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="detail-note">Note</Label>
        <Textarea
          id="detail-note"
          rows={4}
          value={values.note}
          disabled={attaching}
          onChange={(event) => update({ ...values, note: event.target.value })}
        />
      </div>
      <div className="grid gap-2">
        <span>Tags</span>
        <div className="flex flex-wrap gap-2">
          {tags.eh.map((tag) => (
            <span
              className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs"
              key={`eh:${tag}`}
            >
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-auto whitespace-normal px-0 py-0 text-xs font-normal"
                aria-label={`Filter by ${tag}`}
                onClick={() => onFilterTag(tag)}
              >
                {tag}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={attaching}
                onClick={() => update({ ...values, hiddenTags: [...values.hiddenTags, tag] })}
              >
                Hide
              </Button>
            </span>
          ))}
          {tags.local.map((tag) => (
            <span
              className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs"
              key={`local:${tag}`}
            >
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-auto whitespace-normal px-0 py-0 text-xs font-normal"
                aria-label={`Filter by ${tag}`}
                onClick={() => onFilterTag(tag)}
              >
                {tag}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label={`Remove ${tag}`}
                disabled={attaching}
                onClick={() =>
                  update({
                    ...values,
                    localTags: values.localTags.filter((item) => item !== tag),
                  })
                }
              >
                ×
              </Button>
            </span>
          ))}
          {values.hiddenTags.map((tag) => (
            <span
              className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-100 px-2.5 py-1 text-xs text-stone-600"
              key={`hidden:${tag}`}
            >
              {tag}
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={attaching}
                onClick={() =>
                  update({
                    ...values,
                    hiddenTags: values.hiddenTags.filter((item) => item !== tag),
                  })
                }
              >
                Restore
              </Button>
            </span>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Add personal tag"
          placeholder="Add personal tag"
          value={tagInput}
          disabled={attaching}
          onChange={(event) => setTagInput(event.target.value)}
          onKeyDown={(event) => {
            if (
              isComposingEnter(event.key, event.nativeEvent.isComposing, event.nativeEvent.keyCode)
            ) {
              return;
            }
            if (event.key === 'Enter' && tagInput.trim()) {
              event.preventDefault();
              addTag(tagInput.trim());
              setTagInput('');
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={attaching || !tagInput.trim()}
          onClick={() => {
            addTag(tagInput.trim());
            setTagInput('');
          }}
        >
          Add local tag
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          disabled={!isDirty || saving || attaching}
          onClick={() => void save()}
        >
          {saving ? 'Saving…' : 'Save'}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!isDirty || saving || attaching}
          onClick={() => writePersonalDraft(store, origin, book.id, {})}
        >
          Discard
        </Button>
      </div>
    </section>
  );
}
