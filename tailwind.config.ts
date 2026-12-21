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
      boxShadow: {
        glow: '0 0 30px rgba(37,99,235,.35)',
        'glow-lg': '0 0 60px rgba(37,99,235,.45)',
      },
      keyframes: {
        orb: { '0%,100%': { transform: 'scale(1)' }, '50%': { transform: 'scale(1.08)' } },
        ring: { '0%': { transform: 'scale(.9)', opacity: '.6' }, '100%': { transform: 'scale(1.7)', opacity: '0' } },
        fadeup: { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'none' } },
      },
      animation: { orb: 'orb 2.4s ease-in-out infinite', ring: 'ring 1.8s ease-out infinite', fadeup: 'fadeup .4s ease both' },
    },
  },
  plugins: [],
};
export default config;
