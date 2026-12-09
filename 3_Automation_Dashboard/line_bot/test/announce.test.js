const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { handleWebhook } = require('../lib/handler');
const { signBody } = require('../lib/signature');
const { MemoryStore } = require('../lib/store');
const { parseAnnounce, staffRoster, EXPIRES_MS } = require('../lib/announce');

const NAMES = { 'U-parn': 'Parn', 'U-ming': 'Ming', 'U-a': 'Aom', 'U-b': 'Bee' };
const T0 = Date.parse('2026-12-10T09:00:00Z');

function harness({ quota = { type: 'limited', limit: 300, used: 20 }, failFor = [] } = {}) {
  const c = {
    replies: [], pushes: [],
    config: {
      channelSecret: 's', ownerUserId: 'U-parn', approverUserIds: ['U-ming'], groupId: 'C-b2:B2',
      publicUrl: 'https://x.test', suppliersPath: path.join(__dirname, '..', 'orders', 'suppliers.json'),
    },
    store: new MemoryStore(),
    now: T0,
    line: {
      async reply(token, messages) { c.replies.push({ token, messages }); },
      async push(to, messages) {
        if (failFor.includes(to)) throw new Error(`LINE 400: blocked ${to}`);
        c.pushes.push({ to, messages });
      },
      async profile(id) { return { displayName: NAMES[id] || 'Staff' }; },
      async quota() { if (!quota) throw new Error('LINE quota 500'); return quota; },
    },
  };
  return c;
}

let seq = 0;
async function post(c, event) {
  seq += 1;
  const raw = Buffer.from(JSON.stringify({ events: [{ webhookEventId: `e${seq}`, timestamp: seq, replyToken: `r${seq}`, ...event }] }));
  return (await handleWebhook({ rawBody: raw, signature: signBody(raw, 's'), ctx: c })).outcomes[0];
}
const user = id => ({ type: 'user', userId: id });
const say = (id, body) => ({ type: 'message', source: user(id), message: { type: 'text', id: `m${seq + 1}`, text: body } });
const tap = (id, data) => ({ type: 'postback', source: user(id), postback: { data } });
/** Staff become known by messaging the bot once. */
async function meet(c, ...ids) { for (const id of ids) await post(c, say(id, 'hello')); }
const lastReply = c => c.replies.at(-1).messages;
const buttons = msgs => msgs.find(m => m.type === 'template').template.actions.map(a => a.data);

test('parseAnnounce takes both prefixes and colons, and nothing else', () => {
  assert.equal(parseAnnounce('announce: hi all'), 'hi all');
  assert.equal(parseAnnounce('ประกาศ: สวัสดีครับ\nบรรทัดสอง'), 'สวัสดีครับ\nบรรทัดสอง');
  assert.equal(parseAnnounce('Announce：hi'), 'hi');
  assert.equal(parseAnnounce('announce'), null);
  assert.equal(parseAnnounce('ประกาศ'), null);
  assert.equal(parseAnnounce('please announce: hi'), null);
});

test('a non-approver typing announce gets no preview and nothing is pushed', async () => {
  const c = harness();
  await meet(c, 'U-a', 'U-b');
  const out = await post(c, say('U-a', 'announce: free coffee for all'));
  assert.equal(out.announce, undefined);
  assert.equal(c.pushes.length, 0);
  assert.ok(!c.replies.some(r => JSON.stringify(r.messages).includes('Announcement preview')));
  assert.equal((await c.store.list('announce:')).length, 0);
});

test('an approver gets an exact-text preview with the recipient count, and nothing is pushed', async () => {
  const c = harness();
  await meet(c, 'U-a', 'U-b');
  const out = await post(c, say('U-parn', 'announce: Closed on 25 Dec.\nThanks!'));
  assert.equal(out.announce, 'preview');
  assert.equal(out.recipients, 2);
  assert.equal(c.pushes.length, 0);
  const msgs = lastReply(c);
  assert.match(msgs[0].text, /Not sent yet/);
  assert.match(msgs[0].text, /To 2 staff: Aom, Bee/);
  assert.match(msgs[0].text, /280 of 300 messages left/);
  assert.equal(msgs[1].text, 'Closed on 25 Dec.\nThanks!');
  const [send, cancel] = msgs[2].template.actions;
  assert.equal(send.label, 'Send to 2 staff');
  assert.match(send.data, /^action=announce_send&batch=/);
  assert.match(cancel.data, /^action=announce_cancel&batch=/);
});

test('the Thai prefix works for Ming too', async () => {
  const c = harness();
  await meet(c, 'U-a');
  const out = await post(c, say('U-ming', 'ประกาศ: พรุ่งนี้ปิดร้านเร็ว'));
  assert.equal(out.announce, 'preview');
  assert.equal(lastReply(c)[1].text, 'พรุ่งนี้ปิดร้านเร็ว');
});

test('the recipient set is staff only: approvers, the owner and groups are left out', async () => {
  const c = harness();
  await meet(c, 'U-a', 'U-b');
  // An id logged before someone became an approver must not receive the announcement.
  await c.store.putJson('sender:U-ming', { user_id: 'U-ming', display_name: 'Ming', first_seen_at: '2026-11-02T00:00:00Z' });
  await c.store.putJson('sender:U-parn', { user_id: 'U-parn', display_name: 'Parn', first_seen_at: '2026-11-02T00:00:00Z' });
  await c.store.putJson('sender:Cgroup', { user_id: 'Cgroup', display_name: 'x', first_seen_at: '2026-11-02T00:00:00Z' });
  const roster = await staffRoster(c.store, c.config);
  assert.deepEqual(roster.map(r => r.user_id).sort(), ['U-a', 'U-b']);
});

