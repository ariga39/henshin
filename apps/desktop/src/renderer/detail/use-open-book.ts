import { useSetAtom } from 'jotai';
import { useOpenBookMutation } from '../api/books.js';
import type { OpenBookRequest } from '../api/books.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';

export function useOpenBook(origin: string) {
  const mutation = useOpenBookMutation(origin);
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const open = async (request: OpenBookRequest) => {
    try {
      const result = await mutation.mutateAsync(request);
      if (request.isCurrent && !request.isCurrent()) {
        return;
      }
      setNotice(result.warning ?? 'Reader launched. Open count updated.');
    } catch (error) {
      if (!request.isCurrent || request.isCurrent()) {
        setError(error instanceof Error ? error.message : String(error));
      }
    }
  };
  return { ...mutation, open };
}
