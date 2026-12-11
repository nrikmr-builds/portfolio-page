// Vercel serverless function: returns the running visit counts for the pr-firm traffic dashboard.
// GET with "Authorization: Bearer <STATS_TOKEN>". Counts only: date, US state, source, visits.

const { STATS_KEY, redis } = require('./_lib');

module.exports = async (req, res) => {
  const token = process.env.STATS_TOKEN;
  if (!token || req.headers.authorization !== `Bearer ${token}`) return res.status(401).end();
  if (req.method !== 'GET') return res.status(405).end();

  try {
    const [flat] = await redis([['HGETALL', STATS_KEY]]);
    const rows = [];
    for (let i = 0; i + 1 < (flat || []).length; i += 2) {
      const [date, state, source] = String(flat[i]).split('|');
      rows.push({ date, state, source, visits: Number(flat[i + 1]) });
    }
    rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.visits - a.visits));
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ generatedAt: new Date().toISOString(), rows });
  } catch (err) {
    console.error('stats: read failed', err);
    return res.status(500).json({ error: 'read failed' });
  }
};
