/** Liveness check. No login required. */
export function registerHealthRoutes(app) {
  // Health check (no auth) - use GET /api/health to confirm the API is reachable on Vercel
  app.get('/api/health', (req, res) => {
    res.status(200).json({ ok: true, message: 'API is reachable' });
  });
}
