import { useAtom } from 'jotai';
import { errorAtom, noticeAtom } from './shell-state.js';

export function ShellFeedback({ panel = false }: { panel?: boolean }) {
  const [notice, setNotice] = useAtom(noticeAtom);
  const [error, setError] = useAtom(errorAtom);
  if (!error && !notice) { return null; }

  return <div className={`${panel ? 'sticky top-0 z-10 -mx-5 -mt-5 mb-4 bg-card px-5 pt-5' : 'my-3'} flex items-start justify-between gap-3 rounded-lg px-[14px] py-3 ${error ? 'bg-[#f8e8e5] text-[#812c26]' : 'bg-[#e6f1e8] text-[#285c35]'}`}>
    <span>{error || notice}</span>
    <button type="button" className="shrink-0 cursor-pointer rounded-lg border border-input bg-white px-[7px] py-[2px] text-inherit [font:inherit] focus-visible:outline-2 focus-visible:outline-ring" onClick={() => { setError(''); setNotice(''); }}>Dismiss</button>
  </div>;
}
