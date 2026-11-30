export type ReaderProfile = {
  id: string;
  name: string;
  mode: 'executable' | 'system';
  executable?: string;
  args: Array<string>;
  isDefault: boolean;
};

export type DesktopConfigView = {
  connection: { url: string; tokenConfigured: boolean };
  mappings: Record<string, string>;
  readers: Array<ReaderProfile>;
};

export type DesktopConfigInput = {
  connection: { url: string; token?: string; tokenConfigured?: boolean };
  mappings: Record<string, string>;
  readers: Array<ReaderProfile>;
};

export type ConnectionInput = { url: string; token: string };

export type EntryToOpen = {
  id: string;
  readerId?: string;
  rootId: string;
  relativePath: string;
  versionId: string;
};

export type ReaderOpenResult = {
  stats?: { openCount: number; lastOpenedAt: number | null };
  warning?: string;
};

export interface DesktopBridge {
  getConfig(): Promise<DesktopConfigView>;
  saveConfig(config: DesktopConfigInput): Promise<DesktopConfigView>;
  saveConnection(connection: ConnectionInput): Promise<DesktopConfigView>;
  testConnection(connection: ConnectionInput): Promise<{ serverId: string; version: string }>;
  request<T>(endpoint: string, method?: string, body?: unknown): Promise<T>;
  chooseDirectory(): Promise<string | null>;
  chooseExecutable(): Promise<string | null>;
  mapRoot(rootId: string, folder: string): Promise<Record<string, string>>;
  saveReaders(readers: Array<ReaderProfile>): Promise<Array<ReaderProfile>>;
  openEntry(entry: EntryToOpen): Promise<ReaderOpenResult>;
}
