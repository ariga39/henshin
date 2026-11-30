import { useForm, useStore } from '@tanstack/react-form';
import { useAtom } from 'jotai';
import { useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card.js';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { errorAtom } from '../shell/shell-state.js';
import { newRootDraftAtom, rootEditDraftAtom, rootEditPatch } from './root-state.js';
import type { RootEditDraft } from './root-state.js';
import { useRootMutation, useRoots } from '../api/roots.js';
import type { Root } from '../api/queries.js';

const splitExclusions = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const emptyEditDraft: RootEditDraft = { id: '', label: '', serverPath: '', originalServerPath: '', exclusions: '' };

export function RootManagementFeature({ serverOrigin }: { serverOrigin: string }) {
  const [newRoot, setNewRoot] = useAtom(newRootDraftAtom);
  const [rootEdit, setRootEdit] = useAtom(rootEditDraftAtom);
  const [, setError] = useAtom(errorAtom);
  const rootsQuery = useRoots(serverOrigin);
  const roots = rootsQuery.data ?? [];
  const rootMutation = useRootMutation(serverOrigin);
  const addForm = useForm({
    defaultValues: newRoot,
    onSubmit: ({ value }) => {
      setError('');
      rootMutation.mutate({
        method: 'POST',
        completion: { kind: 'add', draft: value },
        body: { label: value.label, serverPath: value.serverPath, exclusions: splitExclusions(value.exclusions) },
      });
    },
  });
  const addValues = useStore(addForm.baseStore, (state) => state.values);
  const editForm = useForm({
    defaultValues: rootEdit ?? emptyEditDraft,
    onSubmit: ({ value }) => {
      setError('');
      rootMutation.mutate({
        id: value.id,
        method: 'PATCH',
        body: rootEditPatch(value),
        completion: { kind: 'edit', draft: value },
      });
    },
  });
  const editValues = useStore(editForm.baseStore, (state) => state.values);

  useEffect(() => {
    if (addValues.label !== newRoot.label || addValues.serverPath !== newRoot.serverPath || addValues.exclusions !== newRoot.exclusions) {
      addForm.reset(newRoot);
    }
  }, [addForm, addValues, newRoot]);
  useEffect(() => {
    if (rootEdit && (editValues.id !== rootEdit.id || editValues.label !== rootEdit.label || editValues.serverPath !== rootEdit.serverPath
      || editValues.originalServerPath !== rootEdit.originalServerPath || editValues.exclusions !== rootEdit.exclusions)) {
      editForm.reset(rootEdit);
    }
  }, [editForm, editValues, rootEdit]);

  const removeRoot = (root: Root) => rootMutation.mutate({ id: root.id, method: 'DELETE', completion: { kind: 'remove' } });
  const startEditing = (root: Root) => {
    const draft = { id: root.id, label: root.label, serverPath: root.serverPath, originalServerPath: root.serverPath, exclusions: root.exclusions.join(', ') };
    editForm.reset(draft);
    setRootEdit(draft);
  };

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
            <Button type="button" variant="outline" disabled={rootMutation.isPending} onClick={() => startEditing(root)}>Edit</Button>
            <Button type="button" variant="destructive" onClick={() => {
              if (confirm(`Remove root “${root.label}” from Henshin? Files are not changed.`)) {
                setError('');
                removeRoot(root);
              }
            }} disabled={rootMutation.isPending}>Remove</Button>
          </div>
          <div className="text-xs leading-[normal] text-muted-foreground">Exclusions: {root.exclusions.join(', ') || 'None'}</div>
          {rootEdit?.id === root.id && <form className="flex flex-wrap gap-3" onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); void editForm.handleSubmit(); }}>
            <editForm.Field name="label">
              {(field) => <Field label="Label" value={field.state.value} set={(label) => {
                field.handleChange(label);
                setRootEdit({ ...rootEdit, label });
              }} />}
            </editForm.Field>
            <editForm.Field name="serverPath">
              {(field) => <Field label="Server path" value={field.state.value} set={(serverPath) => {
                field.handleChange(serverPath);
                setRootEdit({ ...rootEdit, serverPath });
              }} />}
            </editForm.Field>
            <editForm.Field name="exclusions">
              {(field) => <Field label="Excluded folders (comma separated)" value={field.state.value} set={(exclusions) => {
                field.handleChange(exclusions);
                setRootEdit({ ...rootEdit, exclusions });
              }} />}
            </editForm.Field>
            <p className="w-full text-xs leading-[normal] text-muted-foreground">Change this only when the same collection moves to a new path. To use a different collection, add it as a new root.</p>
            <div className="flex flex-wrap items-center gap-[10px]">
              <Button type="submit" disabled={rootMutation.isPending}>Save changes</Button>
              <Button type="button" variant="outline" onClick={() => setRootEdit(null)}>Cancel</Button>
            </div>
          </form>}
        </div>)}
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Add a server root</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); void addForm.handleSubmit(); }}>
          <div className="flex flex-wrap gap-3">
            <addForm.Field name="label">
              {(field) => <Field label="Label" value={field.state.value} set={(label) => {
                field.handleChange(label);
                setNewRoot({ ...newRoot, label });
              }} />}
            </addForm.Field>
            <addForm.Field name="serverPath">
              {(field) => <Field label="Server path" value={field.state.value} set={(serverPath) => {
                field.handleChange(serverPath);
                setNewRoot({ ...newRoot, serverPath });
              }} />}
            </addForm.Field>
            <addForm.Field name="exclusions">
              {(field) => <Field label="Excluded folders (comma separated)" value={field.state.value} set={(exclusions) => {
                field.handleChange(exclusions);
                setNewRoot({ ...newRoot, exclusions });
              }} />}
            </addForm.Field>
          </div>
          <Button type="submit" disabled={rootMutation.isPending}>Add root</Button>
        </form>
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
