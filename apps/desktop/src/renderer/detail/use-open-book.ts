import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSetAtom } from 'jotai';
import type { LibraryEntry } from '../domain/query-options.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';
import { openBook } from './open-book.js';

type OpenableVersion = LibraryEntry & { versionId: string };
type OpenRequest = {
  origin: string;
  bookId: string;
  version?: OpenableVersion;
  readerId?: string;
  isCurrent?: () => boolean;
};

export function useOpenBook() {
  const client = useQueryClient();
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  return useMutation({
    mutationFn: (request: OpenRequest) => {
      if (request.isCurrent && !request.isCurrent()) {
        throw new Error('The selected book changed before it could be opened.');
      }
      return openBook(client, request);
    },
    onSuccess: (result, request) => {
      if (request.isCurrent && !request.isCurrent()) {
        return;
      }
      setNotice(result.warning ?? 'Reader launched. Open count updated.');
    },
    onError: (cause, request) => {
      if (!request.isCurrent || request.isCurrent()) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    },
  });
}
