import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#F1F0FF',
          100: '#E5E3FF',
          200: '#CECBFF',
          300: '#ADA7FF',
          400: '#8A80FF',
          500: '#635BFF',
          600: '#4F46E5',
          700: '#4338CA',
          800: '#3730A3',
          900: '#2E2A7A',
        },
        accent: {
          50: '#ECFDFB',
          100: '#CFFAF5',
          200: '#9BF2E8',
          300: '#5FE2D4',
          400: '#2AC9BB',
          500: '#14B8A6',
          600: '#0D9488',
          700: '#0F766E',
        },
        ink: {
          DEFAULT: '#0B1220',
          soft: '#1E293B',
          muted: '#64748B',
        },
        surface: '#F6F7FB',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px -12px rgba(15, 23, 42, 0.12)',
        lift: '0 18px 50px -20px rgba(15, 23, 42, 0.35)',
        glow: '0 0 0 1px rgba(99, 91, 255, 0.08), 0 20px 60px -20px rgba(99, 91, 255, 0.45)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(12px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.5s cubic-bezier(0.22, 1, 0.36, 1) both',
      },
    },
  },
  plugins: [],
};

export default config;
