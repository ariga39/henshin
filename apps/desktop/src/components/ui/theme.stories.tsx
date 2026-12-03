import type { Meta, StoryObj } from '@storybook/react';

const colors = [
  ['background', 'Application canvas'],
  ['foreground', 'Primary text'],
  ['card', 'Card surface'],
  ['card-foreground', 'Card text'],
  ['primary', 'Primary action'],
  ['primary-foreground', 'Primary action text'],
  ['secondary', 'Secondary action'],
  ['secondary-foreground', 'Secondary action text'],
  ['destructive', 'Destructive action'],
  ['destructive-surface', 'Destructive notice surface'],
  ['success', 'Success surface'],
  ['success-foreground', 'Success text'],
  ['popover', 'Popover surface'],
  ['popover-foreground', 'Popover text'],
  ['border', 'Borders'],
  ['accent', 'Accent surface'],
  ['accent-foreground', 'Accent text'],
  ['muted', 'Muted surface'],
  ['input', 'Input border'],
  ['ring', 'Focus ring'],
  ['muted-foreground', 'Secondary text'],
] as const;

function Theme() {
  return (
    <main className="grid max-w-5xl gap-8 text-foreground">
      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Semantic colors</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {colors.map(([token, label]) => (
            <div key={token} className="overflow-hidden rounded-lg border border-border bg-card">
              <div
                className="h-16 border-b border-border"
                style={{ backgroundColor: `var(--${token})` }}
                aria-label={`${label}: ${token}`}
              />
              <div className="grid gap-1 p-3">
                <span className="text-sm font-medium">{label}</span>
                <code className="text-xs text-muted-foreground">--{token}</code>
                <code className="text-xs text-muted-foreground">{`var(--${token})`}</code>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Typography</h2>
        <div className="grid gap-3 rounded-xl border border-border bg-card p-6 text-card-foreground">
          <p className="text-xs">Extra small · 12px · text-xs</p>
          <p className="text-sm">Small · 14px · text-sm</p>
          <p className="text-base">Base · 16px · text-base</p>
          <p className="text-lg">Large · 18px · text-lg</p>
          <p className="text-xl font-semibold">Extra large · 20px · text-xl</p>
          <p className="font-sans text-sm text-muted-foreground">
            Font stack: Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif
          </p>
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Corners and borders</h2>
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-6">
          {[
            ['rounded-sm', 'Small'],
            ['rounded-md', 'Medium'],
            ['rounded-lg', 'Large'],
            ['rounded-xl', 'Extra large'],
            ['rounded-full', 'Pill'],
          ].map(([radius, label]) => (
            <div
              key={radius}
              className={`grid size-20 place-items-center border-2 border-border ${radius}`}
            >
              <span className="text-xs text-muted-foreground">{label}</span>
            </div>
          ))}
          <div className="grid gap-2 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <span className="w-16 border-t border-border" />
              1px border
            </div>
            <div className="flex items-center gap-2">
              <span className="w-16 border-t-2 border-input" />
              2px input border
            </div>
            <div className="flex items-center gap-2">
              <span className="w-16 border-t-[3px] border-ring" />
              3px focus ring
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

const meta = { title: 'Foundations/Theme', component: Theme } satisfies Meta<typeof Theme>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = {};
