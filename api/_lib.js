// Shared helpers for the visit log and the daily digest. Files starting with "_" are not routes.

const PENDING_KEY = 'visits:pending';
const MAX_PENDING = 2000; // safety cap on stored visits between digests

// Running counts for the pr-firm traffic dashboard. One hash; each field is
// "<YYYY-MM-DD Pacific>|<US state code, or 'non-US'>|<source>" and its value is a visit count.
// No individual visit (IP, city, device) is ever written here.
const STATS_KEY = 'stats:v1';
const TZ = 'America/Los_Angeles';
const laDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// Known referrer hosts, checked by suffix in order (email before google, so Gmail isn't search). Anything else is reported by hostname.
const REFERRERS = [
  ['email', ['mail.google.com', 'outlook.live.com', 'outlook.office.com', 'mail.yahoo.com', 'com.google.android.gm']],
  ['linkedin', ['linkedin.com', 'lnkd.in', 'linkedin.android']],
  ['google', ['google.com', 'google.co', 'googleusercontent.com']],
  ['bing', ['bing.com']],
  ['duckduckgo', ['duckduckgo.com']],
  ['chatgpt', ['chatgpt.com', 'openai.com']],
  ['perplexity', ['perplexity.ai']],
  ['claude', ['claude.ai']],
  ['github', ['github.com', 'github.io']],
  ['x', ['t.co', 'x.com', 'twitter.com']],
  ['handshake', ['joinhandshake.com']],
  ['ucla', ['ucla.edu']],
];

// A tag from ?src= (or utm_source/utm_campaign) wins over the referrer. Tags are
// lowercased and limited to letters, digits and dashes, e.g. "li-ai-pm-teardown".
function classifySource(referrer, tag) {
  const t = String(tag || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  if (t) return `tag:${t}`;
  if (!referrer) return 'ref:direct';
  let host;
  try { host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'ref:other'; }
  if (/(^|\.)nripeshthebuilder\.com$/.test(host) || host.endsWith('.vercel.app')) return 'ref:direct';
  for (const [name, hosts] of REFERRERS) {
    if (hosts.some((h) => host === h || host.endsWith(`.${h}`) || host.startsWith(`${h}.`))) return `ref:${name}`;
  }
  return `ref:${host.replace(/[|]/g, '').slice(0, 60)}`;
}

function redisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Redis is not configured (KV_REST_API_URL / KV_REST_API_TOKEN missing)');
  return { url, token };
}

// Run several Redis commands in one request via the Upstash REST pipeline.
async function redis(commands) {
  const { url, token } = redisConfig();
  const r = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!r.ok) throw new Error(`Redis error ${r.status}: ${await r.text()}`);
  const results = await r.json();
  for (const res of results) if (res.error) throw new Error(`Redis error: ${res.error}`);
  return results.map((res) => res.result);
}

// True when the browser's time zone and the IP's time zone have different UTC offsets
// today, which suggests a VPN, proxy or traveler. Unknown or invalid zones are not flagged.
function locationUncertain(browserZone, ipZone, at = new Date()) {
  if (!browserZone || !ipZone) return false;
  const offset = (timeZone) => new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(at).find((p) => p.type === 'timeZoneName').value;
  try { return offset(browserZone) !== offset(ipZone); } catch { return false; }
}

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function sendEmail({ subject, html }) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.VISIT_EMAIL_TO;
  if (!apiKey || !to) throw new Error('RESEND_API_KEY or VISIT_EMAIL_TO is not set');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.VISIT_EMAIL_FROM || 'Portfolio Visits <onboarding@resend.dev>',
      to: [to],
      subject,
      html,
    }),
  });
  if (!r.ok) throw new Error(`Resend error ${r.status}: ${await r.text()}`);
}

module.exports = { PENDING_KEY, MAX_PENDING, STATS_KEY, TZ, laDay, classifySource, locationUncertain, redis, esc, sendEmail };
