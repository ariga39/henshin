import { RootManagementFeature } from './root-management.js';
import { ScanProgressFeature } from './scan-progress.js';

export function RootsScansPage({ serverOrigin }: { serverOrigin: string }) {
  return (
    <main className="pt-6">
      <RootManagementFeature serverOrigin={serverOrigin} />
      <ScanProgressFeature serverOrigin={serverOrigin} />
    </main>
  );
}
