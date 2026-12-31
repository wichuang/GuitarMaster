import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const FAVORITES_FILE = path.resolve(process.cwd(), 'data', 'favorites.json');

function readFavoritesFile(): { favorites: unknown[]; updatedAt: number } {
  try {
    if (!fs.existsSync(FAVORITES_FILE)) {
      return { favorites: [], updatedAt: 0 };
    }
    const raw = fs.readFileSync(FAVORITES_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return { favorites: parsed, updatedAt: Date.now() };
    }
    return {
      favorites: Array.isArray(parsed?.favorites) ? parsed.favorites : [],
      updatedAt: typeof parsed?.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return { favorites: [], updatedAt: 0 };
  }
}

function writeFavoritesFile(favorites: unknown[]): { favorites: unknown[]; updatedAt: number } {
  const dir = path.dirname(FAVORITES_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const payload = { favorites, updatedAt: Date.now() };
  fs.writeFileSync(FAVORITES_FILE, JSON.stringify(payload, null, 2), 'utf-8');
  return payload;
}

function attachFavoritesMiddleware(middlewares: {
  use: (path: string, handler: (req: IncomingMessage, res: ServerResponse) => void) => void;
}) {
  middlewares.use('/api/favorites', (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'GET') {
      const data = readFavoritesFile();
      res.statusCode = 200;
      res.end(JSON.stringify(data));
      return;
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const list = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.favorites)
            ? parsed.favorites
            : null;
          if (!list) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Invalid favorites payload' }));
            return;
          }
          const saved = writeFavoritesFile(list);
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, ...saved }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
        }
      });
      return;
    }

    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
  });
}

function favoritesSyncPlugin(): Plugin {
  return {
    name: 'guitar-master-favorites-sync',
    configureServer(server) {
      attachFavoritesMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachFavoritesMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), favoritesSyncPlugin()],
  optimizeDeps: {
    exclude: ['@coderline/alphatab'],
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/backend/**', '**/data/**'],
    },
    proxy: {
      '/api/ai': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/ai/, '/api'),
      },
      '/media': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});
