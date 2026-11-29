export function coverUrl(key: string): string {
  return `henshin-cover://covers/${encodeURIComponent(key)}`;
}
