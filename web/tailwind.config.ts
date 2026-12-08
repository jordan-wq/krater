import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{js,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#0C0F0E',
        basalt: '#1A201E',
        basaltLight: '#222A27',
        parchment: '#F3ECE0',
        accent: '#6EF2C4',
        accentHover: '#8FF6D2',
        sky: '#7DB7F0',
        mint: '#6EF2C4',
        ash: '#8C9690',
        amberMuted: '#E2A84B',
        redMuted: '#DF6C62',
      },
      fontFamily: {
        display: ['var(--font-newsreader)', 'Georgia', 'serif'],
        sans: ['var(--font-geist)', 'system-ui', 'sans-serif'],
      },
      maxWidth: { site: '1200px' },
    },
  },
} satisfies Config;
