import type { ReactNode } from 'react';

export const appViews = [
  { label: 'Library', path: '/library', routePath: 'library' },
  { label: 'Roots & Scans', path: '/roots', routePath: 'roots' },
  { label: 'Settings', path: '/settings', routePath: 'settings' },
] as const;
export type AppTab = (typeof appViews)[number]['label'];
export type AppView = (typeof appViews)[number];

export function AppShell({
  activeTab,
  onSelectTab,
  children,
}: {
  activeTab: AppTab;
  onSelectTab: (view: AppView) => void;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-[1440px] px-8 py-6 [@media(max-width:720px)]:p-4">
      <header className="flex items-center justify-between border-b border-border pb-4 [@media(max-width:600px)]:flex-wrap [@media(max-width:600px)]:gap-3">
        <div className="text-[21px] font-bold tracking-[-.04em]">Henshin</div>
        <nav className="flex gap-2" aria-label="Main navigation">
          {appViews.map((view) => (
            <button
              type="button"
              key={view.label}
              aria-current={activeTab === view.label ? 'page' : undefined}
              className={`cursor-pointer rounded-lg border border-transparent px-3 py-2 text-base font-normal leading-normal [font-family:inherit] focus-visible:outline-2 focus-visible:outline-ring ${activeTab === view.label ? 'bg-accent text-accent-foreground' : 'bg-transparent text-muted-foreground'}`}
              onClick={() => onSelectTab(view)}
            >
              {view.label}
            </button>
          ))}
        </nav>
      </header>
      {children}
    </div>
  );
}
