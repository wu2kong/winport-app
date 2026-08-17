/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        sidebar: '#0f172a',
        sidebarHover: '#1e293b',
        accent: '#3b82f6',
        accentHover: '#2563eb',
      },
    },
  },
  plugins: [],
}
