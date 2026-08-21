import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    emptyOutDir: false,
    modulePreload: false,
    rollupOptions: {
      input: 'src/background.ts',
      output: {
        entryFileNames: 'background.js',
        inlineDynamicImports: true,
      },
    },
  },
});
