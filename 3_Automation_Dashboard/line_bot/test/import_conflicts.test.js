// Concurrent approvals, conflict retries, idempotent re-imports and "retry imports",
// against an in-memory GitHub that refuses non-fast-forward ref updates like the real one.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildReview } = require('../lib/normalize');
const { applyChecks } = require('../lib/validate');
const { makeApproval } = require('../lib/approval');
const { publishApprovedBatch, publishStock, createProductionDeps } = require('../lib/publish');
const { handleWebhook } = require('../lib/handler');
const { signBody } = require('../lib/signature');
const { MemoryStore } = require('../lib/store');

const BOOKS = ['B1', 'B2', 'B3', 'B4'].map(b => `SomSaiJai_Dashboard_${b}_2026.xlsx`);
const DIR = '3_Automation_Dashboard/';

/** Just enough of the GitHub git data API. PATCH on a ref is refused unless it fast-forwards. */
function fakeGitHub(files = {}) {
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  const patches = [];
  let conflictsLeft = 0;
  const id = () => crypto.randomBytes(20).toString('hex');
  function putBlob(buf) { const sha = id(); blobs.set(sha, Buffer.from(buf)); return sha; }
  const rootTree = id();
  trees.set(rootTree, new Map(Object.entries(files).map(([p, body]) => [p, putBlob(body)])));
  const root = id();
  commits.set(root, { tree: rootTree, parents: [], message: 'root' });
  let head = root;
  function isAncestor(a, b) {
    const seen = [b];
    while (seen.length) {
      const sha = seen.pop();
      if (sha === a) return true;
      seen.push(...((commits.get(sha) || {}).parents || []));
    }
    return false;
  }
  function resolve(ref) { return ref === 'main' ? head : ref; }
  function fail(status, message) { const err = new Error(`GitHub ${status}: ${message}`); err.status = status; throw err; }
  async function request(pathname, options = {}) {
    const method = options.method || 'GET';
    const p = pathname.replace(/^\/repos\/o\/r/, '');
    let m;
    if (method === 'GET' && p === '/git/ref/heads/main') return { object: { sha: head } };
    if (method === 'GET' && (m = /^\/git\/commits\/(\w+)$/.exec(p))) return { tree: { sha: commits.get(m[1]).tree } };
    if (method === 'GET' && (m = /^\/contents\/(.+)\?ref=(.+)$/.exec(p))) {
      const tree = trees.get(commits.get(resolve(decodeURIComponent(m[2]))).tree);
      const sha = tree.get(m[1]);
      if (!sha) fail(404, 'Not Found');
      return { sha, encoding: 'base64', content: blobs.get(sha).toString('base64') };
    }
    if (method === 'POST' && p === '/git/blobs') return { sha: putBlob(Buffer.from(options.body.content, 'base64')) };
    if (method === 'POST' && p === '/git/trees') {
      const next = new Map(trees.get(options.body.base_tree));
      for (const item of options.body.tree) next.set(item.path, item.sha);
      const same = [...trees.entries()].find(([, t]) => t.size === next.size && [...next].every(([k, v]) => blobs.get(t.get(k)) && blobs.get(t.get(k)).equals(blobs.get(v))));
      if (same) return { sha: same[0] };
      const sha = id(); trees.set(sha, next); return { sha };
    }
    if (method === 'POST' && p === '/git/commits') { const sha = id(); commits.set(sha, { ...options.body }); return { sha }; }
    if (method === 'PATCH' && p === '/git/refs/heads/main') {
      patches.push(options.body);
      if (conflictsLeft > 0) { conflictsLeft -= 1; fail(422, 'Update is not a fast forward'); }
      if (!options.body.force && !isAncestor(head, options.body.sha)) fail(422, 'Update is not a fast forward');
      head = options.body.sha;
      return { object: { sha: head } };
    }
    throw new Error(`fake GitHub: no route ${method} ${p}`);
  }
  function read(file, ref = 'main') {
    const sha = trees.get(commits.get(resolve(ref)).tree).get(DIR + file);
    return sha ? blobs.get(sha).toString('utf8') : null;
  }
  function history() { const out = []; for (let c = head; c; c = commits.get(c).parents[0]) out.push(commits.get(c).message); return out; }
  return { request, read, history, patches, get head() { return head; }, refuseNext(n) { conflictsLeft = n; } };
}

