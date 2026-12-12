import { defineConfig } from 'vite';

// Mock-urile contractului sunt în afara folderului frontend/ → dev server-ul trebuie să le poată servi.
export default defineConfig({
  server: { fs: { allow: ['..'] } },
});
