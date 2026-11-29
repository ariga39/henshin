import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { connectionForSave, emptyConfig, readConfig, writeConfig } from './config.js';
import type { DesktopConfig } from './config.js';
import type { DesktopConfigInput, DesktopConfigView, EntryToOpen, ReaderProfile } from '../shared/ipc.js';
import type { WebContents } from 'electron';
import { installExternalNavigationPolicy } from './externalLinks.js';
import { request, serverApiUrl } from './api.js';
import { resolveLocalPath } from './paths.js';
import { launchReader } from './reader.js';
import { versionOpenBody } from '../shared/versions.js';

protocol.registerSchemesAsPrivileged([{ scheme: 'henshin-cover', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
let config: DesktopConfig;
const smokeMode = process.env.HENSHIN_SMOKE === '1';
const smokeMarkerTimeoutMs = 5000;
const smokeMarkerPollMs = 100;
const smokeObservationMs = 750;
let smokeFinished = false;
const configView = (): DesktopConfigView => ({ connection: { url: config.connection.url, tokenConfigured: !!config.connection.token }, mappings: config.mappings, readers: config.readers });
const persist = async () => writeConfig(app.getPath('userData'), config);
const failSmoke = (message: string) => {
  if (smokeFinished) {
    return;
  }
  smokeFinished = true;
  process.stderr.write(`HENSHIN_SMOKE_FAILED: ${message}\n`, () => app.exit(1));
};
async function hasVisibleAppMarker(webContents: WebContents) {
  const isVisible: unknown = await webContents.executeJavaScript(`new Promise(resolve => {
    requestAnimationFrame(() => {
      const root = document.querySelector('#root');
      const header = root?.querySelector('header');
      if (!header) {
        resolve(false);
        return;
      }
      const brand = header.querySelector('div');
      const nav = header.querySelector('nav');
      const labels = Array.from(nav?.querySelectorAll('button') ?? []).map(button => button.innerText.trim());
      const isVisible = element => {
        if (!element) return false;
        const bounds = element.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0 && bounds.right > 0 && bounds.bottom > 0 && bounds.left < innerWidth && bounds.top < innerHeight && element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      };
      resolve(brand?.innerText.trim() === 'Henshin' && isVisible(brand) && isVisible(nav) && ['Library', 'Roots & Scans', 'Settings'].every(label => labels.includes(label)));
    });
  })`);
  return isVisible === true;
}
async function waitForVisibleAppMarker(webContents: WebContents) {
  const deadline = Date.now() + smokeMarkerTimeoutMs;
  while (Date.now() < deadline) {
    if (await hasVisibleAppMarker(webContents)) {
      return;
    }
    await new Promise<void>(resolve => {
      setTimeout(resolve, smokeMarkerPollMs);
    });
  }
  throw new Error('renderer shell marker did not become visible within 5 seconds');
}
const createWindow = () => {
  const window = new BrowserWindow({ width: 1240, height: 820, minWidth: 850, minHeight: 600, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const appUrl = pathToFileURL(path.join(__dirname, 'index.html')).href;
  installExternalNavigationPolicy(window.webContents, appUrl, url => {
    void shell.openExternal(url);
  });
  if (smokeMode) {
    window.once('closed', () => failSmoke('window closed before renderer smoke completed'));
    window.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (isMainFrame) {
        failSmoke(`renderer failed to load (${code}): ${description} (${url})`);
      }
    });
    window.webContents.on('render-process-gone', (_event, details) => {
      failSmoke(`renderer process exited: ${details.reason}`);
    });
    window.webContents.on('console-message', details => {
      if (details.level === 'error') {
        failSmoke(`renderer console error at ${details.sourceId}:${details.lineNumber}: ${details.message}`);
      }
    });
    window.webContents.once('did-finish-load', () => {
      void waitForVisibleAppMarker(window.webContents).then(() => {
        setTimeout(() => {
          if (smokeFinished) {
            return;
          }
          void hasVisibleAppMarker(window.webContents).then(isVisible => {
            if (!isVisible) {
              failSmoke('renderer shell marker disappeared during startup observation');
              return;
            }
            if (smokeFinished) {
              return;
            }
            smokeFinished = true;
            process.stdout.write('HENSHIN_SMOKE_PASSED: renderer visibly committed\n', () => app.exit(0));
          }).catch((error: unknown) => failSmoke(error instanceof Error ? error.message : String(error)));
        }, smokeObservationMs);
      }).catch((error: unknown) => failSmoke(error instanceof Error ? error.message : String(error)));
    });
  }
  void window.loadFile(path.join(__dirname, 'index.html'));
};

async function startApplication() {
  await app.whenReady();
  try { config = await readConfig(app.getPath('userData')); }
  catch (error) {
    config = emptyConfig();
    const message = error instanceof Error ? error.message : String(error);
    await dialog.showMessageBox({ type: 'error', title: 'Henshin configuration could not be read', message, detail: 'The app will open with empty settings. Save the connection and local settings to replace the damaged configuration.' });
  }
  protocol.handle('henshin-cover', async (requestUrl) => {
    const key = new URL(requestUrl.url).hostname;
    if (!key || key.includes('/') || key.includes('\\') || key.includes('..')) {
      return new Response('Invalid cover key', { status: 400 });
    }
    if (!config.connection.url || !config.connection.token) {
      return new Response('Not configured', { status: 401 });
    }
    try {
      const coverUrl = serverApiUrl(config.connection.url, `/api/covers/${encodeURIComponent(key)}`);
      const response = await fetch(coverUrl, { headers: { Authorization: `Bearer ${config.connection.token}` } });
      return new Response(response.body, { status: response.status, headers: { 'Content-Type': response.headers.get('content-type') ?? 'image/jpeg' } });
    } catch { return new Response('Could not reach the Henshin server', { status: 503 }); }
  });
  ipcMain.handle('config:get', () => configView());
  ipcMain.handle('config:save', async (_event, value: DesktopConfigInput): Promise<DesktopConfigView> => { config = { ...value, connection: connectionForSave(config.connection, { ...value.connection, token: value.connection.token ?? '' }), mappings: value.mappings, readers: value.readers }; await persist(); return configView(); });
  ipcMain.handle('api:request', async (_event, endpoint: string, method: string = 'GET', body?: unknown) => {
    const init: RequestInit = { method };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }
    return request(config.connection, endpoint, init);
  });
  ipcMain.handle('dialog:directory', async () => (await dialog.showOpenDialog({ properties: ['openDirectory'] })).filePaths[0] ?? null);
  ipcMain.handle('dialog:executable', async () => (await dialog.showOpenDialog({ properties: ['openFile'] })).filePaths[0] ?? null);
  ipcMain.handle('root:map', async (_event, rootId: string, folder: string) => { config.mappings[rootId] = folder; await persist(); return config.mappings; });
  ipcMain.handle('reader:save', async (_event, readers: Array<ReaderProfile>) => { config.readers = readers; await persist(); return config.readers; });
  ipcMain.handle('entry:open', async (_event, entry: EntryToOpen) => {
    const reader = config.readers.find(candidate => candidate.id === entry.readerId) ?? config.readers.find(candidate => candidate.isDefault);
    if (!reader) {
      throw new Error('Add or select a reader in Settings first.');
    }
    const file = await resolveLocalPath(config.mappings, entry.rootId, entry.relativePath);
    await launchReader(reader, file, filePath => shell.openPath(filePath));
    try {
      const stats = await request<{
        open_count: number;
        last_opened_at: number | null;
      }>(
        config.connection,
        `/api/entries/${encodeURIComponent(entry.id)}/open`,
        {
          method: 'POST',
          body: JSON.stringify(versionOpenBody(entry.versionId, randomUUID(), Math.floor(Date.now() / 1000))),
        },
      );
      return {
        stats: {
          openCount: stats.open_count,
          lastOpenedAt: stats.last_opened_at,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { warning: `Reader opened, but the server did not record this open: ${message}` };
    }
  });
  createWindow();
}
void startApplication();
app.on('window-all-closed', () => { if (process.platform !== 'darwin') {
  app.quit();
} });
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
