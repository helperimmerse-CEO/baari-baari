import app, { ensureConnected } from '../server/index.js';

export default async function handler(req, res) {
  try {
    await ensureConnected();
    return app(req, res);
  } catch (err) {
    return res.status(500).json({ error: `Serverless DB error: ${err.message}` });
  }
}
