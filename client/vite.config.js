import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientModulesDir = path.resolve(__dirname, 'node_modules');
const rootModulesDir = path.resolve(__dirname, '../node_modules');
const resolvePkg = (pkg) => {
  const localPath = path.join(clientModulesDir, pkg);
  return fs.existsSync(localPath) ? localPath : path.join(rootModulesDir, pkg);
};

export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom', 'react-router-dom'],
    alias: {
      react: resolvePkg('react'),
      'react-dom': resolvePkg('react-dom'),
      'react-router-dom': resolvePkg('react-router-dom'),
    },
  },
  server: {
    port: 5173,
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-router-dom', 'axios', 'recharts'],
    exclude: ['lucide-react'],
  },
});
