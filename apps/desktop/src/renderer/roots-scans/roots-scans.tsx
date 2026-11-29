import { RootManagementFeature } from './root-management..js';
import { ScanProgressFeature } from './scan-progress..js';

export function RootsScansPage({ serverOrigin }: { serverOrigin: string }) {
  return <main className="content">
    <RootManagementFeature serverOrigin={serverOrigin} />
    <ScanProgressFeature serverOrigin={serverOrigin} />
  </main>;
}
