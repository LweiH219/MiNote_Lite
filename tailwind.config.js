/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/renderer/index.html',
    './src/renderer/src/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      colors: {
        mi: {
          orange: '#FF6900',
          orangeHover: '#E65F00',
          orangeSoft: 'rgba(255, 105, 0, 0.14)'
        }
      },
      borderRadius: {
        hyper: '20px'
      }
    }
  },
  plugins: []
}
