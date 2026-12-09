/**
 * Approver-only announcements to staff. Staff only talk to the bot 1:1, so there is
 * no group to post in. An approver types "announce: <text>", the bot previews it
 * (free reply), and only a tap on Send pushes it, once, to each staff member.
 *
 * Stored keys:
 *   announce:<id>       the draft: text, recipients (snapshot at preview), expiry, result
 *   announce:claim:<id> first tap wins: { decision: 'send' | 'cancel' }. Written with
 *                       putIfAbsent and never taken over, so a second tap cannot send twice.
 */
const crypto = require('crypto');
const { approversOf } = require('./config');

const EXPIRES_MS = 30 * 60 * 1000;
const MAX_TEXT = 1000;
const MAX_RECIPIENTS = 100;

const draftKey = id => `announce:${id}`;
const claimKey = id => `announce:claim:${id}`;

/** "announce: text" or "ประกาศ: text" (also a full-width colon). Null when it is not the command. */
function parseAnnounce(text) {
  const m = String(text || '').match(/^\s*(?:announce|ประกาศ)\s*[:：]\s*([\s\S]*)$/i);
  return m ? m[1].trim() : null;
}

/**
 * Everyone who has messaged the bot 1:1, minus approvers. The sender log
 * (handler.logNewSender) keeps one entry per person, so this is one list call
 * and one read per person, with no scan of stock lists or batches.
 */
async function staffRoster(store, config) {
  const skip = new Set(approversOf(config));
  const staff = new Map();
  for (const key of await store.list('sender:')) {
    const entry = await store.getJson(key);
    const id = (entry && entry.user_id) || String(key).replace(/^sender:/, '');
    if (!/^U/.test(id) || skip.has(id)) continue;
    staff.set(id, (entry && entry.display_name) || `…${id.slice(-6)}`);
  }
  return [...staff].map(([user_id, name]) => ({ user_id, name }));
}

/** Messages left this month and the plan limit, or null when LINE will not say. */
async function quotaLeft(line) {
  if (!line || typeof line.quota !== 'function') return null;
  try {
    const q = await line.quota();
    if (q && q.type === 'limited' && Number.isFinite(q.limit) && Number.isFinite(q.used)) {
      return { limit: q.limit, left: Math.max(0, q.limit - q.used) };
    }
    if (q && q.type === 'none') return { limit: null, left: Infinity };
  } catch (err) { console.error(`[quota] ${(err && err.message) || err}`); }
  return null;
}

function postback(action, id) {
  return `action=${action}&batch=${id}`;
}

/** Make the draft and the preview messages. Writes the draft; pushes nothing. */
async function previewAnnouncement({ text, by, ctx }) {
  const { store, config, line, now } = ctx;
  if (!text) {
    return { messages: [{ type: 'text', text: 'Usage: announce: your message\nThe bot shows a preview first. Nothing is sent until you tap Send.' }] };
  }
  if (text.length > MAX_TEXT) {
    return { messages: [{ type: 'text', text: `Too long (${text.length} characters). Keep it under ${MAX_TEXT}.` }] };
  }
  const recipients = await staffRoster(store, config);
  if (!recipients.length) {
    return { messages: [{ type: 'text', text: 'No staff to send to yet. Staff appear here after they message the bot once.' }] };
  }
  if (recipients.length > MAX_RECIPIENTS) {
    return { messages: [{ type: 'text', text: `${recipients.length} staff is more than the ${MAX_RECIPIENTS} this command sends to.` }] };
  }
  const id = crypto.randomUUID();
  await store.putJson(draftKey(id), {
    id, text, by, recipients,
    created_at: now,
    expires_at: now + EXPIRES_MS,
    status: 'draft',
  });
  const quota = await quotaLeft(line);
  const short = quota && quota.left < recipients.length;
  const names = recipients.slice(0, 20).map(r => r.name).join(', ') + (recipients.length > 20 ? ', …' : '');
  const head = [
    'Announcement preview. Not sent yet.',
    `To ${recipients.length} staff: ${names}`,
    quota
      ? (quota.limit == null ? 'LINE quota: unlimited' : `LINE quota: ${quota.left} of ${quota.limit} messages left this month. This uses ${recipients.length}.`)
      : 'LINE quota: could not check.',
    'Valid for 30 minutes. Exact text below.',
  ].join('\n');
  const messages = [{ type: 'text', text: head }, { type: 'text', text }];
  if (short) {
    messages.push({ type: 'text', text: `Not enough quota to reach everyone (${quota.left} left, ${recipients.length} needed). Nothing can be sent.` });
  } else {
    messages.push({
      type: 'template',
      altText: `Send to ${recipients.length} staff?`,
      template: {
        type: 'confirm',
        text: `Send this to ${recipients.length} staff?`,
        actions: [
          { type: 'postback', label: `Send to ${recipients.length} staff`, data: postback('announce_send', id), displayText: 'Send announcement' },
          { type: 'postback', label: 'Cancel', data: postback('announce_cancel', id), displayText: 'Cancel announcement' },
        ],
      },
    });
  }
  return { id, messages, recipients: recipients.length };
}

function resultText(done) {
  if (done.status === 'cancelled') return 'Cancelled. Nothing was sent.';
  const base = `Sent to ${done.sent} of ${done.recipients} staff.`;
  return done.failed.length ? `${base}\nFailed (${done.failed.length}): ${done.failed.join('; ').slice(0, 600)}` : base;
}

/**
 * Handle a Send or Cancel tap. Returns the text to reply with.
 * pushEach(line, ids, messages) -> { ok: [ids], errors: [strings] } is injected by the handler.
 */
async function decideAnnouncement({ id, decision, by, ctx, pushEach }) {
  const { store, line, now } = ctx;
  const draft = await store.getJson(draftKey(id));
  if (!draft) return { text: 'That announcement is gone. Send it again with announce: your message', outcome: 'missing' };
  const claimed = await store.getJson(claimKey(id));
  if (claimed) return { text: describePrior(claimed, draft), outcome: 'already' };
  if (now > draft.expires_at) return { text: 'That preview expired (30 minutes). Send announce: again to make a new one.', outcome: 'expired' };

  const put = await store.putIfAbsent(claimKey(id), Buffer.from(JSON.stringify({ decision, user_id: by.userId, name: by.name, at: now })), 'application/json');
  if (put && put.created === false) {
    return { text: describePrior(await store.getJson(claimKey(id)) || {}, draft), outcome: 'already' };
  }
  if (decision === 'cancel') {
    await store.putJson(draftKey(id), { ...draft, status: 'cancelled', decided_at: now });
    return { text: resultText({ status: 'cancelled' }), outcome: 'cancelled' };
  }
  const sent = await pushEach(line, draft.recipients.map(r => r.user_id), [{ type: 'text', text: draft.text }]);
  const done = {
    status: 'sent',
    recipients: draft.recipients.length,
    sent: sent.ok.length,
    failed: sent.errors,
    sent_to: sent.ok,
  };
  await store.putJson(draftKey(id), { ...draft, ...done, decided_at: now });
  return { text: resultText(done), outcome: 'sent', ...done };
}

function describePrior(claim, draft) {
  const who = claim.name ? ` by ${claim.name}` : '';
  if (claim.decision === 'cancel') return `Already cancelled${who}. Nothing was sent.`;
  return draft && draft.status === 'sent' ? `Already sent${who}. ${resultText(draft)}` : `Already sent${who}.`;
}

module.exports = { parseAnnounce, staffRoster, previewAnnouncement, decideAnnouncement, quotaLeft, EXPIRES_MS, MAX_TEXT };
