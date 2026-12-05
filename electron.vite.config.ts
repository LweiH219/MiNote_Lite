import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['electron-updater'] })],
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared')
      }
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/main/index.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve(__dirname, 'src/shared')
      }
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/preload/index.ts')
        }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src/renderer/src'),
        '@shared': resolve(__dirname, 'src/shared')
      }
    },
    css: {
      postcss: {
        plugins: [
          tailwindcss({
            content: [
              resolve(__dirname, 'src/renderer/index.html'),
              resolve(__dirname, 'src/renderer/src/**/*.{js,ts,jsx,tsx}')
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
          }),
          autoprefixer()
        ]
      }
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html')
        }
      }
    }
  }
})
