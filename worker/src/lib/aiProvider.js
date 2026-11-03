/**
 * LEADFLOW AI abstraction. Every provider implements the same shape:
 * generateText(env, { systemPrompt, userPrompt }) -> Promise<string>
 *
 * OpenAI and Gemini are both wired. Gemini is the default (AI_PROVIDER in
 * wrangler.toml) since its free tier is far more generous for this stage —
 * OpenAI stays implemented and available by just switching that one value.
 * Anthropic/DeepSeek are stubbed deliberately — building all four before the
 * feature itself works end to end would be solving the wrong problem first.
 * Swapping or A/B testing providers later is cheap specifically because this
 * abstraction exists; nothing calling generateAIText() needs to change.
 */

async function generateWithOpenAI(env, { systemPrompt, userPrompt }) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.7
    })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenAI request failed: ${res.status} ${text}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

async function generateWithGemini(env, { systemPrompt, userPrompt }) {
  // Configurable via GEMINI_MODEL in wrangler.toml in case Google's current
  // free-tier model name changes — check ai.google.dev for the latest if
  // this ever starts returning 404.
  const model = env.GEMINI_MODEL || 'gemini-2.0-flash';

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.7 }
      })
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gemini request failed: ${res.status} ${text}`);
  }

  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

async function generateWithAnthropic() {
  throw new Error('Anthropic provider not yet implemented — set AI_PROVIDER=gemini or openai for now.');
}

async function generateWithDeepSeek() {
  throw new Error('DeepSeek provider not yet implemented — set AI_PROVIDER=gemini or openai for now.');
}

const PROVIDERS = {
  openai: generateWithOpenAI,
  gemini: generateWithGemini,
  anthropic: generateWithAnthropic,
  deepseek: generateWithDeepSeek
};

export async function generateAIText(env, { systemPrompt, userPrompt }) {
  const provider = env.AI_PROVIDER || 'gemini';
  const generator = PROVIDERS[provider];
  if (!generator) {
    throw new Error(`Unknown AI_PROVIDER "${provider}" — expected one of: ${Object.keys(PROVIDERS).join(', ')}`);
  }
  return generator(env, { systemPrompt, userPrompt });
}
