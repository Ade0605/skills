import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    // Built into the Python package, so `qr serve` and the container serve it at /.
    outDir: '../qready/web/app',
    emptyOutDir: true,
    rollupOptions: {
      output: { manualChunks: { 'react-vendor': ['react', 'react-dom'], charts: ['recharts'] } },
    },
  },
  server: { port: 3000 },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
})
