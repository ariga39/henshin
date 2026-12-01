import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { EhBatchProgress } from './library-batch-state.js';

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
    return `Batch failed: ${progress.error}`;
  }
  if (progress.blocked) {
    return `Stopped after an upstream access or rate block (${progress.processed} of ${progress.total} books).`;
  }
  if (progress.cancelled) {
    return `Cancelled after ${progress.processed} of ${progress.total} books.`;
  }
  return `Completed ${progress.processed} of ${progress.total} books.`;
}

export function BatchSummary({
  progress,
  onDismiss,
}: {
  progress: EhBatchProgress;
  onDismiss: () => void;
}) {
  return (
    <section role="status" aria-live="polite">
      <Card className="mb-3.5 block gap-0 rounded-lg border border-border bg-card px-3.5 py-2.5 shadow-none">
        <p className="my-1">{progressMessage(progress)}</p>
        {!progress.running && (
          <Button type="button" variant="outline" onClick={onDismiss}>
            Dismiss
          </Button>
        )}
        {!!progress.results.length && (
          <ul className="my-2 max-h-40 list-disc overflow-auto pl-5">
            {progress.results.map((result) => (
              <li key={result.id}>
                {result.title} — {result.message || result.kind}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
