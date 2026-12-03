import { useForm, useStore } from '@tanstack/react-form';
import { useAtom, useAtomValue, useStore as useJotaiStore } from 'jotai';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card.js';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';
import {
  newRootDraftAtom,
  remainingRootEditOverrides,
  rootEditDraftAtom,
  rootEditOverrides,
  rootEditOverridesAfterFailure,
  rootEditPatch,
  rootEditPendingAtom,
  rootEditValues,
  sameRootFormValues,
} from './root-state.js';
import type { NewRootDraft, RootEditDraft, RootEditPatch, RootEditValues } from './root-state.js';
import { useRootMutation, useRoots } from '../api/roots.js';
import type { Root } from '../api/queries.js';

const splitExclusions = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
const emptyRootDraft: NewRootDraft = { label: '', serverPath: '', exclusions: '' };

export function RootManagementFeature({ serverOrigin }: { serverOrigin: string }) {
  const [rootEdit, setRootEdit] = useAtom(rootEditDraftAtom);
  const [, setError] = useAtom(errorAtom);
  const [, setNotice] = useAtom(noticeAtom);
  const rootsQuery = useRoots(serverOrigin);
  const roots = rootsQuery.data ?? [];
  const rootMutation = useRootMutation(serverOrigin);
  const rootWritePending = rootMutation.isPending;

  const writeRoot = async (
    variables: { id?: string; method: 'POST' | 'PATCH' | 'DELETE'; body?: unknown },
    notice?: string,
  ) => {
    try {
      await rootMutation.mutateAsync(variables);
      if (notice) {
        setNotice(notice);
      }
    } catch (error) {
      setError(errorMessage(error));
      throw error;
    }
  };
  const removeRoot = (root: Root) => {
    if (!rootWritePending) {
      void writeRoot({ id: root.id, method: 'DELETE' }).catch(() => undefined);
    }
  };
  const startEditing = (root: Root) => {
    setRootEdit({ id: root.id, overrides: {} });
  };

  return (
    <>
      <Card className="mb-[18px]">
        <CardHeader>
          <CardTitle>Server roots</CardTitle>
        </CardHeader>
        <CardContent>
          {!serverOrigin && (
            <p className="text-xs leading-[normal] text-muted-foreground">
              Connect to the server to load roots.
            </p>
          )}
          {serverOrigin && rootsQuery.isPending && (
            <p role="status" className="text-xs leading-[normal] text-muted-foreground">
              Loading server roots…
            </p>
          )}
          {rootsQuery.isError && (
            <p role="alert" className="text-xs leading-[normal] text-destructive">
              Could not load server roots: {errorMessage(rootsQuery.error)}
            </p>
          )}
          {serverOrigin && !rootsQuery.isPending && !rootsQuery.isError && roots.length === 0 && (
            <p className="text-xs leading-[normal] text-muted-foreground">
              No server roots configured.
            </p>
          )}
          {roots.map((root) => (
            <div className="border-t border-border py-3" key={root.id}>
              <div className="flex flex-wrap items-center gap-[10px]">
                <strong>{root.label}</strong>
                <span className="text-xs leading-[normal] text-muted-foreground">
                  {root.serverPath}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={rootWritePending}
                  onClick={() => startEditing(root)}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    if (
                      confirm(`Remove root “${root.label}” from Henshin? Files are not changed.`)
                    ) {
                      setError('');
                      removeRoot(root);
                    }
                  }}
                  disabled={rootWritePending}
                >
                  Remove
                </Button>
              </div>
              <div className="text-xs leading-[normal] text-muted-foreground">
                Exclusions: {root.exclusions.join(', ') || 'None'}
              </div>
              {rootEdit?.id === root.id && (
                <EditRootForm
                  key={rootEdit.id}
                  draft={rootEdit}
                  getLatestRoot={rootsQuery.getLatestRoot}
                  serverValues={rootFormValues(root)}
                  rootWritePending={rootWritePending}
                  onCancel={() => setRootEdit(null)}
                  onSubmit={async (draft, body) => {
                    setError('');
                    await writeRoot({ id: draft.id, method: 'PATCH', body }, 'Root updated.');
                  }}
                />
              )}
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Add a server root</CardTitle>
        </CardHeader>
        <CardContent>
          <AddRootForm
            rootWritePending={rootWritePending}
            onSubmit={async (draft) => {
              setError('');
              await writeRoot(
                {
                  method: 'POST',
                  body: {
                    label: draft.label,
                    serverPath: draft.serverPath,
                    exclusions: splitExclusions(draft.exclusions),
                  },
                },
                'Root added.',
              );
            }}
          />
        </CardContent>
      </Card>
    </>
  );
}

function AddRootForm({
  rootWritePending,
  onSubmit,
}: {
  rootWritePending: boolean;
  onSubmit: (draft: NewRootDraft) => Promise<void>;
}) {
  const [draft, setDraft] = useAtom(newRootDraftAtom);
  const store = useJotaiStore();
  const form = useForm({
    defaultValues: draft,
    listeners: { onChange: ({ formApi }) => setDraft(formApi.state.values) },
    onSubmit: async ({ value }) => {
      try {
        await onSubmit(value);
        if (sameRootFormValues(store.get(newRootDraftAtom), value)) {
          store.set(newRootDraftAtom, emptyRootDraft);
          form.reset(emptyRootDraft);
        }
      } catch {
        // The mutation error handler shows the server message and keeps the draft available.
      }
    },
  });
  const isSubmitting = useStore(form.store, (state) => state.isSubmitting);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!rootWritePending) {
          void form.handleSubmit();
        }
      }}
    >
      <div className="flex flex-wrap gap-3">
        <form.Field name="label">
          {(field) => <Field label="Label" value={field.state.value} set={field.handleChange} />}
        </form.Field>
        <form.Field name="serverPath">
          {(field) => (
            <Field label="Server path" value={field.state.value} set={field.handleChange} />
          )}
        </form.Field>
        <form.Field name="exclusions">
          {(field) => (
            <Field
              label="Excluded folders (comma separated)"
              value={field.state.value}
              set={field.handleChange}
            />
          )}
        </form.Field>
      </div>
      <Button type="submit" disabled={isSubmitting || rootWritePending}>
        Add root
      </Button>
    </form>
  );
}

