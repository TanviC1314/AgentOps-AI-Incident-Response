/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Sidebar and chrome. Content surfaces use the default slate scale.
        navy: { 950: "#0b1424", 900: "#0f1b2d", 800: "#16263d", 700: "#1f3350" },
      },
      fontFamily: { sans: ["Inter", "Segoe UI", "system-ui", "-apple-system", "Roboto", "Helvetica Neue", "Arial", "sans-serif"] },
      fontSize: { "2xs": ["11px", "14px"] },
    },
  },
  plugins: [],
};