test('confirm pushes the exact text once to each staff member, and a second tap sends nothing', async () => {
  const c = harness();
  await meet(c, 'U-a', 'U-b');
  await post(c, say('U-parn', 'announce: Meeting at 10.'));
  const [send] = buttons(lastReply(c));
  const first = await post(c, tap('U-parn', send));
  assert.equal(first.announce, 'sent');
  assert.deepEqual(c.pushes.map(p => p.to).sort(), ['U-a', 'U-b']);
  assert.deepEqual(c.pushes[0].messages, [{ type: 'text', text: 'Meeting at 10.' }]);
  assert.equal(lastReply(c)[0].text, 'Sent to 2 of 2 staff.');
  const again = await post(c, tap('U-parn', send));
  const other = await post(c, tap('U-ming', send));
  assert.equal(again.announce, 'already');
  assert.equal(other.announce, 'already');
  assert.equal(c.pushes.length, 2);
  assert.match(lastReply(c)[0].text, /^Already sent by Parn\. Sent to 2 of 2/);
});

test('two taps at the same moment still send once', async () => {
  const c = harness();
  await meet(c, 'U-a', 'U-b');
  await post(c, say('U-parn', 'announce: Hi'));
  const [send] = buttons(lastReply(c));
  const mk = (id, n) => ({ webhookEventId: `race${n}`, timestamp: 900 + n, replyToken: `rr${n}`, ...tap(id, send) });
  const raw = e => Buffer.from(JSON.stringify({ events: [e] }));
  const run = e => handleWebhook({ rawBody: raw(e), signature: signBody(raw(e), 's'), ctx: c });
  await Promise.all([run(mk('U-parn', 1)), run(mk('U-ming', 2))]);
  assert.equal(c.pushes.length, 2);
});

test('failures are reported and the rest still go out', async () => {
  const c = harness({ failFor: ['U-b'] });
  await meet(c, 'U-a', 'U-b');
  await post(c, say('U-parn', 'announce: Hi'));
  await post(c, tap('U-parn', buttons(lastReply(c))[0]));
  assert.deepEqual(c.pushes.map(p => p.to), ['U-a']);
  assert.match(lastReply(c)[0].text, /^Sent to 1 of 2 staff\.\nFailed \(1\): LINE 400: blocked U-b/);
});

test('cancel sends nothing, and a later Send is refused', async () => {
  const c = harness();
  await meet(c, 'U-a');
  await post(c, say('U-parn', 'announce: Hi'));
  const [send, cancel] = buttons(lastReply(c));
  const out = await post(c, tap('U-parn', cancel));
  assert.equal(out.announce, 'cancelled');
  assert.equal(lastReply(c)[0].text, 'Cancelled. Nothing was sent.');
  const late = await post(c, tap('U-parn', send));
  assert.equal(late.announce, 'already');
  assert.match(lastReply(c)[0].text, /^Already cancelled by Parn/);
  assert.equal(c.pushes.length, 0);
});

test('an expired preview cannot be sent', async () => {
  const c = harness();
  await meet(c, 'U-a');
  await post(c, say('U-parn', 'announce: Hi'));
  const [send] = buttons(lastReply(c));
  c.now = T0 + EXPIRES_MS + 1000;
  const out = await post(c, tap('U-parn', send));
  assert.equal(out.announce, 'expired');
  assert.match(lastReply(c)[0].text, /expired/);
  assert.equal(c.pushes.length, 0);
  // Just inside the window still works.
  c.now = T0 + 1000;
  assert.equal((await post(c, tap('U-parn', send))).announce, 'sent');
});

test('staff cannot tap an announcement button', async () => {
  const c = harness();
  await meet(c, 'U-a');
  await post(c, say('U-parn', 'announce: Hi'));
  const [send] = buttons(lastReply(c));
  const out = await post(c, tap('U-a', send));
  assert.equal(out.denied, true);
  assert.equal(c.pushes.length, 0);
});

test('no quota, unreadable quota, and not enough quota', async () => {
  const unknown = harness({ quota: null });
  await meet(unknown, 'U-a');
  await post(unknown, say('U-parn', 'announce: Hi'));
  assert.match(lastReply(unknown)[0].text, /could not check/);
  assert.ok(lastReply(unknown).some(m => m.type === 'template'));

  const low = harness({ quota: { type: 'limited', limit: 300, used: 299 } });
  await meet(low, 'U-a', 'U-b');
  await post(low, say('U-parn', 'announce: Hi'));
  assert.ok(!lastReply(low).some(m => m.type === 'template'));
  assert.match(lastReply(low).at(-1).text, /Not enough quota/);
});

test('empty, too long, nobody to send to, and group chats are handled without a push', async () => {
  const c = harness();
  await post(c, say('U-parn', 'announce:'));
  assert.match(lastReply(c)[0].text, /^Usage:/);
  await post(c, say('U-parn', 'announce: Hi'));
  assert.match(lastReply(c)[0].text, /No staff to send to/);
  await meet(c, 'U-a');
  await post(c, say('U-parn', `announce: ${'x'.repeat(1001)}`));
  assert.match(lastReply(c)[0].text, /^Too long/);
  const g = await post(c, { type: 'message', source: { type: 'group', groupId: 'C-b2', userId: 'U-parn' }, message: { type: 'text', id: 'g1', text: 'announce: Hi' } });
  assert.equal(g.denied, true);
  assert.equal(c.pushes.length, 0);
});
