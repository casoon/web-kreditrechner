import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'static',
  server: { host: true, port: 5176 },
  integrations: [svelte()],
  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: {
      exclude: ['@casoon/chartlet', '@casoon/opengrid', '@casoon/lightweight-pdf'],
    },
  },
});
