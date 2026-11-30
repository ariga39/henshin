import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtom, useSetAtom, useStore } from 'jotai';
import { useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { Textarea } from '../../components/ui/textarea.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';
import { entryDraftAtom } from './book-detail-state.js';
import { captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { effectiveTagOrigins, entryDraft, entryPatch, entryPath, updateEntryDraft, isComposingEnter } from '../domain/library-state.js';
import { entriesQueryPrefix, entryDetailQueryKey, tagsQueryKey } from '../domain/query-options.js';
import { addLibraryTagFilter } from '../library/library-browse-state.js';
import type { LibraryEntry } from '../domain/query-options.js';

const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const call = <T,>(path: string, method: string, body?: unknown) => window.henshin.request<T>(path, method, body);

export function BookDetailPersonal({ origin, book, version }: { origin: string; book: LibraryEntry; version: LibraryEntry }) {
  const client = useQueryClient();
  const store = useStore();
  const [draft, setDraft] = useAtom(entryDraftAtom);
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const [tagInput, setTagInput] = useState('');
  const saving = useIsMutating({ mutationKey: ['book-detail-save', origin, book.id], exact: true }) > 0;
  const attaching = useIsMutating({ mutationKey: ['book-detail-attach', origin, book.id], exact: true }) > 0;
  const mutation = useMutation({
    mutationKey: ['book-detail-save', origin, book.id],
    mutationFn: ({ action, patch }: { action: ReturnType<typeof captureBookDetailAction>; patch: ReturnType<typeof entryPatch> }) => {
      if (!isCurrentBookDetailAction(store, action)) { throw new Error('The selected book changed before its details were saved.'); }
      return call<LibraryEntry>(entryPath(action.entryId), 'PATCH', patch);
    },
    onSuccess: async (updated, variables) => {
      const key = entryDetailQueryKey(variables.action.origin, variables.action.entryId);
      await client.cancelQueries({ queryKey: key, exact: true });
      if (!isCurrentBookDetailAction(store, variables.action)) {
        await Promise.all([
          client.invalidateQueries({ queryKey: entriesQueryPrefix(variables.action.origin) }),
          client.invalidateQueries({ queryKey: tagsQueryKey(variables.action.origin) }),
          client.invalidateQueries({ queryKey: key, exact: true }),
        ]);
        return;
      }
      client.setQueryData(key, (current: LibraryEntry | undefined) =>
        current ? { ...updated, versions: current.versions } : updated,
      );
      setDraft(entryDraft(updated));
      setError('');
      setNotice('Personal details saved.');
      await Promise.all([
        client.invalidateQueries({ queryKey: entriesQueryPrefix(variables.action.origin) }),
        client.invalidateQueries({ queryKey: tagsQueryKey(variables.action.origin) }),
      ]);
    },
    onError: (cause, variables) => {
      if (isCurrentBookDetailAction(store, variables.action)) { setError(errorMessage(cause)); }
    },
  });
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
      mutation.mutate({ action: captureBookDetailAction(store, origin, book.id), patch });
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
