/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // "Black Forest" greens
        forest: {
          50: '#e9f2ec',
          100: '#cfe2d6',
          200: '#a8c7b4',
          300: '#7ea891',
          400: '#5c8a73',
          500: '#416d59',
          600: '#2f5745',
          700: '#1d4531',
          800: '#143424',
          900: '#0d2419',
          950: '#06150f',
        },
        // Primary accent
        lilac: {
          50: '#f5f1ff',
          100: '#ece4ff',
          200: '#ddd0ff',
          300: '#c8b4ff',
          400: '#b394ff',
          500: '#9d74ff',
          600: '#8250f5',
          700: '#6a3dd0',
          800: '#5530a6',
          900: '#41257d',
        },
        // Secondary accent
        butter: {
          50: '#fffbe8',
          100: '#fff5c6',
          200: '#ffe48a',
          300: '#ffd95e',
          400: '#f7c72e',
          500: '#e0ac0d',
          600: '#b38407',
          700: '#8a6608',
          800: '#5e4608',
          900: '#3d2f06',
        },
        // Semantic (dark-bg tuned)
        success: {
          DEFAULT: '#34d399',
          dim: '#0d3a2b',
        },
        warning: {
          DEFAULT: '#fbbf24',
          dim: '#3a2c07',
        },
        error: {
          DEFAULT: '#f87171',
          dim: '#3d1414',
        },
        info: {
          DEFAULT: '#7dd3fc',
          dim: '#0c2f3d',
        },
        // Text system
        ink: {
          DEFAULT: '#e8f0ea',
          muted: '#9db8a8',
          faint: '#6e887a',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.75rem', { lineHeight: '1rem' }],
      },
      borderRadius: {
        md: '6px',
        lg: '10px',
        xl: '14px',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'toast-in': {
          from: { opacity: '0', transform: 'translateY(8px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 200ms ease-out both',
        'toast-in': 'toast-in 200ms ease-out both',
        shimmer: 'shimmer 1.5s infinite',
      },
    },
  },
  plugins: [],
};