// The workbooks are JSON stand-ins here. The importer adds a day or replaces a LINE day,
// the regenerator rebuilds data.json from all four, as the real scripts do.
function fakeImport(dir, list) {
  for (const row of list.rows) {
    const file = path.join(dir, `SomSaiJai_Dashboard_${row.branch}_2026.xlsx`);
    const book = JSON.parse(fs.readFileSync(file, 'utf8'));
    const sheet = book[list.month] = book[list.month] || {};
    const had = sheet[row.date];
    if (!had || (row.replace && /^LINE /.test(had.note))) sheet[row.date] = { rev: row.revenue, cash: row.cash, note: row.note };
    fs.writeFileSync(file, JSON.stringify(book));
  }
}
function fakeRegenerate(dir) {
  const branches = {};
  for (const name of BOOKS) {
    const book = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    const sales = {};
    for (const [month, sheet] of Object.entries(book)) sales[month] = Object.entries(sheet).map(([d, r]) => ({ d, rev: r.rev, cash: r.cash }));
    branches[name.match(/_(B\d)_/)[1]] = { sales };
  }
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ branches }));
}

function emptyRepo(seed = {}) {
  const files = {};
  for (const name of BOOKS) files[DIR + name] = JSON.stringify(seed[name] || {});
  files[DIR + 'stock_ledger.json'] = '{}';
  return fakeGitHub(files);
}

const config = { allowDeploy: true, githubToken: 't', githubRepo: 'o/r', githubBranch: 'main', publicUrl: 'https://x', importRetryDelayMs: 0, closedThrough: '2026-11' };

function depsFor(gh, extra = {}) {
  const dashboardDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssj-empty-'));
  const prod = createProductionDeps({ ...config, dashboardDir }, { githubRequest: gh.request, sleep: async () => {} });
  return {
    ...prod,
    importSales: fakeImport,
    regenerate: fakeRegenerate,
    async deploy() { return { triggered: false }; },
    async readback() { return { ok: true }; },
    ...extra,
  };
}

function money(value) { return { raw: String(value), value, state: 'observed' }; }

function sale({ batchId, branch, date, total, cash }) {
  const sales = { cash_sales: money(cash), scan_sales: money(total - cash), total_sales: money(total) };
  const review = applyChecks(buildReview({
    batchId,
    images: [{
      sourceId: `src-${batchId}`, sha256: crypto.createHash('sha256').update(batchId).digest('hex'), contentType: 'image/jpeg',
      extraction: {
        document_type: 'sales_report',
        header: { date_raw: date, branch_raw: branch, staff_raw: ['staff'] },
        sales,
        menu_rows: [{ item_raw: 'ส้ม', qty_raw: '3', qty_value: 3, qty_state: 'observed', uncertain: false }],
      },
      second: { date_raw: date, branch_raw: branch, sales },
      secondError: null,
    }],
  }));
  const approval = makeApproval({ review, userId: 'U-owner', name: 'Parn', decision: 'approve', at: '2026-12-11T04:29:00.000Z' });
  return { review, approval };
}

function rowsIn(gh, branch, month = 'Dec26', ref = 'main') {
  const data = JSON.parse(gh.read('data.json', ref) || '{"branches":{}}');
  return ((data.branches[branch] || {}).sales || {})[month] || [];
}

/** Hold every caller at the barrier until n have arrived, so they all read the same head. */
function barrier(n) {
  let waiting = 0; let open;
  const gate = new Promise(resolve => { open = resolve; });
  return async () => { waiting += 1; if (waiting >= n) open(); await gate; };
}

