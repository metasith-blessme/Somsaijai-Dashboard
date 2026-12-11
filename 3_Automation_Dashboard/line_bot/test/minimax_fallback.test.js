const test = require('node:test');
const assert = require('node:assert/strict');
const { extractImage } = require('../lib/extractor');
const { minimaxRead, MINIMAX_CHAT_URL, DEFAULT_OCR_MODEL } = require('../lib/minimax_ocr');
const { buildReview } = require('../lib/normalize');
const { loadConfig } = require('../lib/config');

const money = value => ({ raw: String(value), value, state: 'observed' });
function clear() {
  return {
    document_type: 'sales_report',
    form_template: 'daily_sales_record',
    image_quality: 'ok',
    header: { date_raw: '17/10/2026', branch_raw: 'B1', shift_raw: null },
    sales: { cash_sales: money(100), scan_sales: money(20), total_sales: money(120) },
    menu_rows: [{ item_raw: 'Orange', amount_raw: '120', amount_value: 120, qty_state: 'missing', uncertain: false }],
    uncertainties: [],
  };
}
// Cash + QR does not add up, so the extractor asks for a second reading.
function unbalanced() {
  return { ...clear(), sales: { cash_sales: money(100), scan_sales: money(20), total_sales: money(150) }, menu_rows: [] };
}
const quota = () => Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 });
const noSleep = async () => {};
const base = { buf: Buffer.from('img'), model: 'gemini-3.5-flash', fallbackModel: 'gemini-3.8-flash', sleep: noSleep, random: () => 0 };

test('without a MiniMax key a spent Gemini quota behaves as before: retries, then fails', async () => {
  let calls = 0;
  await assert.rejects(() => extractImage({ ...base, generate: async () => { calls += 1; throw quota(); } }), /RESOURCE_EXHAUSTED/);
  assert.equal(calls, 4);
});

test('a 429 from Gemini goes to MiniMax at once with the same prompt, and the reading says who read it', async () => {
  const geminiPrompts = [];
  const mmCalls = [];
  const reading = await extractImage({
    ...base,
    minimaxKey: 'k',
    minimaxModel: 'MiniMax-M3.1-Flash',
    generate: async ({ prompt }) => { geminiPrompts.push(prompt); throw quota(); },
    minimaxGenerate: async (args) => { mmCalls.push(args); return { text: '<think>hm</think>```json\n' + JSON.stringify(clear()) + '\n```' }; },
  });
  assert.equal(geminiPrompts.length, 1, 'no backoff retries once MiniMax can take over');
  assert.equal(mmCalls.length, 1);
  assert.equal(mmCalls[0].prompt, geminiPrompts[0]);
  assert.equal(mmCalls[0].model, 'MiniMax-M3.1-Flash');
  assert.equal(reading.provider, 'minimax:MiniMax-M3.1-Flash');
  assert.equal(reading.extraction.sales.total_sales.value, 120);
  assert.equal(reading.secondSkipped, true);
});

test('a Gemini timeout also goes to MiniMax', async () => {
  const reading = await extractImage({
    ...base,
    minimaxKey: 'k',
    generate: async () => { throw Object.assign(new Error('Gemini call timed out after 90 s'), { timeout: true }); },
    minimaxGenerate: async () => JSON.stringify(clear()),
  });
  assert.equal(reading.provider, `minimax:${DEFAULT_OCR_MODEL}`);
});

test('an error that is not a quota, timeout or outage is not sent to MiniMax', async () => {
  let mm = 0;
  await assert.rejects(() => extractImage({
    ...base,
    minimaxKey: 'k',
    generate: async () => { throw Object.assign(new Error('invalid'), { status: 400 }); },
    minimaxGenerate: async () => { mm += 1; return JSON.stringify(clear()); },
  }), /invalid/);
  assert.equal(mm, 0);
});

test('a Gemini that keeps answering 503 is handed to MiniMax after its retries', async () => {
  let gemini = 0;
  const reading = await extractImage({
    ...base,
    minimaxKey: 'k',
    generate: async () => { gemini += 1; throw Object.assign(new Error('UNAVAILABLE'), { status: 503 }); },
    minimaxGenerate: async () => JSON.stringify(clear()),
  });
  assert.equal(gemini, 4);
  assert.match(reading.provider, /^minimax:/);
});

test('when both fail, the error names both', async () => {
  await assert.rejects(() => extractImage({
    ...base,
    minimaxKey: 'k',
    generate: async () => { throw quota(); },
    minimaxGenerate: async () => { throw new Error('MiniMax HTTP 500'); },
  }), /RESOURCE_EXHAUSTED.*MiniMax also failed: MiniMax HTTP 500/);
});

