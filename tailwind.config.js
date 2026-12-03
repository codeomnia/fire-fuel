/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: { sans: ['Manrope', 'system-ui', 'sans-serif'] },
      boxShadow: { soft: '0 1px 2px rgb(20 23 28 / .05), 0 8px 24px -12px rgb(20 23 28 / .18)' },
      colors: {
        primary: {
          50: '#fef2f2',
          100: '#fee2e2',
          200: '#fecaca',
          300: '#fca5a5',
          400: '#f87171',
          500: '#ef4444',
          600: '#e03a2c',
          700: '#c42b1f',
          800: '#9f2118',
          900: '#7f1d1d',
        },
      },
      fontSize: {
        'tablet': ['1.125rem', { lineHeight: '1.75rem' }],
      },
    },
  },
  plugins: [],
}