test('two approvals at once both land; the later one re-reads the head instead of overwriting', async () => {
  const gh = emptyRepo();
  const wait = barrier(2);
  let first = true;
  const deps = depsFor(gh, {
    async importSales(dir, list) {
      if (first) { first = false; await wait(); } else if (!deps.passed) { deps.passed = true; await wait(); }
      fakeImport(dir, list);
    },
  });
  const a = sale({ batchId: 'set_A', branch: 'B4', date: '02/12/2026', total: 4141, cash: 3019 });
  const b = sale({ batchId: 'set_B', branch: 'B4', date: '08/12/2026', total: 1857, cash: 1218 });
  const [ra, rb] = await Promise.all([
    publishApprovedBatch({ ...a, approverUserIds: ['U-owner'], config, deps }),
    publishApprovedBatch({ ...b, approverUserIds: ['U-owner'], config, deps }),
  ]);
  assert.equal(ra.status, 'published', ra.reason);
  assert.equal(rb.status, 'published', rb.reason);
  assert.deepEqual([ra.attempts, rb.attempts].sort(), [1, 2]);
  assert.deepEqual(rowsIn(gh, 'B4').map(r => [r.d, r.rev]).sort(), [['02/12/2026', 4141], ['08/12/2026', 1857]]);
  assert.equal(gh.patches.every(body => body.force === false), true);
  assert.equal(gh.history().filter(m => /^Import approved LINE batch/.test(m)).length, 2);
});

test('a conflict is retried from a fresh head with backoff, then given up after the limit', async () => {
  const gh = emptyRepo();
  const waits = [];
  const deps = depsFor(gh, { sleep: async ms => { waits.push(ms); } });
  const a = sale({ batchId: 'set_A', branch: 'B1', date: '04/12/2026', total: 7034, cash: 5039 });
  gh.refuseNext(2);
  const ok = await publishApprovedBatch({ ...a, approverUserIds: ['U-owner'], config: { ...config, importRetryDelayMs: 100 }, deps });
  assert.equal(ok.status, 'published');
  assert.equal(ok.attempts, 3);
  assert.equal(waits.length, 2);
  assert.ok(waits[1] >= 200 && waits[0] < 200, String(waits));

  const gh2 = emptyRepo();
  gh2.refuseNext(99);
  const before = gh2.head;
  const gaveUp = await publishApprovedBatch({ ...a, approverUserIds: ['U-owner'], config: { ...config, importAttempts: 3 }, deps: depsFor(gh2) });
  assert.equal(gaveUp.status, 'error');
  assert.equal(gaveUp.step, 'commit');
  assert.match(gaveUp.reason, /not a fast forward.*gave up after 3 attempts/);
  assert.equal(gh2.head, before);
});

test('importing the same approved batch twice adds no row and no commit', async () => {
  const gh = emptyRepo();
  const deps = depsFor(gh);
  const a = sale({ batchId: 'set_A', branch: 'B2', date: '10/12/2026', total: 3874, cash: 3134 });
  const one = await publishApprovedBatch({ ...a, approverUserIds: ['U-owner'], config, deps });
  const head = gh.head;
  const two = await publishApprovedBatch({ ...a, approverUserIds: ['U-owner'], config, deps });
  assert.equal(one.status, 'published');
  assert.equal(two.status, 'published');
  assert.equal(two.commit.unchanged, true);
  assert.equal(gh.head, head);
  assert.equal(rowsIn(gh, 'B2').length, 1);
});

test('a commit that does not contain the approved row is not called booked', async () => {
  const gh = emptyRepo();
  const deps = depsFor(gh, { importSales() {} });
  const a = sale({ batchId: 'set_A', branch: 'B4', date: '05/12/2026', total: 3460, cash: 2140 });
  const result = await publishApprovedBatch({ ...a, approverUserIds: ['U-owner'], config, deps });
  assert.equal(result.status, 'error');
  assert.equal(result.step, 'verify');
});

