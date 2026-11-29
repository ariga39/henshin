import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom } from 'jotai';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card.js';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { errorAtom } from '../shell/shell-state.js';
import { rootsQueryOptions, scansQueryOptions } from '../domain/query-options.js';
import type { Root, Scan } from '../domain/query-options.js';

const errorsCount = (errors: Scan['errors']) => typeof errors === 'number' ? errors : errors.length;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export function ScanProgressFeature({ serverOrigin }: { serverOrigin: string }) {
  const queryClient = useQueryClient();
  const [, setError] = useAtom(errorAtom);
  const rootsQuery = useQuery(rootsQueryOptions(serverOrigin));
  const scansQuery = useQuery(scansQueryOptions(serverOrigin));
  const startMutation = useMutation({
    mutationFn: (root: Root) => window.henshin.request(`/api/roots/${encodeURIComponent(root.id)}/scan`, 'POST'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: scansQueryOptions(serverOrigin).queryKey }),
    onError: (error) => setError(errorMessage(error)),
  });

  const roots = rootsQuery.data ?? [];
  const scans = scansQuery.data ?? [];
  return <Card className="mb-[18px]">
    <CardHeader><CardTitle>Recent scans</CardTitle></CardHeader>
    <CardContent>
      {!serverOrigin && <p className="text-xs leading-[normal] text-muted-foreground">Connect to the server to load scan status.</p>}
      {Boolean(serverOrigin) && rootsQuery.isPending && <p role="status" className="text-xs leading-[normal] text-muted-foreground">Loading roots…</p>}
      {rootsQuery.isError && <p role="alert" className="text-xs leading-[normal] text-destructive">Could not load roots: {errorMessage(rootsQuery.error)}</p>}
      {Boolean(serverOrigin) && scansQuery.isPending && <p role="status" className="text-xs leading-[normal] text-muted-foreground">Loading scans…</p>}
      {scansQuery.isError && <p role="alert" className="text-xs leading-[normal] text-destructive">Could not load scans: {errorMessage(scansQuery.error)}</p>}
      {roots.map((root) => <div className="flex flex-wrap items-center gap-[10px]" key={root.id}>
        <strong>{root.label}</strong>
        <Button type="button" variant="outline" onClick={() => { setError(''); startMutation.mutate(root); }}>Scan now</Button>
      </div>)}
      {Boolean(serverOrigin) && !scansQuery.isPending && !scansQuery.isError && scans.length === 0 ? <p className="text-xs leading-[normal] text-muted-foreground">No scans yet.</p> : scans.map((scan) => <div className="border-t border-[#eee] py-3" key={scan.id}>
        <strong>{roots.find((root) => root.id === scan.rootId)?.label ?? scan.rootId}</strong>{' '}
        <Badge>{scan.status}</Badge>
        <div className="text-xs leading-[normal] text-muted-foreground">Found {scan.found} · Indexed {scan.indexed} · Errors {errorsCount(scan.errors)}</div>
        {scan.status === 'running' && scan.phase === 'hashing' && <div role="status" className="text-xs leading-[normal] text-muted-foreground">Hashing {scan.hashingCompleted} of {scan.hashingTotal}</div>}
        {Array.isArray(scan.errors) && scan.errors.length > 0 && <ul className="text-xs leading-[normal] text-muted-foreground">
          {scan.errors.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}
        </ul>}
      </div>)}
    </CardContent>
  </Card>;
}
