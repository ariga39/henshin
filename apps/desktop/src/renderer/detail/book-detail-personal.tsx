import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { Textarea } from '../../components/ui/textarea.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';
import { detailBusyAtom, detailBusyScope, entryDraftAtom } from './book-detail-state.js';
import { captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { effectiveTagOrigins, entryDraft, entryPatch, updateEntryDraft, isComposingEnter } from '../domain/library-state.js';
import { useSavePersonalEntry } from '../api/books.js';
import { addLibraryTagFilter } from '../library/library-browse-state.js';
import type { LibraryEntry } from '../api/queries.js';

const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export function BookDetailPersonal({ origin, book, version }: { origin: string; book: LibraryEntry; version: LibraryEntry }) {
  const store = useStore();
  const [draft, setDraft] = useAtom(entryDraftAtom);
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const [tagInput, setTagInput] = useState('');
  const busyState = useAtomValue(detailBusyAtom)[detailBusyScope(origin, book.id)];
  const saving = Boolean(busyState?.save);
  const attaching = Boolean(busyState?.attach);
  const mutation = useSavePersonalEntry();
  if (!draft || draft.entryId !== book.id) { return null; }
  const disabled = saving || attaching;
  const tags = effectiveTagOrigins({ ehTags: version.ehTags ?? [], localTags: draft.localTags, hiddenTags: draft.hiddenTags });
  const change = (changes: Parameters<typeof updateEntryDraft>[1]) => setDraft(updateEntryDraft(draft, changes));
  const addTag = (tag: string) => {
    if (!draft.localTags.includes(tag)) {
      change({ localTags: [...draft.localTags, tag] });
    }
  };
  const save = () => {
    const patch = entryPatch(draft);
    if (Object.keys(patch).length) {
      const action = captureBookDetailAction(store, origin, book.id);
      mutation.mutate({ action: { origin: action.origin, entryId: action.entryId, isCurrent: () => isCurrentBookDetailAction(store, action) }, patch }, {
        onSuccess: (updated) => {
          if (!isCurrentBookDetailAction(store, action)) { return; }
          setDraft(entryDraft(updated));
          setError('');
          setNotice('Personal details saved.');
        },
        onError: (cause) => { if (isCurrentBookDetailAction(store, action)) { setError(errorMessage(cause)); } },
      });
    }
  };

  return <section className="my-4 grid gap-3 border-t border-stone-200 pt-4" aria-labelledby="personal-heading">
    <h3 id="personal-heading" className="m-0 text-base font-semibold">Personal details {draft.dirty && <Badge>Unsaved changes</Badge>}</h3>
    <div className="grid gap-1.5">
      <Label htmlFor="detail-custom-title">Custom title</Label>
      <Input id="detail-custom-title" value={draft.customTitle} disabled={disabled}
        onChange={(event) => change({ customTitle: event.target.value })} placeholder="Use source title when empty" />
    </div>
    <div className="grid gap-1.5">
      <Label htmlFor="detail-note">Note</Label>
      <Textarea id="detail-note" rows={4} value={draft.note} disabled={disabled}
        onChange={(event) => change({ note: event.target.value })} />
    </div>
    <div className="grid gap-2">
      <span>Tags</span>
      <div className="flex flex-wrap gap-2">
        {tags.eh.map((tag) => <span className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs" key={`eh:${tag}`}>
          <Button type="button" variant="ghost" size="xs" className="h-auto whitespace-normal px-0 py-0 text-xs font-normal"
            aria-label={`Filter by ${tag}`} onClick={() => addLibraryTagFilter(store, tag)}>{tag}</Button>
          <Button type="button" variant="outline" size="xs" disabled={disabled}
            onClick={() => change({ hiddenTags: [...draft.hiddenTags, tag] })}>Hide</Button>
        </span>)}
        {tags.local.map((tag) => <span className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs" key={`local:${tag}`}>
          <Button type="button" variant="ghost" size="xs" className="h-auto whitespace-normal px-0 py-0 text-xs font-normal"
            aria-label={`Filter by ${tag}`} onClick={() => addLibraryTagFilter(store, tag)}>{tag}</Button>
          <Button type="button" variant="outline" size="xs" aria-label={`Remove ${tag}`} disabled={disabled}
            onClick={() => change({ localTags: draft.localTags.filter((item) => item !== tag) })}>×</Button>
        </span>)}
        {draft.hiddenTags.map((tag) => <span
          className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-100 px-2.5 py-1 text-xs text-stone-600"
          key={`hidden:${tag}`}>
          {tag}<Button type="button" variant="outline" size="xs" disabled={disabled}
            onClick={() => change({ hiddenTags: draft.hiddenTags.filter((item) => item !== tag) })}>Restore</Button>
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
      <Button type="button" disabled={!draft.dirty || disabled} onClick={save}>
        {saving ? 'Saving…' : 'Save'}
      </Button>
      <Button type="button" variant="outline" disabled={!draft.dirty || disabled}
        onClick={() => setDraft(entryDraft(book))}>Discard</Button>
    </div>
  </section>;
}
