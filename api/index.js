import app from '../server/index.js';

// Vercel's regular Functions use file routes rather than Express catch-all
// routes. vercel.json sends every /api/* request here and keeps the original
// Express route in __path, including any query string from the browser.
export default function apiHandler(req, res) {
  const requestUrl = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
  const routePath = requestUrl.searchParams.get('__path');

  if (routePath) {
    requestUrl.searchParams.delete('__path');
    const query = requestUrl.searchParams.toString();
    const normalizedPath = routePath.startsWith('/') ? routePath : `/${routePath}`;
    req.url = `/api${normalizedPath}${query ? `?${query}` : ''}`;
  }

  return app(req, res);
}
