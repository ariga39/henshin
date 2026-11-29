import { Label } from '@/components/ui/label';
import type { ReactNode } from 'react';
import type { DesktopConfigView } from '../../shared/ipc.js';
import { desktopConfigQueryKey } from '../domain/query-options.js';

export type Config = DesktopConfigView;
export const configQueryKey = desktopConfigQueryKey;
export const emptyConfig: Config = {
  connection: { url: '', tokenConfigured: false },
  mappings: {},
  readers: [],
};

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <Label className="grid gap-1.5">{label}{children}</Label>;
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="flex items-start gap-2 text-sm text-stone-700">
    <input type="checkbox" className="mt-0.5 size-4 accent-stone-800" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span>{label}</span>
  </label>;
}

