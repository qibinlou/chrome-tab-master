import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    modulePreload: false,
    rollupOptions: {
      input: {
        index: 'index.html',
      },
      output: {
        entryFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
