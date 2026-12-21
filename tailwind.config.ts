import type { Config } from 'tailwindcss';

// Tokens mirror https://seifo-portfolio.vercel.app (dark #050505, blue #2563eb / #60a5fa, cyan #22d3ee, Inter).
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#050505',
        surface: '#0b0b0c',
        surface2: '#101010',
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
