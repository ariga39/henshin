import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { EhBatchProgress } from '../domain/library-state.js';
import { useEffect, useState } from 'react';

function progressMessage(progress: EhBatchProgress): string {
  if (progress.running && progress.preparing) {
    return progress.cancelRequested
      ? 'Cancelling before the first lookup.'
      : 'Reading current server lookup settings…';
  }

  if (progress.running && progress.cancelRequested) {
    return `Finishing the current lookup; no further books will start (${progress.processed} of ${progress.total} complete).`;
  }

  if (progress.running && progress.currentTitle) {
    return `Processing ${progress.processed + 1} of ${progress.total}: ${progress.currentTitle}`;
  }

  if (progress.running) {
    return `Completed ${progress.processed} of ${progress.total}; waiting before the next book.`;
  }

  if (progress.error) {
    return `Batch could not start: ${progress.error}`;
  }
  if (progress.blocked) {
    return `Stopped after an upstream access or rate block (${progress.processed} of ${progress.total} books).`;
  }
  if (progress.cancelled) {
    return `Cancelled after ${progress.processed} of ${progress.total} books.`;
  }
  return `Completed ${progress.processed} of ${progress.total} books.`;
}

export function BatchSummary({ progress }: { progress: EhBatchProgress }) {
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => { if (progress.running) { setDismissed(false); } }, [progress.running]);
  if (dismissed) { return null; }
  return (
    <section role="status" aria-live="polite">
      <Card className="mb-[14px] block gap-0 rounded-[10px] border border-[#e8e4de] bg-white px-[14px] py-[10px] shadow-none">
        <p className="my-1">{progressMessage(progress)}</p>
        {!progress.running && <Button type="button" variant="outline" onClick={() => setDismissed(true)}>Dismiss</Button>}
        {!!progress.results.length && (
          <ul className="my-[7px] max-h-[150px] list-disc overflow-auto pl-5">{progress.results.map((result) => <li key={result.id}>{result.title} — {result.message}</li>)}</ul>
        )}
      </Card>
    </section>
  );
}
