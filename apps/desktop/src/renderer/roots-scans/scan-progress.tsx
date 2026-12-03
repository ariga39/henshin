import { useAtom } from 'jotai';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card.js';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { errorAtom } from '../shell/shell-state.js';
import { useRoots, useStartScan, useScans } from '../api/roots.js';
import type { Scan } from '../api/queries.js';

const errorsCount = (errors: Scan['errors']) =>
  typeof errors === 'number' ? errors : errors.length;
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function ScanProgressFeature({ serverOrigin }: { serverOrigin: string }) {
  const [, setError] = useAtom(errorAtom);
  const rootsQuery = useRoots(serverOrigin);
  const scansQuery = useScans(serverOrigin);
  const startMutation = useStartScan(serverOrigin);

  const roots = rootsQuery.data ?? [];
  const scans = scansQuery.data ?? [];
  return (
    <Card className="mb-[18px]">
      <CardHeader>
        <CardTitle>Recent scans</CardTitle>
      </CardHeader>
      <CardContent>
        {!serverOrigin && (
          <p className="text-xs leading-[normal] text-muted-foreground">
            Connect to the server to load scan status.
          </p>
        )}
        {Boolean(serverOrigin) && rootsQuery.isPending && (
          <p role="status" className="text-xs leading-[normal] text-muted-foreground">
            Loading roots…
          </p>
        )}
        {rootsQuery.isError && (
          <p role="alert" className="text-xs leading-[normal] text-destructive">
            Could not load roots: {errorMessage(rootsQuery.error)}
          </p>
        )}
        {Boolean(serverOrigin) && scansQuery.isPending && (
          <p role="status" className="text-xs leading-[normal] text-muted-foreground">
            Loading scans…
          </p>
        )}
        {scansQuery.isError && (
          <p role="alert" className="text-xs leading-[normal] text-destructive">
            Could not load scans: {errorMessage(scansQuery.error)}
          </p>
        )}
        {roots.map((root) => (
          <div className="flex flex-wrap items-center gap-[10px]" key={root.id}>
            <strong>{root.label}</strong>
            <Button
              type="button"
              variant="outline"
              disabled={startMutation.isPending}
              onClick={() => {
                setError('');
                void startMutation.mutateAsync(root).catch((error: unknown) => {
                  setError(errorMessage(error));
                });
              }}
            >
              Scan now
            </Button>
          </div>
        ))}
        {Boolean(serverOrigin) &&
        !scansQuery.isPending &&
        !scansQuery.isError &&
        scans.length === 0 ? (
          <p className="text-xs leading-[normal] text-muted-foreground">No scans yet.</p>
        ) : (
          scans.map((scan) => (
            <div className="border-t border-border py-3" key={scan.id}>
              <strong>{roots.find((root) => root.id === scan.rootId)?.label ?? scan.rootId}</strong>{' '}
              <Badge>{scan.status}</Badge>
              <div className="text-xs leading-[normal] text-muted-foreground">
                Found {scan.found} · Indexed {scan.indexed} · Errors {errorsCount(scan.errors)}
              </div>
              {scan.status === 'running' && scan.phase === 'hashing' && (
                <div role="status" className="text-xs leading-[normal] text-muted-foreground">
                  Hashing {scan.hashingCompleted} of {scan.hashingTotal}
                </div>
              )}
              {Array.isArray(scan.errors) && scan.errors.length > 0 && (
                <ul className="text-xs leading-[normal] text-muted-foreground">
                  {scan.errors.map((message, index) => (
                    <li key={`${index}-${message}`}>{message}</li>
                  ))}
                </ul>
              )}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