test('a closed month is never written, whatever the card says', async () => {
  const gh = emptyRepo();
  const deps = depsFor(gh);
  const nov = sale({ batchId: 'set_N', branch: 'B4', date: '29/11/2026', total: 1000, cash: 600 });
  const head = gh.head;
  const result = await publishApprovedBatch({ ...nov, approverUserIds: ['U-owner'], config, deps });
  assert.equal(result.status, 'held');
  assert.match(result.message, /closed through 2026-11/);
  assert.equal(gh.head, head);
});

test('a stock commit that loses the race re-reads the ledger and lands on the next try', async () => {
  const gh = emptyRepo();
  const deps = depsFor(gh);
  gh.refuseNext(1);
  const one = await publishStock({ rows: [{ branch: 'B1', date: '2026-12-14', item: 'orange', left: 3 }], digestId: 'stock-1', config, deps });
  assert.equal(one.status, 'published', one.reason);
  assert.equal(gh.patches.length, 2);
  assert.equal(gh.patches.every(body => body.force === false), true);
});

// "retry imports" through the webhook, as Parn would use it.
async function send(store, deps, event) {
  const replies = [];
  const raw = Buffer.from(JSON.stringify({ events: [{ webhookEventId: `wh-${Math.random()}`, timestamp: 1, replyToken: 'r', source: { type: 'user', userId: 'U-owner' }, ...event }] }));
  const result = await handleWebhook({
    rawBody: raw,
    signature: signBody(raw, 's'),
    ctx: {
      config: { ...config, channelSecret: 's', ownerUserId: 'U-owner' },
      store, deps, now: Date.parse('2026-12-15T08:00:00.000Z'),
      line: { async reply(_t, messages) { replies.push(messages); }, async push(_to, messages) { replies.push(messages); }, async profile() { return { displayName: 'Parn' }; } },
    },
  });
  return { result: result.outcomes[0], replies };
}
const text = t => ({ type: 'message', message: { type: 'text', id: `m${Math.random()}`, text: t } });
const tap = data => ({ type: 'postback', postback: { data } });

async function seed(store, { review, approval }, status, last) {
  const days = review.records.map(r => ({ branch: r.branch.value, date: r.date.value }));
  await store.putJson(`review:${review.batch_id}`, review);
  await store.putJson(`batch:${review.batch_id}`, { batch_id: review.batch_id, status, approval, ...(last ? { last_result: last } : {}) });
  for (const d of days) await store.putJson(`sales:day:${d.branch}:${d.date.replace(/\//g, '-')}`, { batch_id: review.batch_id });
}

