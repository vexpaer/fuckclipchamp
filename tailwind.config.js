/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        studio: {
          bg: '#0f1014',
          surface: '#17181f',
          panel: '#1d1f29',
          elevated: '#252836',
          border: '#2d3142',
          accent: '#7c5cff',
          accentHover: '#9278ff',
          cyan: '#22d3ee',
          amber: '#f59e0b',
          emerald: '#10b981',
          rose: '#f43f5e',
        },
      },
    },
  },
  plugins: [],
};