test('MiniMax text that is not JSON counts as a failed read', async () => {
  await assert.rejects(() => extractImage({
    ...base,
    minimaxKey: 'k',
    generate: async () => { throw quota(); },
    minimaxGenerate: async () => 'sorry, I cannot read this',
  }), /MiniMax also failed: model did not return JSON/);
});

test('after MiniMax read the first pass, the second pass skips the spent Gemini', async () => {
  let gemini = 0;
  const prompts = [];
  const reading = await extractImage({
    ...base,
    minimaxKey: 'k',
    generate: async () => { gemini += 1; throw quota(); },
    minimaxGenerate: async ({ prompt }) => {
      prompts.push(prompt.includes('independent second reading') ? 'second' : 'first');
      return JSON.stringify(prompts.length === 1 ? unbalanced() : { date_raw: '17/10/2026', branch_raw: 'B1' });
    },
  });
  assert.equal(gemini, 1);
  assert.deepEqual(prompts, ['first', 'second']);
  assert.equal(reading.provider, `minimax:${DEFAULT_OCR_MODEL}`);
  assert.equal(reading.second_provider, `minimax:${DEFAULT_OCR_MODEL}`);
  assert.equal(reading.secondSkipped, false);
});

test('Gemini that works is the only reader; MiniMax is never called', async () => {
  let mm = 0;
  const reading = await extractImage({
    ...base,
    minimaxKey: 'k',
    generate: async () => clear(),
    minimaxGenerate: async () => { mm += 1; return JSON.stringify(clear()); },
  });
  assert.equal(mm, 0);
  assert.equal(reading.provider, 'gemini');
});

test('the provider is kept on the stored record', () => {
  const review = buildReview({
    batchId: 'b',
    images: [{ sourceId: 's', sha256: 'h', extraction: clear(), second: null, secondSkipped: true, provider: 'minimax:MiniMax-M3.1-Flash', second_provider: null }],
    now: new Date('2026-10-18T05:00:00Z'),
  });
  assert.equal(review.records[0].ocr_provider, 'minimax:MiniMax-M3.1-Flash');
  assert.equal(review.records[0].ocr_second_provider, null);
});

test('the MiniMax call sends the image as a data URL to the chat endpoint and returns the text', async () => {
  let seen;
  const out = await minimaxRead({
    buf: Buffer.from('abc'), mimeType: 'image/jpeg', prompt: 'P', apiKey: 'secret-key', model: 'MiniMax-M4', effort: 'low',
    fetchImpl: async (url, init) => {
      seen = { url, init, body: JSON.parse(init.body) };
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"a":1}', reasoning_content: 'x' } }], usage: { total_tokens: 9 }, base_resp: { status_code: 0 } }) };
    },
  });
  assert.equal(seen.url, MINIMAX_CHAT_URL);
  assert.equal(seen.init.headers.Authorization, 'Bearer secret-key');
  assert.equal(seen.body.model, 'MiniMax-M4');
  assert.equal(seen.body.reasoning_effort, 'low');
  const [text, image] = seen.body.messages[0].content;
  assert.deepEqual(text, { type: 'text', text: 'P' });
  assert.equal(image.image_url.url, `data:image/jpeg;base64,${Buffer.from('abc').toString('base64')}`);
  assert.equal(out.text, '{"a":1}');
});

test('MiniMax failures carry a status the retry rules understand', async () => {
  const http = status => async () => ({ ok: false, status, json: async () => ({}) });
  await assert.rejects(() => minimaxRead({ buf: Buffer.from('a'), prompt: 'P', apiKey: 'k', fetchImpl: http(429) }), err => err.status === 429);
  const soft = async () => ({ ok: true, status: 200, json: async () => ({ base_resp: { status_code: 1004, status_msg: 'auth failed' } }) });
  await assert.rejects(() => minimaxRead({ buf: Buffer.from('a'), prompt: 'P', apiKey: 'k', fetchImpl: soft }), /MiniMax status 1004 auth failed/);
  const hang = () => new Promise(() => {});
  await assert.rejects(() => minimaxRead({ buf: Buffer.from('a'), prompt: 'P', apiKey: 'k', fetchImpl: hang, timeoutMs: 20 }), err => err.timeout === true);
  await assert.rejects(() => minimaxRead({ buf: Buffer.from('a'), prompt: 'P', apiKey: '' }), /MINIMAX_API_KEY is not set/);
});

test('the photo model has its own setting, apart from the Q&A model', () => {
  const config = loadConfig({ MINIMAX_API_KEY: 'k', MINIMAX_MODEL: 'MiniMax-M2' });
  assert.equal(config.minimaxOcrModel, '');
  assert.equal(loadConfig({ MINIMAX_OCR_MODEL: 'MiniMax-M4' }).minimaxOcrModel, 'MiniMax-M4');
});