test('retry imports lists only approved, newest, open-month days missing from the books, and books them once', async () => {
  const gh = emptyRepo({ 'SomSaiJai_Dashboard_B1_2026.xlsx': { Dec26: { '10/12/2026': { rev: 4556, cash: 3024, note: 'LINE set_OK' } } } });
  const store = new MemoryStore();
  const deps = depsFor(gh);
  // Bootstrap data.json on main from the seeded workbook.
  await publishApprovedBatch({ ...sale({ batchId: 'set_OK', branch: 'B1', date: '10/12/2026', total: 4556, cash: 3024 }), approverUserIds: ['U-owner'], config, deps });
  const failed = sale({ batchId: 'set_FAIL', branch: 'B1', date: '04/12/2026', total: 7034, cash: 5039 });
  const wiped = sale({ batchId: 'set_WIPED', branch: 'B4', date: '02/12/2026', total: 4141, cash: 3019 });
  const booked = sale({ batchId: 'set_OK', branch: 'B1', date: '10/12/2026', total: 4556, cash: 3024 });
  const closed = sale({ batchId: 'set_NOV', branch: 'B2', date: '22/11/2026', total: 3169, cash: 2219 });
  const old = sale({ batchId: 'set_OLD', branch: 'B4', date: '05/12/2026', total: 3000, cash: 2000 });
  const newer = sale({ batchId: 'set_NEW', branch: 'B4', date: '05/12/2026', total: 3460, cash: 2140 });
  const pending = sale({ batchId: 'set_PEND', branch: 'B1', date: '14/12/2026', total: 5450, cash: 2669 });
  await seed(store, failed, 'approved', { status: 'error', step: 'commit', reason: 'GitHub 422 Update is not a fast forward' });
  await seed(store, wiped, 'published');
  await seed(store, booked, 'published');
  await seed(store, closed, 'approved', { status: 'error' });
  await seed(store, old, 'approved', { status: 'error' });
  await seed(store, newer, 'approved', { status: 'error' });
  await seed(store, { ...pending, approval: null }, 'pending_review');

  const preview = await send(store, deps, text('retry imports'));
  assert.equal(preview.result.retry, 'preview');
  const [list, confirm] = preview.replies[0];
  assert.deepEqual(list.text.split('\n').slice(2), [
    'B1 4 Dec ฿7,034 (approved by Parn)',
    'B4 2 Dec ฿4,141 (approved by Parn)',
    'B4 5 Dec ฿3,460 (approved by Parn)',
  ]);
  const data = confirm.template.actions[0].data;
  assert.match(data, /^action=retry_imports&batch=[0-9a-f]{16}$/);

  const done = await send(store, deps, tap(data));
  assert.equal(done.result.retry, 'booked');
  assert.match(done.replies[0][0].text, /^Booked 3 days \(commit [0-9a-f]{7}\)/);
  assert.equal(gh.history()[0].split('\n')[0], 'Re-import approved LINE batches');
  assert.deepEqual(rowsIn(gh, 'B4').map(r => [r.d, r.rev]).sort(), [['02/12/2026', 4141], ['05/12/2026', 3460]]);
  assert.deepEqual(rowsIn(gh, 'B1').map(r => r.d).sort(), ['04/12/2026', '10/12/2026']);
  assert.deepEqual(rowsIn(gh, 'B2', 'Nov26'), []);
  for (const id of ['set_FAIL', 'set_WIPED', 'set_NEW']) {
    const record = await store.getJson(`batch:${id}`);
    assert.equal(record.status, 'published', id);
    assert.equal(record.last_result, undefined, id);
  }
  assert.equal((await store.getJson('batch:set_OLD')).status, 'approved');

  const head = gh.head;
  const again = await send(store, deps, tap(data));
  assert.equal(again.result.retry, 'none');
  assert.equal(gh.head, head);
  const empty = await send(store, deps, text('retry imports'));
  assert.match(empty.replies[0][0].text, /Every approved day is in the books/);
});

test('a tap on an out-of-date retry list books nothing', async () => {
  const gh = emptyRepo();
  const store = new MemoryStore();
  const deps = depsFor(gh);
  await seed(store, sale({ batchId: 'set_A', branch: 'B2', date: '02/12/2026', total: 3929, cash: 2625 }), 'approved', { status: 'error' });
  const preview = await send(store, deps, text('retry imports'));
  const data = preview.replies[0][1].template.actions[0].data;
  await seed(store, sale({ batchId: 'set_B', branch: 'B2', date: '10/12/2026', total: 3874, cash: 3134 }), 'approved', { status: 'error' });
  const head = gh.head;
  const tapped = await send(store, deps, tap(data));
  assert.equal(tapped.result.retry, 'changed');
  assert.equal(gh.head, head);
  const cancel = await send(store, deps, tap(data.replace('retry_imports', 'retry_cancel')));
  assert.equal(cancel.result.retry, 'cancelled');
});

test('only an approver can run retry imports', async () => {
  const store = new MemoryStore();
  const raw = Buffer.from(JSON.stringify({ events: [{ webhookEventId: 'w1', timestamp: 1, replyToken: 'r', type: 'postback', source: { type: 'user', userId: 'U-staff' }, postback: { data: 'action=retry_imports&batch=0123456789abcdef' } }] }));
  const replies = [];
  const result = await handleWebhook({
    rawBody: raw, signature: signBody(raw, 's'),
    ctx: { config: { ...config, channelSecret: 's', ownerUserId: 'U-owner' }, store, deps: {}, now: 1, line: { async reply(_t, m) { replies.push(m); } } },
  });
  assert.equal(result.outcomes[0].denied, true);
});
