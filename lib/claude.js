'use strict';

const Anthropic = require('@anthropic-ai/sdk').default;
const { betaZodOutputFormat } = require('@anthropic-ai/sdk/helpers/beta/zod');

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

class ClaudeError extends Error {}

/**
 * Claude-kutsu, joka palauttaa skeeman mukaisen JSONin. Jos malli kieltäytyy, API ajaa
 * pyynnön automaattisesti varamallilla (server-side fallback).
 */
function createClaude({ apiKey = process.env.ANTHROPIC_API_KEY, model = MODEL } = {}) {
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey, timeout: 10 * 60 * 1000, maxRetries: 2 });

  async function generate({ system, prompt, schema, effort = 'medium', maxTokens = 16000 }) {
    let res;
    try {
      res = await client.beta.messages.parse({
        model,
        max_tokens: maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort, format: betaZodOutputFormat(schema) },
        system,
        messages: [{ role: 'user', content: prompt }],
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) throw new ClaudeError('Claude API -avain ei kelpaa. Tarkista ANTHROPIC_API_KEY.');
      if (err instanceof Anthropic.RateLimitError) throw new ClaudeError('Claude API:n käyttöraja tuli vastaan. Yritä hetken päästä uudelleen.');
      if (err instanceof Anthropic.APIError) throw new ClaudeError(`Claude API vastasi virheellä ${err.status}: ${err.message}`);
      throw err;
    }
    if (res.stop_reason === 'refusal') throw new ClaudeError('Claude kieltäytyi tekemästä tätä sisältöä.');
    if (res.stop_reason === 'max_tokens') throw new ClaudeError('Clauden vastaus katkesi pituusrajaan.');
    if (!res.parsed_output) throw new ClaudeError('Clauden vastaus ei ollut odotetussa muodossa.');
    return res.parsed_output;
  }

  return { generate, model };
}

module.exports = { createClaude, ClaudeError, MODEL };
