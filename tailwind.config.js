/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        fluent: {
          bg: '#f3f3f3',
          surface: '#f9f9f9',
          card: '#ffffff',
          stroke: 'rgba(0, 0, 0, 0.06)',
          strokeStrong: 'rgba(0, 0, 0, 0.1)',
          text: '#1a1a1a',
          textSecondary: '#5d5d5d',
          textTertiary: '#8a8a8a',
          accent: '#005fb8',
          accentHover: '#0056a4',
          accentSoft: 'rgba(0, 95, 184, 0.1)',
          hover: 'rgba(0, 0, 0, 0.04)',
          press: 'rgba(0, 0, 0, 0.06)',
          success: '#0f7b0f',
          successSoft: 'rgba(15, 123, 15, 0.1)',
          danger: '#c42b1c',
          dangerSoft: 'rgba(196, 43, 28, 0.1)',
          warn: '#9d5d00',
          warnSoft: 'rgba(157, 93, 0, 0.1)',
        },
        // keep aliases used by older classNames during transition
        accent: '#005fb8',
        accentHover: '#0056a4',
        sidebar: '#f3f3f3',
        sidebarHover: 'rgba(0, 0, 0, 0.04)',
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI Variable"',
          '"Segoe UI"',
          'sans-serif',
        ],
      },
      borderRadius: {
        fluent: '8px',
        'fluent-sm': '4px',
        'fluent-lg': '12px',
      },
      boxShadow: {
        fluent: '0 2px 4px rgba(0, 0, 0, 0.04), 0 0 2px rgba(0, 0, 0, 0.06)',
        'fluent-lg': '0 8px 16px rgba(0, 0, 0, 0.14)',
      },
    },
  },
  plugins: [],
}
