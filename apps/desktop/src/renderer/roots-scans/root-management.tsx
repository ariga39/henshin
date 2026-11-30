import { useAtom } from 'jotai';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card.js';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { errorAtom } from '../shell/shell-state.js';
import { newRootDraftAtom, rootEditDraftAtom, rootEditPatch } from './root-state.js';
import { useRootMutation, useRoots } from '../api/roots.js';
import type { Root } from '../api/queries.js';

const splitExclusions = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export function RootManagementFeature({ serverOrigin }: { serverOrigin: string }) {
  const [newRoot, setNewRoot] = useAtom(newRootDraftAtom);
  const [rootEdit, setRootEdit] = useAtom(rootEditDraftAtom);
  const [, setError] = useAtom(errorAtom);
  const rootsQuery = useRoots(serverOrigin);
  const roots = rootsQuery.data ?? [];
  const rootMutation = useRootMutation(serverOrigin);
  const addRoot = () => rootMutation.mutate({
    method: 'POST',
    completion: { kind: 'add', draft: newRoot },
    body: {
      label: newRoot.label,
      serverPath: newRoot.serverPath,
      exclusions: splitExclusions(newRoot.exclusions),
    },
  });
  const editRoot = () => {
    if (!rootEdit) { return; }
    rootMutation.mutate({ id: rootEdit.id, method: 'PATCH', body: rootEditPatch(rootEdit), completion: { kind: 'edit', draft: rootEdit } });
  };
  const removeRoot = (root: Root) => rootMutation.mutate({ id: root.id, method: 'DELETE', completion: { kind: 'remove' } });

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
            <Button type="button" variant="outline" disabled={rootMutation.isPending} onClick={() => setRootEdit({ id: root.id, label: root.label, serverPath: root.serverPath, originalServerPath: root.serverPath, exclusions: root.exclusions.join(', ') })}>Edit</Button>
            <Button type="button" variant="destructive" onClick={() => {
              if (confirm(`Remove root “${root.label}” from Henshin? Files are not changed.`)) {
                setError('');
                removeRoot(root);
              }
            }} disabled={rootMutation.isPending}>Remove</Button>
          </div>
          <div className="text-xs leading-[normal] text-muted-foreground">Exclusions: {root.exclusions.join(', ') || 'None'}</div>
          {rootEdit?.id === root.id && <div className="flex flex-wrap gap-3">
            <Field label="Label" value={rootEdit.label} set={(label) => setRootEdit({ ...rootEdit, label })} disabled={rootMutation.isPending} />
            <Field label="Server path" value={rootEdit.serverPath} set={(serverPath) => setRootEdit({ ...rootEdit, serverPath })} disabled={rootMutation.isPending} />
            <Field label="Excluded folders (comma separated)" value={rootEdit.exclusions} set={(exclusions) => setRootEdit({ ...rootEdit, exclusions })} disabled={rootMutation.isPending} />
            <p className="w-full text-xs leading-[normal] text-muted-foreground">Change this only when the same collection moves to a new path. To use a different collection, add it as a new root.</p>
            <div className="flex flex-wrap items-center gap-[10px]">
              <Button type="button" disabled={rootMutation.isPending} onClick={() => { setError(''); editRoot(); }}>Save changes</Button>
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
          <Field label="Label" value={newRoot.label} set={(label) => setNewRoot({ ...newRoot, label })} disabled={rootMutation.isPending} />
          <Field label="Server path" value={newRoot.serverPath} set={(serverPath) => setNewRoot({ ...newRoot, serverPath })} disabled={rootMutation.isPending} />
          <Field label="Excluded folders (comma separated)" value={newRoot.exclusions} set={(exclusions) => setNewRoot({ ...newRoot, exclusions })} disabled={rootMutation.isPending} />
        </div>
        <Button type="button" disabled={rootMutation.isPending} onClick={() => { setError(''); addRoot(); }}>Add root</Button>
      </CardContent>
    </Card>
  </>;
}

function Field({ label, value, set, disabled }: { label: string; value: string; set: (value: string) => void; disabled: boolean }) {
  return <Label className="my-3 flex min-w-[200px] flex-1 flex-col gap-1.5">
    <span>{label}</span>
    <Input className="rounded-lg bg-white px-[10px] py-[10px]" type="text" value={value} disabled={disabled} onChange={(event) => set(event.target.value)} />
  </Label>;
}
