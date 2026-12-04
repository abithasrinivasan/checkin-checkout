/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#f0f4f9',
          100: '#dce5f1',
          200: '#bdcfe3',
          300: '#91b1d0',
          400: '#618eb9',
          500: '#3f71a0',
          600: '#2f5783',
          700: '#26466b',
          800: '#1e3855',
          900: '#0f1f33',
          950: '#091320',
        },
      },
    },
  },
  plugins: [],
}

