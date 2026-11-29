import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom } from 'jotai';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card.js';
import { Button } from '../components/ui/button.js';
import { Input } from '../components/ui/input.js';
import { Label } from '../components/ui/label.js';
import { errorAtom, newRootDraftAtom, noticeAtom, rootEditDraftAtom } from './appState.js';
import { rootsQueryOptions, scansQueryOptions } from './queryOptions.js';
import type { Root, Scan } from './queryOptions.js';
export type { Root, Scan } from './queryOptions.js';

const errorsCount = (errors: Scan['errors']) =>
  typeof errors === 'number' ? errors : errors.length;
const splitExclusions = (value: string) =>
  value.split(',').map((item) => item.trim()).filter(Boolean);

export function RootsScansView({
  roots,
  scans,
  newRoot,
  setNewRoot,
  rootEdit,
  setRootEdit,
  onAddRoot,
  onEditRoot,
  onSaveEdit,
  onCancelEdit,
  onStartScan,
  onRemoveRoot,
}: {
  roots: Array<Root>; scans: Array<Scan>;
  newRoot: { label: string; serverPath: string; exclusions: string };
  setNewRoot: (draft: typeof newRoot) => void;
  rootEdit: { id: string; label: string; exclusions: string } | null;
  setRootEdit: (draft: typeof rootEdit) => void;
  onAddRoot: () => void; onEditRoot: (root: Root) => void; onSaveEdit: () => void;
  onCancelEdit: () => void; onStartScan: (root: Root) => void; onRemoveRoot: (root: Root) => void;
}) {
  return <main className="content">
    <Card className="section">
      <CardHeader>
        <CardTitle>Server roots</CardTitle>
      </CardHeader>
      <CardContent>
        {roots.length === 0 && <p className="muted">No server roots configured.</p>}
        {roots.map((root) => (
          <div className="scan" key={root.id}>
            <div className="row">
              <strong>{root.label}</strong>
              <span className="muted">{root.serverPath}</span>
              <Button type="button" variant="outline" onClick={() => onEditRoot(root)}>Edit</Button>
              <Button type="button" variant="outline" onClick={() => onStartScan(root)}>Scan now</Button>
              <Button type="button" variant="destructive" onClick={() => onRemoveRoot(root)}>Remove</Button>
            </div>
            <div className="muted">Exclusions: {root.exclusions.join(', ') || 'None'}</div>
            {rootEdit?.id === root.id && (
              <div className="form-grid">
                <Field
                  label="Label"
                  value={rootEdit.label}
                  set={(label) => setRootEdit({ ...rootEdit, label })}
                />
                <Field
                  label="Excluded folders (comma separated)"
                  value={rootEdit.exclusions}
                  set={(exclusions) => setRootEdit({ ...rootEdit, exclusions })}
                />
                <div className="row">
                  <Button type="button" onClick={onSaveEdit}>
                    Save changes
                  </Button>
                  <Button type="button" variant="outline" onClick={onCancelEdit}>Cancel</Button>
                </div>
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
    <Card className="form">
      <CardHeader>
        <CardTitle>Add a server root</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="form-grid">
          <Field
            label="Label"
            value={newRoot.label}
            set={(label) => setNewRoot({ ...newRoot, label })}
          />
          <Field
            label="Server path"
            value={newRoot.serverPath}
            set={(serverPath) => setNewRoot({ ...newRoot, serverPath })}
          />
          <Field
            label="Excluded folders (comma separated)"
            value={newRoot.exclusions}
            set={(exclusions) => setNewRoot({ ...newRoot, exclusions })}
          />
        </div>
        <Button type="button" onClick={onAddRoot}>
          Add root
        </Button>
      </CardContent>
    </Card>
    <Card className="section">
      <CardHeader>
        <CardTitle>Recent scans</CardTitle>
      </CardHeader>
      <CardContent>
        {scans.length === 0 ? <p className="muted">No scans yet.</p> : scans.map((scan) => (
          <div className="scan" key={scan.id}>
            <strong>{roots.find((root) => root.id === scan.rootId)?.label ?? scan.rootId}</strong>{' '}
            <span className="status">{scan.status}</span>
            <div className="muted">
              Found {scan.found} · Indexed {scan.indexed} · Errors {errorsCount(scan.errors)}
            </div>
            {Array.isArray(scan.errors) && scan.errors.length > 0 && (
              <ul className="muted">
                {scan.errors.map((message, index) => (
                  <li key={`${index}-${message}`}>{message}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  </main>;
}

export function RootsScansPage({ serverOrigin }: { serverOrigin: string }) {
  const queryClient = useQueryClient();
  const [newRoot, setNewRoot] = useAtom(newRootDraftAtom);
  const [rootEdit, setRootEdit] = useAtom(rootEditDraftAtom);
  const [, setError] = useAtom(errorAtom);
  const [, setNotice] = useAtom(noticeAtom);
  const rootsQuery = useQuery(rootsQueryOptions(serverOrigin));
  const scansQuery = useQuery(scansQueryOptions(serverOrigin));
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
    onError: (error) => setError(error instanceof Error ? error.message : String(error)),
  });
  const editMutation = useMutation({
    mutationFn: () => {
      if (!rootEdit) {
        throw new Error('No root selected for editing.');
      }
      return window.henshin.request(`/api/roots/${encodeURIComponent(rootEdit.id)}`, 'PATCH', {
        label: rootEdit.label,
        exclusions: splitExclusions(rootEdit.exclusions),
      });
    },
    onSuccess: async () => {
      setRootEdit(null);
      await refreshRoots();
      setNotice('Root updated.');
    },
    onError: (error) => setError(error instanceof Error ? error.message : String(error)),
  });
  const scanMutation = useMutation({
    mutationFn: (root: Root) =>
      window.henshin.request(`/api/roots/${encodeURIComponent(root.id)}/scan`, 'POST'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: scansQueryOptions(serverOrigin).queryKey }),
    onError: (error) => setError(error instanceof Error ? error.message : String(error)),
  });
  const removeMutation = useMutation({
    mutationFn: (root: Root) =>
      window.henshin.request(`/api/roots/${encodeURIComponent(root.id)}`, 'DELETE'),
    onSuccess: refreshRoots,
    onError: (error) => setError(error instanceof Error ? error.message : String(error)),
  });
  return <RootsScansView
    roots={rootsQuery.data ?? []}
    scans={scansQuery.data ?? []}
    newRoot={newRoot}
    setNewRoot={setNewRoot}
    rootEdit={rootEdit}
    setRootEdit={setRootEdit}
    onAddRoot={() => {
      setError('');
      addMutation.mutate();
    }}
    onEditRoot={(root) => setRootEdit({
      id: root.id,
      label: root.label,
      exclusions: root.exclusions.join(', '),
    })}
    onSaveEdit={() => {
      setError('');
      editMutation.mutate();
    }}
    onCancelEdit={() => setRootEdit(null)}
    onStartScan={(root) => {
      setError('');
      scanMutation.mutate(root);
    }}
    onRemoveRoot={(root) => {
      if (confirm(`Remove root “${root.label}” from Henshin? Files are not changed.`)) {
        setError('');
        removeMutation.mutate(root);
      }
    }} />;
}

function Field({
  label,
  value,
  set,
}: {
  label: string;
  value: string;
  set: (value: string) => void;
}) {
  return (
    <Label className="field">
      <span>{label}</span>
      <Input type="text" value={value} onChange={(event) => set(event.target.value)} />
    </Label>
  );
}
