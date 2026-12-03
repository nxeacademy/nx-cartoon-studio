/** @type {import('tailwindcss').Config} */
// Tokens sampled from the reference UI image — see docs/UI_TOKENS.md.
export default {
  content: ['./src/renderer/**/*.{ts,tsx,html}', './src/features/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        nx: {
          bg: '#0A0D29', bg2: '#12173E', panel: '#171D42', panel2: '#0D1030', panel3: '#232A5E',
          border: '#2E2A6E', primary: '#7C3AED', primary2: '#8B5CF6', violet: '#7328FA',
          accent: '#3B82F6', cyan: '#22D3EE', green: '#22C55E', text: '#E7EAF6', muted: '#9AA3CC',
        },
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
