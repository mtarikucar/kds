import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import path from 'path';

const host = process.env.TAURI_DEV_HOST;

// https://vitejs.dev/config/
export default defineConfig({
  // Served at the domain root now (hummytummy.com → this SPA). The old /app/
  // base is gone; nginx 301-redirects legacy /app/* → /*. Tauri desktop was
  // already root. Root base also makes main.tsx's routerBasename resolve to
  // undefined (it keys off BASE_URL === '/'), so links work at the root.
  base: '/',
  plugins: [
    react(),
    // Sentry plugin for source map upload (production builds only)
    process.env.SENTRY_AUTH_TOKEN && process.env.NODE_ENV === 'production'
      ? sentryVitePlugin({
          org: process.env.SENTRY_ORG,
          project: process.env.SENTRY_PROJECT_FRONTEND || 'restaurant-pos-frontend',
          authToken: process.env.SENTRY_AUTH_TOKEN,
          release: {
            name: `restaurant-pos-frontend@${process.env.VITE_APP_VERSION || 'dev'}`,
          },
          sourcemaps: {
            filesToDeleteAfterUpload: ['./dist/**/*.map'],
          },
          telemetry: false,
        })
      : null,
  ].filter(Boolean),
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },

  // Tauri expects a fixed port, fail if that port is not available
  server: {
    port: 5179,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 5179,
        }
      : undefined,
    proxy: {
      '/api': {
        target: process.env.VITE_API_URL || 'http://localhost:50080',
        changeOrigin: true,
      },
      '/uploads': {
        target: process.env.VITE_API_URL || 'http://localhost:50080',
        changeOrigin: true,
      },
      '/socket.io': {
        target: process.env.VITE_WS_URL || 'http://localhost:50080',
        changeOrigin: true,
        ws: true,
      },
    },
  },

  // Prevent vite from obscuring rust errors
  clearScreen: false,

  // Environment variables
  envPrefix: ['VITE_', 'TAURI_'],

  esbuild: {
    // Strip console.* and debugger in production builds. POS/KDS/customer
    // socket hooks collectively log ~70 console statements containing
    // orderId, tableId, customer phone, bill totals — fine in dev, PII in
    // a shared browser in prod.
    drop: process.env.NODE_ENV === 'production' ? ['console', 'debugger'] : [],
  },

  build: {
    // Tauri uses Chromium on Windows and WebKit on macOS and Linux
    // For web builds (non-Tauri), use modern target that supports BigInt
    target: process.env.TAURI_PLATFORM == 'windows'
      ? 'chrome105'
      : process.env.TAURI_PLATFORM
        ? 'safari13'
        : 'es2020',
    // Don't minify for debug builds
    minify: !process.env.TAURI_DEBUG ? 'esbuild' : false,
    // Always produce sourcemaps for Sentry error tracking
    // 'hidden' means source maps are generated but not referenced in the bundle
    // This keeps them available for error reporting tools while hiding them from users
    sourcemap: process.env.NODE_ENV === 'production' ? 'hidden' : true,
    rollupOptions: {
      // Mark Tauri plugins as external for web builds
      // These are only available in Tauri desktop environment
      external: process.env.TAURI_PLATFORM ? [] : [
        '@tauri-apps/plugin-updater',
        '@tauri-apps/plugin-process',
      ],
      output: {
        // The map's worker is an .mjs file. nginx has no JavaScript type for
        // that ending, and browsers refuse to run a worker without one.
        // (Vite itself calls this without names while it resolves CSS.)
        assetFileNames: (asset) =>
          asset.names?.some((n) => n.endsWith('.mjs')) ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]',
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('@huggingface/transformers') || id.includes('onnxruntime')) return 'ml';
          if (id.includes('three') || id.includes('@react-three')) return 'three';
          if (id.includes('konva')) return 'konva';
          if (id.includes('leaflet')) return 'leaflet';
          // The arrival flight's map: only fetched when a flight starts.
          if (/maplibre|node_modules\/(@mapbox|pbf|earcut|kdbush|potpack|tinyqueue|murmurhash-js|gl-matrix|bidi-js)\//.test(id)) return 'maplibre';
          if (id.includes('@sentry')) return 'sentry';
          if (id.includes('framer-motion')) return 'framer';
          if (id.includes('i18next')) return 'i18n';
          if (id.includes('@tanstack')) return 'query';
          if (id.includes('@dnd-kit') || id.includes('@hello-pangea/dnd')) return 'dnd';
          if (id.includes('react-hook-form') || id.includes('@hookform')) return 'form';
          if (id.includes('react-joyride') || id.includes('react-floater') || id.includes('react-is')) return 'joyride';
          if (id.includes('date-fns')) return 'date-fns';
          if (id.includes('zod')) return 'zod';
          if (id.includes('socket.io')) return 'socket';
          return 'vendor';
        },
      },
    },
    chunkSizeWarningLimit: 1000,
  },
});
