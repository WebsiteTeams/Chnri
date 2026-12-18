// An optional wording pass by the AI assistant. It only ever sees the facts
// sheet and the scenes' own lines, and what it returns is checked against the
// listing again: any conflicting or unsupported claim and the plain draft is
// used instead. No key, no network use.
const { checkFacts, draftFrom } = require('./script');

const MODEL = process.env.VIDEO_STUDIO_AI_MODEL || 'claude-sonnet-5-5';
const hasKey = () => !!process.env.ANTHROPIC_API_KEY;

async function aiDraft(scenes, facts, language, { client } = {}) {
  const plain = draftFrom(scenes);
  if (!plain) return { text: '', source: 'plain' };
  if (!client && !hasKey()) return { text: plain, source: 'plain' };
  try {
    const c = client || new (require('@anthropic-ai/sdk'))();
    const langName = { en: 'English', ta: 'Tamil', 'ta-en': 'Tamil, then the same line in English' }[language];
    const msg = await c.messages.create({
      model: MODEL, max_tokens: 1200,
      system: 'You write short voice-over lines for a property video. Use only the facts given. Never add a number, name, amenity, date, price or promise that is not in the lines. Keep names, bank names and notice numbers exactly as written. Return the same number of paragraphs as you are given, separated by blank lines, and nothing else.',
      messages: [{ role: 'user', content: `Language: ${langName}\n\nLines, one paragraph per scene:\n\n${plain}` }],
    });
    const out = (msg.content || []).map((b) => b.text || '').join('').trim();
    if (!out) return { text: plain, source: 'plain' };
    const bad = checkFacts(out, facts);
    if (bad.length) return { text: plain, source: 'plain', note: 'The AI wording was rejected because it did not match the listing.' };
    return { text: out, source: 'ai' };
  } catch (e) {
    return { text: plain, source: 'plain', note: 'The AI assistant could not be reached.' };
  }
}

module.exports = { aiDraft, hasKey };
