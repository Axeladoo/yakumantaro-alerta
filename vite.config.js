import { defineConfig } from 'vite';
import {
  evaluateEcaWater,
  anonymizeCitizenReport,
  buildSiniaExport,
} from './shared/domain.js';

function localApiPlugin() {
  return {
    name: 'yakumantaro-local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/')) return next();
        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method Not Allowed' }));
          return;
        }
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const raw = Buffer.concat(chunks).toString('utf8') || '{}';
          const body = JSON.parse(raw);

          if (req.url.startsWith('/api/evaluate-eca')) {
            const result = evaluateEcaWater(body, 'vercel-serverless-dev');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(result));
            return;
          }
          if (req.url.startsWith('/api/anonymize-report')) {
            const result = anonymizeCitizenReport(body, 'vercel-serverless-dev');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(result));
            return;
          }
          if (req.url.startsWith('/api/export-sinia')) {
            const result = buildSiniaExport(body, 'vercel-serverless-dev');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(result));
            return;
          }
          return next();
        } catch (err) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err.message || 'Invalid JSON payload' }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [localApiPlugin()],
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/leaflet')) return 'vendor-leaflet';
          if (id.includes('node_modules/qrcode-generator')) return 'vendor-qr';
        },
      },
    },
  },
});
