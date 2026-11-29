import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { InlineNotice } from '../../components/ui/inline-notice.js';
import { ehBatchProgressAtom } from '../library/library-batch-state.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';
import { attachVersionBody, attachVersionPath } from '../../shared/versions.js';
import { bookDetailGalleryMutationKeyAtom, entryDraftAtom } from './book-detail-state.js';
import { activateBookSelection, activateBookVersion, captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { effectiveTitle, entryDraft } from '../domain/library-state.js';
import { attachTargetsQueryOptions, entriesQueryPrefix, entryDetailQueryKey, tagsQueryKey } from '../domain/query-options.js';
import type { LibraryEntry } from '../domain/query-options.js';

const call = <T,>(path: string, method: string, body?: unknown) => window.henshin.request<T>(path, method, body);
const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
type Version = LibraryEntry & { versionId: string };
type Candidate = Pick<LibraryEntry, 'id' | 'status' | 'relativePath'> & { title: string };

export function BookDetailAttachment({ origin, book, version, allowed }: { origin: string; book: LibraryEntry; version: Version; allowed: boolean }) {
  const client = useQueryClient();
  const store = useStore();
  const batchProgress = useAtomValue(ehBatchProgressAtom);
  const draft = useAtomValue(entryDraftAtom);
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [, setDraft] = useAtom(entryDraftAtom);
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const active = useQuery({ ...attachTargetsQueryOptions(origin, submitted, 'active'), enabled: Boolean(submitted && allowed) });
  const missing = useQuery({ ...attachTargetsQueryOptions(origin, submitted, 'missing'), enabled: Boolean(submitted && allowed) });
  const candidates: Array<Candidate> = [...(active.data ?? []), ...(missing.data ?? [])]
    .flatMap((entry, index, all) => entry.id !== book.id && all.findIndex((candidate) => candidate.id === entry.id) === index
      ? [{ id: entry.id, title: entry.effectiveTitle || effectiveTitle(entry), status: entry.status, relativePath: entry.relativePath }]
      : []);
  const searching = active.isFetching || missing.isFetching;
  const saving = useIsMutating({ mutationKey: ['book-detail-save', origin, book.id], exact: true }) > 0;
  const attaching = useIsMutating({ mutationKey: ['book-detail-attach', origin, book.id], exact: true }) > 0;
  const galleryMutationKey = useAtomValue(bookDetailGalleryMutationKeyAtom);
  const galleryMutations = useIsMutating({ mutationKey: galleryMutationKey });
  const galleryBusy = Boolean(batchProgress?.running) || galleryMutations > 0;
  const locked = saving || attaching || galleryBusy;
  const mutation = useMutation({
    mutationKey: ['book-detail-attach', origin, book.id],
    mutationFn: ({ action, targetId }: { action: ReturnType<typeof captureBookDetailAction>; targetId: string }) => {
      if (!isCurrentBookDetailAction(store, action) || !action.versionId) { throw new Error('The selected file version changed before attachment started.'); }
      return call<LibraryEntry>(attachVersionPath(targetId), 'POST', attachVersionBody(action.versionId));
    },
    onSuccess: async (updated, variables) => {
      const detailKey = entryDetailQueryKey(variables.action.origin, updated.id);
      await client.cancelQueries({ queryKey: detailKey, exact: true });
      if (variables.action.versionId && isCurrentBookDetailAction(store, variables.action)) { client.setQueryData(detailKey, updated); }
      else { await client.invalidateQueries({ queryKey: detailKey, exact: true }); }
      await Promise.all([
        client.invalidateQueries({ queryKey: entriesQueryPrefix(variables.action.origin) }),
        client.invalidateQueries({ queryKey: tagsQueryKey(variables.action.origin) }),
      ]);
      if (!variables.action.versionId || !isCurrentBookDetailAction(store, variables.action)) { return; }
      activateBookSelection(store, origin, updated.id);
      activateBookVersion(store, origin, updated.id, variables.action.versionId);
      setDraft(entryDraft(updated));
      setError('');
      setNotice('Version attached. Its file and gallery details are now on the existing book.');
    },
    onError: (cause, variables) => {
      if (isCurrentBookDetailAction(store, variables.action)) { setError(errorMessage(cause)); }
    },
  });
  const search = () => {
    const next = query.trim();
    if (!next) { return; }
    if (next === submitted) { void Promise.all([active.refetch(), missing.refetch()]); }
    else { setSubmitted(next); }
  };

  return (
    <section className="my-4 grid gap-3 border-t border-stone-200 pt-4" aria-labelledby="attach-heading">
      <h3 id="attach-heading" className="m-0 text-base font-semibold">Attach this file to another book</h3>
      {allowed ? <>
        <p className="m-0 text-xs text-muted-foreground">
          Find an active or missing book to add this file as another version. Previous opens are retained.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Find a book to attach to" placeholder="Search books by title or filename"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setSubmitted(''); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); search(); }
            }} />
          <Button type="button" variant="outline" disabled={searching || !query.trim()} onClick={search}>
            {searching ? 'Searching…' : 'Find books'}
          </Button>
        </div>
        {submitted && !searching && !candidates.length && <p className="m-0 text-xs text-muted-foreground" role="status">
          No matching active or missing books found.
        </p>}
        {!!candidates.length && <div className="my-3 grid gap-2" aria-label="Books to attach this file to">
          {candidates.map((candidate) => <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 p-3" key={candidate.id}>
            <strong>{candidate.title}</strong>
            <span className="text-xs text-muted-foreground">{candidate.status} · {candidate.relativePath}</span>
            <Button type="button" variant="outline" disabled={searching || locked} onClick={() => {
              if (!draft?.dirty || window.confirm('Discard unsaved personal changes?')) {
                mutation.mutate({ action: captureBookDetailAction(store, origin, book.id, version.versionId), targetId: candidate.id });
              }
            }}>Attach this version</Button>
          </div>)}
        </div>}
        {(active.error || missing.error) && <InlineNotice role="alert">
          Could not search books: {errorMessage(active.error ?? missing.error)}
        </InlineNotice>}
      </> : <p className="m-0 text-xs text-muted-foreground">
        Clear this book’s saved custom title, note, and personal tags before attaching its file to another book. Previous opens are retained.
      </p>}
    </section>
  );
}
