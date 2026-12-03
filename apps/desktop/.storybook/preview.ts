import '../src/renderer/styles.css';

const preview = {
  parameters: {
    layout: 'padded',
    backgrounds: {
      options: {
        application: { name: 'Application canvas', value: '#f6f4f0' },
        white: { name: 'White', value: '#ffffff' },
      },
      default: 'application',
    },
    viewport: {
      options: {
        desktopWide: {
          name: 'Desktop wide (1440 × 900)',
          styles: { width: '1440px', height: '900px' },
          type: 'desktop',
        },
        desktopCompact: {
          name: 'Desktop compact (1100 × 760)',
          styles: { width: '1100px', height: '760px' },
          type: 'desktop',
        },
        drawerNarrow: {
          name: 'Production drawer (900 × 800)',
          styles: { width: '900px', height: '800px' },
          type: 'mobile',
        },
        narrowStress: {
          name: 'Narrow stress (768 × 900)',
          styles: { width: '768px', height: '900px' },
          type: 'mobile',
        },
      },
      defaultViewport: 'desktopWide',
    },
  },
};

export default preview;
