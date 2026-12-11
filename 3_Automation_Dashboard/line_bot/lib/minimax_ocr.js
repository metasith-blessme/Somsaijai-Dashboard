/**
 * MiniMax photo reader. Used only when Gemini is out of quota or too slow.
 * OpenAI-compatible chat endpoint, image sent as a data URL. Returns the model's raw text;
 * the extractor parses it with the same code as Gemini's answer, so the JSON shape and the
 * checks are the same. Off when MINIMAX_API_KEY is not set.
 */
const MINIMAX_CHAT_URL = 'https://api.minimax.io/v1/chat/completions';
// M3.1-Flash and M4 always think; this keeps the thinking short so a photo reads in seconds.
const DEFAULT_OCR_MODEL = 'MiniMax-M3.1-Flash';
const DEFAULT_EFFORT = 'low';
const MAX_OUTPUT_TOKENS = 16000;

async function minimaxRead({ buf, mimeType, prompt, apiKey, model, effort, timeoutMs, fetchImpl }) {
  if (!apiKey) throw new Error('MINIMAX_API_KEY is not set');
  const fetchFn = fetchImpl || fetch;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const ms = timeoutMs || 90000;
  let timer;
  const pending = fetchFn(MINIMAX_CHAT_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: model || DEFAULT_OCR_MODEL,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${mimeType || 'image/jpeg'};base64,${Buffer.from(buf).toString('base64')}` } },
        ],
      }],
      reasoning_effort: effort || DEFAULT_EFFORT,
      reasoning_split: true,
      max_completion_tokens: MAX_OUTPUT_TOKENS,
    }),
    signal: controller ? controller.signal : undefined,
  });
  pending.catch(() => {});
  const res = await Promise.race([
    pending,
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (controller) { try { controller.abort(); } catch (e) { /* ignore */ } }
        const err = new Error(`MiniMax call timed out after ${Math.round(ms / 1000)} s`);
        err.timeout = true;
        reject(err);
      }, ms);
    }),
  ]).finally(() => clearTimeout(timer));
  if (!res.ok) {
    const err = new Error(`MiniMax HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const body = await res.json();
  // MiniMax can answer HTTP 200 with the failure in base_resp (rate limit, bad key).
  const base = body && body.base_resp;
  if (base && Number(base.status_code) !== 0) {
    const err = new Error(`MiniMax status ${base.status_code} ${base.status_msg || ''}`.trim());
    err.code = base.status_code;
    throw err;
  }
  const text = body && body.choices && body.choices[0] && body.choices[0].message && body.choices[0].message.content;
  if (!text) throw new Error('MiniMax returned no text');
  return { text, usage: body.usage || null };
}

module.exports = { minimaxRead, MINIMAX_CHAT_URL, DEFAULT_OCR_MODEL, DEFAULT_EFFORT };
