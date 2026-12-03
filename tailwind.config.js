/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        nx: {
          bg: '#0B1026', panel: '#12172F', panel2: '#171D3A', panel3: '#1E2547',
          border: '#2A3160', primary: '#7C3AED', primary2: '#8B5CF6',
          accent: '#3B82F6', cyan: '#22D3EE', green: '#22C55E', text: '#E7EAF6', muted: '#8B93B8',
        },
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
