import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
  version: string;
};
const BUILD_ID = new Date().toISOString();

export default defineConfig({
  base: '/agendaMiaro/',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [
    react(),
    {
      name: 'emit-version-json',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ version: pkg.version, buildId: BUILD_ID }, null, 2),
        });
      },
    },
  ],
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1600,
  },
});
