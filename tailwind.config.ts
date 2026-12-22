import type { Config } from 'tailwindcss';

// The colours of Seif's portfolio (https://seifo-portfolio.vercel.app): black, white, and its blue #2563eb for a quarter of what is seen.
// Backgrounds stay black. Blue is for what is chosen, pressed, or matters most on a page. Every surface and line comes from here.
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#050505',
        side: '#080808',
        surface: '#0b0b0b',
        raised: '#141414',
        surface2: '#1c1c1c',
        line: 'rgb(255 255 255 / 0.08)',
        line2: 'rgb(255 255 255 / 0.17)',
        tint: 'rgb(255 255 255 / 0.035)',
        tint2: 'rgb(255 255 255 / 0.08)',
        muted: '#a1a1aa',
        brand: { DEFAULT: '#2563eb', 300: '#93c5fd', 400: '#60a5fa', 500: '#3b82f6', 600: '#2563eb', cyan: '#22d3ee' },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
export default config;
