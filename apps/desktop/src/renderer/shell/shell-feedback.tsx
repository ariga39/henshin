import { useAtom } from 'jotai';
import { errorAtom, noticeAtom } from './shell-state.js';

export function ShellFeedback({ panel = false }: { panel?: boolean }) {
  const [notice, setNotice] = useAtom(noticeAtom);
  const [error, setError] = useAtom(errorAtom);
  if (!error && !notice) {
    return null;
  }

  const surface = error
    ? 'bg-destructive-surface text-destructive'
    : 'bg-success text-success-foreground';

  return (
    <div
      className={`${panel ? 'sticky top-0 z-10 -mx-5 -mt-5 mb-4 px-5 pt-5' : 'my-3'} flex items-start justify-between gap-3 rounded-lg px-3.5 py-3 ${surface}`}
    >
      <span>{error || notice}</span>
      <button
        type="button"
        className="shrink-0 cursor-pointer rounded-lg border border-input bg-card px-2 py-0.5 text-inherit [font:inherit] focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => {
          setError('');
          setNotice('');
        }}
      >
        Dismiss
      </button>
    </div>
  );
}
