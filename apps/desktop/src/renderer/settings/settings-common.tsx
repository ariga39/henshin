import { Label } from '@/components/ui/label';
import type { ReactNode } from 'react';
import type { DesktopConfigView } from '../../shared/ipc.js';

export type Config = DesktopConfigView;

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Label className="grid gap-1.5">
      {label}
      {children}
    </Label>
  );
}

export function Check({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-start gap-2 text-sm text-foreground">
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