function EditRootForm({
  draft,
  getLatestRoot,
  serverValues,
  rootWritePending,
  onCancel,
  onSubmit,
}: {
  draft: RootEditDraft;
  getLatestRoot: (id: string) => Root | undefined;
  serverValues: RootEditValues;
  rootWritePending: boolean;
  onCancel: () => void;
  onSubmit: (draft: RootEditDraft, body: RootEditPatch) => Promise<void>;
}) {
  const store = useJotaiStore();
  const pending = useAtomValue(rootEditPendingAtom);
  const pendingValues = pending?.id === draft.id ? pending.values : null;
  const baseline = rootEditValues(serverValues, {}, pendingValues);
  const values = rootEditValues(serverValues, draft.overrides, pendingValues);
  const isDirty = Object.keys(draft.overrides).length > 0;
  const setField = (field: keyof RootEditValues, value: string) => {
    store.set(rootEditDraftAtom, {
      id: draft.id,
      overrides: rootEditOverrides({ ...values, [field]: value }, baseline),
    });
  };
  const submit = async () => {
    if (rootWritePending || !isDirty) {
      return;
    }
    const submitted = values;
    const submittedOverrides = draft.overrides;
    store.set(rootEditPendingAtom, { id: draft.id, values: submitted });
    try {
      await onSubmit(draft, rootEditPatch(draft.overrides));
      const current = store.get(rootEditDraftAtom);
      if (current?.id === draft.id) {
        const remaining = remainingRootEditOverrides(current.overrides, submitted);
        store.set(
          rootEditDraftAtom,
          Object.keys(remaining).length ? { id: draft.id, overrides: remaining } : null,
        );
      }
    } catch {
      const current = store.get(rootEditDraftAtom);
      if (current?.id === draft.id) {
        const latestRoot = getLatestRoot(draft.id);
        store.set(rootEditDraftAtom, {
          id: draft.id,
          overrides: rootEditOverridesAfterFailure(
            submittedOverrides,
            current.overrides,
            latestRoot ? rootFormValues(latestRoot) : serverValues,
          ),
        });
      }
    } finally {
      if (store.get(rootEditPendingAtom)?.id === draft.id) {
        store.set(rootEditPendingAtom, null);
      }
    }
  };

  return (
    <form
      className="flex flex-wrap gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void submit();
      }}
    >
      <Field label="Label" value={values.label} set={(value) => setField('label', value)} />
      <Field
        label="Server path"
        value={values.serverPath}
        set={(value) => setField('serverPath', value)}
      />
      <Field
        label="Excluded folders (comma separated)"
        value={values.exclusions}
        set={(value) => setField('exclusions', value)}
      />
      <p className="w-full text-xs leading-[normal] text-muted-foreground">
        Change this only when the same collection moves to a new path. To use a different
        collection, add it as a new root.
      </p>
      <div className="flex flex-wrap items-center gap-[10px]">
        <Button type="submit" disabled={rootWritePending || !isDirty}>
          Save changes
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function rootFormValues(root: Root): RootEditValues {
  return {
    label: root.label,
    serverPath: root.serverPath,
    exclusions: root.exclusions.join(', '),
  };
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
    <Label className="my-3 flex min-w-[200px] flex-1 flex-col gap-1.5">
      <span>{label}</span>
      <Input
        className="rounded-lg bg-white px-[10px] py-[10px]"
        type="text"
        value={value}
        onChange={(event) => set(event.target.value)}
      />
    </Label>
  );
}
