const express = require('express');
const crypto = require('crypto');
const app = express();

// ── Config ──────────────────────────────────────────────
const SLACK_BOT_TOKEN      = process.env.SLACK_BOT_TOKEN;
const SLACK_SIGNING_SECRET = process.env.SLACK_SIGNING_SECRET;

// Word replacements: "word to flag" → "suggested replacement"
const REPLACEMENTS = {
  'retreat':  'convening',
  'retreats': 'convenings',
  'stipend':  'honorarium',
  'stipends': 'honoraria',
  'i think':  'I wonder',
  'I think':  'I wonder',
};
// ────────────────────────────────────────────────────────

app.use(express.json({
  verify: (req, res, buf) => { req.rawBody = buf; }
}));

// Verify request is genuinely from Slack
function verifySlackRequest(req) {
  const timestamp = req.headers['x-slack-request-timestamp'];
  const sig       = req.headers['x-slack-signature'];
  if (Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
  const base = `v0:${timestamp}:${req.rawBody}`;
  const expected = 'v0=' + crypto.createHmac('sha256', SLACK_SIGNING_SECRET)
                                  .update(base).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

app.post('/slack/events', async (req, res) => {
  if (!verifySlackRequest(req)) return res.status(401).send('Unauthorized');

  const { type, event, challenge } = req.body;

  // Respond to Slack's URL verification
  if (type === 'url_verification') return res.json({ challenge });

  // Handle incoming messages
  if (type === 'event_callback' && event.type === 'message') {
    // Ignore bot messages and edits to prevent loops
    if (event.bot_id || event.subtype) return res.sendStatus(200);

    const text  = (event.text || '').toLowerCase();
    const found = [];

    for (const [word, replacement] of Object.entries(REPLACEMENTS)) {
      const regex = new RegExp(`\\b${word}\\b`, 'i');
      if (regex.test(text)) {
        found.push({ word, replacement });
      }
    }

    if (found.length > 0) {
      const suggestions = found.map(
        ({ word, replacement }) =>
          `• *"${word}"* → consider using *"${replacement}"* instead`
      ).join('\n');

      await fetch('https://slack.com/api/chat.postMessage', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${SLACK_BOT_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          channel: event.channel,
          thread_ts: event.ts,
          text: `📝 *Word choice suggestion:*\n${suggestions}`,
        }),
      });
    }
  }

  res.sendStatus(200);
});

app.listen(3000, () => console.log('Bot running on port 3000'));
