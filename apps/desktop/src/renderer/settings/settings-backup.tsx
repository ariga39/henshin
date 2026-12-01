import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function SettingsBackup() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Database backup and restore</CardTitle>
        <CardDescription>
          Back up or restore the server database from its command line.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm text-muted-foreground">
        <p>
          Use the server CLI:{' '}
          <code>henshin-server backup --data-dir &lt;dir&gt; --out &lt;file.sqlite&gt;</code> works
          while the server is running or stopped. Restore with{' '}
          <code>henshin-server restore --data-dir &lt;dir&gt; --in &lt;file.sqlite&gt;</code> only
          while the server is stopped. Restore keeps the previous database and WAL/SHM files in a{' '}
          <code>pre-restore-*</code> folder and clears covers for regeneration.
        </p>
        <p>
          <strong>Included:</strong> the application database (roots, entries, E-Hentai metadata and
          tags, personal titles, notes, tag overrides, and open history).{' '}
          <strong>Outside this backup:</strong> original comic files on the NAS, server secrets and
          ExHentai credentials, this device’s <code>desktop-config.json</code>, and the regenerable
          cover cache.
        </p>
      </CardContent>
    </Card>
  );
}
