import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom } from 'jotai';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card.js';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';
import { newRootDraftAtom, rootEditDraftAtom } from './root-state.js';
import { rootsQueryOptions } from '../domain/query-options.js';
import type { Root } from '../domain/query-options.js';

const splitExclusions = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export function RootManagementFeature({ serverOrigin }: { serverOrigin: string }) {
  const queryClient = useQueryClient();
  const [newRoot, setNewRoot] = useAtom(newRootDraftAtom);
  const [rootEdit, setRootEdit] = useAtom(rootEditDraftAtom);
  const [, setError] = useAtom(errorAtom);
  const [, setNotice] = useAtom(noticeAtom);
  const rootsQuery = useQuery(rootsQueryOptions(serverOrigin));
  const roots = rootsQuery.data ?? [];
  const refreshRoots = () => queryClient.invalidateQueries({ queryKey: rootsQueryOptions(serverOrigin).queryKey });

  const addMutation = useMutation({
    mutationFn: () => window.henshin.request('/api/roots', 'POST', {
      label: newRoot.label,
      serverPath: newRoot.serverPath,
      exclusions: splitExclusions(newRoot.exclusions),
    }),
    onSuccess: async () => {
      setNewRoot({ label: '', serverPath: '', exclusions: '' });
      await refreshRoots();
      setNotice('Root added.');
    },
    onError: (error) => setError(errorMessage(error)),
  });
  const editMutation = useMutation({
    mutationFn: () => {
      if (!rootEdit) { throw new Error('No root selected for editing.'); }
      return window.henshin.request(`/api/roots/${encodeURIComponent(rootEdit.id)}`, 'PATCH', {
        label: rootEdit.label,
        serverPath: rootEdit.serverPath,
        exclusions: splitExclusions(rootEdit.exclusions),
      });
    },
    onSuccess: async () => {
      setRootEdit(null);
      await refreshRoots();
      setNotice('Root updated.');
    },
    onError: (error) => setError(errorMessage(error)),
  });
  const removeMutation = useMutation({
    mutationFn: (root: Root) => window.henshin.request(`/api/roots/${encodeURIComponent(root.id)}`, 'DELETE'),
    onSuccess: refreshRoots,
    onError: (error) => setError(errorMessage(error)),
  });

  return <>
    <Card className="mb-[18px]">
      <CardHeader><CardTitle>Server roots</CardTitle></CardHeader>
      <CardContent>
        {!serverOrigin && <p className="text-xs leading-[normal] text-muted-foreground">Connect to the server to load roots.</p>}
        {serverOrigin && rootsQuery.isPending && <p role="status" className="text-xs leading-[normal] text-muted-foreground">Loading server roots…</p>}
        {rootsQuery.isError && <p role="alert" className="text-xs leading-[normal] text-destructive">Could not load server roots: {errorMessage(rootsQuery.error)}</p>}
        {serverOrigin && !rootsQuery.isPending && !rootsQuery.isError && roots.length === 0 && <p className="text-xs leading-[normal] text-muted-foreground">No server roots configured.</p>}
        {roots.map((root) => <div className="border-t border-[#eee] py-3" key={root.id}>
          <div className="flex flex-wrap items-center gap-[10px]">
            <strong>{root.label}</strong>
            <span className="text-xs leading-[normal] text-muted-foreground">{root.serverPath}</span>
            <Button type="button" variant="outline" onClick={() => setRootEdit({ id: root.id, label: root.label, serverPath: root.serverPath, exclusions: root.exclusions.join(', ') })}>Edit</Button>
            <Button type="button" variant="destructive" onClick={() => {
              if (confirm(`Remove root “${root.label}” from Henshin? Files are not changed.`)) {
                setError('');
                removeMutation.mutate(root);
              }
            }}>Remove</Button>
          </div>
          <div className="text-xs leading-[normal] text-muted-foreground">Exclusions: {root.exclusions.join(', ') || 'None'}</div>
          {rootEdit?.id === root.id && <div className="flex flex-wrap gap-3">
            <Field label="Label" value={rootEdit.label} set={(label) => setRootEdit({ ...rootEdit, label })} />
            <Field label="Server path" value={rootEdit.serverPath} set={(serverPath) => setRootEdit({ ...rootEdit, serverPath })} />
            <Field label="Excluded folders (comma separated)" value={rootEdit.exclusions} set={(exclusions) => setRootEdit({ ...rootEdit, exclusions })} />
            <p className="w-full text-xs leading-[normal] text-muted-foreground">Change this only when the same collection moves to a new path. To use a different collection, add it as a new root.</p>
            <div className="flex flex-wrap items-center gap-[10px]">
              <Button type="button" onClick={() => { setError(''); editMutation.mutate(); }}>Save changes</Button>
              <Button type="button" variant="outline" onClick={() => setRootEdit(null)}>Cancel</Button>
            </div>
          </div>}
        </div>)}
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Add a server root</CardTitle></CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-3">
          <Field label="Label" value={newRoot.label} set={(label) => setNewRoot({ ...newRoot, label })} />
          <Field label="Server path" value={newRoot.serverPath} set={(serverPath) => setNewRoot({ ...newRoot, serverPath })} />
          <Field label="Excluded folders (comma separated)" value={newRoot.exclusions} set={(exclusions) => setNewRoot({ ...newRoot, exclusions })} />
        </div>
        <Button type="button" onClick={() => { setError(''); addMutation.mutate(); }}>Add root</Button>
      </CardContent>
    </Card>
  </>;
}

function Field({ label, value, set }: { label: string; value: string; set: (value: string) => void }) {
  return <Label className="my-3 flex min-w-[200px] flex-1 flex-col gap-1.5">
    <span>{label}</span>
    <Input className="rounded-lg bg-white px-[10px] py-[10px]" type="text" value={value} onChange={(event) => set(event.target.value)} />
  </Label>;
}
