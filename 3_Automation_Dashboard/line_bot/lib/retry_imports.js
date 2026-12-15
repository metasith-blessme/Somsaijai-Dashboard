/**
 * "retry imports": approved sales days that are not in the books, booked again on
 * one tap. The list is worked out from the source of truth each time, not from a
 * failure flag, so it also finds a day a later commit wiped out (B4 2 Dec in Dec26).
 *
 * A day is listed when all of these hold:
 *   - its batch is approved by a configured approver, and the approval still
 *     matches the reading and the photos (assertApproval);
 *   - the batch is the newest card for that branch and day (sales:day:<branch>:<date>);
 *   - its month is open (config.closedThrough);
 *   - data.json on main has no row for it with the approved revenue and cash.
 *
 * The tap re-runs the list. If it changed since the preview, nothing is booked and
 * the new list is shown. Otherwise every listed day goes in one import commit.
 */
const crypto = require('crypto');
const { buildChangePlan } = require('./adapter');
const { assertApproval } = require('./approval');
const { approversOf } = require('./config');
const { importPlan, lockClosedMonths, rowMatches } = require('./publish');
const { money, shortDay } = require('./words');

function dayKey(d) {
  return `sales:day:${d.branch}:${d.date.replace(/\//g, '-')}`;
}

function isRetryCommand(text) {
  return /^\s*\/?(?:retry imports?|ลองบันทึกใหม่)\s*$/i.test(String(text || ''));
}

function sortKey(item) {
  const [d, m, y] = item.row.date.split('/');
  return `${item.row.branch}|${y}${m}${d}`;
}

async function findUnbooked({ store, config, books }) {
  const approvers = approversOf(config);
  const items = [];
  for (const key of await store.list('batch:')) {
    const record = await store.getJson(key);
    if (!record || !['approved', 'published'].includes(record.status)) continue;
    const approval = record.approval;
    const review = await store.getJson(`review:${record.batch_id}`);
    try {
      assertApproval({ review, approval, approverUserIds: approvers });
    } catch (err) {
      continue;
    }
    const plan = lockClosedMonths(buildChangePlan(review), config.closedThrough);
    for (const list of plan.salesLists) {
      for (const row of list.rows) {
        const latest = await store.getJson(dayKey(row));
        if (latest && latest.batch_id !== record.batch_id) continue;
        if (rowMatches(books, { branch: row.branch, month: list.month, date: row.date, revenue: row.revenue, cash: row.cash })) continue;
        items.push({ batch_id: record.batch_id, month: list.month, row, approver: approval.approver_name || null });
      }
    }
  }
  return items.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}

function listId(items) {
  const body = items.map(i => [i.batch_id, i.row.branch, i.row.date, i.row.revenue, i.row.cash].join('|')).join('\n');
  return crypto.createHash('sha256').update(body).digest('hex').slice(0, 16);
}

function dayLine(item) {
  return `${item.row.branch} ${shortDay(item.row.date)} ฿${money(item.row.revenue)}${item.approver ? ` (approved by ${item.approver})` : ''}`;
}

function previewMessages(items, lead) {
  if (!items.length) return [{ type: 'text', text: 'Every approved day is in the books. Nothing to retry.' }];
  const n = items.length;
  const days = n === 1 ? '1 approved day is' : `${n} approved days are`;
  const text = [lead, `${days} not in the books:`, ...items.slice(0, 40).map(dayLine), n > 40 ? '…' : null]
    .filter(Boolean).join('\n');
  const id = listId(items);
  return [
    { type: 'text', text: text.slice(0, 4800) },
    {
      type: 'template',
      altText: `Book ${n} day${n === 1 ? '' : 's'}?`,
      template: {
        type: 'confirm',
        text: `Book these ${n} day${n === 1 ? '' : 's'} now?`,
        actions: [
          { type: 'postback', label: `Book ${n}`, data: `action=retry_imports&batch=${id}`, displayText: 'Book them' },
          { type: 'postback', label: 'Cancel', data: `action=retry_cancel&batch=${id}`, displayText: 'Cancel' },
        ],
      },
    },
  ];
}

/** One import commit for every listed day. Each row keeps its own "LINE <batch>" note. */
function retryPlan(items) {
  const byMonth = new Map();
  for (const item of items) {
    if (!byMonth.has(item.month)) byMonth.set(item.month, []);
    byMonth.get(item.month).push(item.row);
  }
  return {
    salesLists: [...byMonth.entries()].map(([month, rows]) => ({ batch_id: 'retry', month, rows })),
    expenseList: null,
    held: [],
  };
}

async function bookUnbooked({ items, store, config, deps, by, now }) {
  const batchIds = [...new Set(items.map(i => i.batch_id))];
  const result = await importPlan({
    plan: retryPlan(items), label: `retry ${batchIds.join(' ')}`, config, deps, liveReadback: false,
  });
  const at = new Date(now).toISOString();
  for (const id of batchIds) {
    const record = await store.getJson(`batch:${id}`);
    if (!record) continue;
    const mine = items.filter(i => i.batch_id === id);
    if (result.status === 'published') {
      record.status = 'published';
      record.approval.publish_receipt = {
        status: 'published',
        commit: result.commit,
        retried: { at, by: by.userId },
        plan: retryPlan(mine),
      };
      delete record.last_result;
    } else {
      record.last_result = { status: result.status, step: result.step || null, reason: result.reason || null, retried_at: at };
    }
    await store.putJson(`batch:${id}`, record);
  }
  if (result.status === 'published') {
    const sha = String(result.commit.sha).slice(0, 7);
    return `Booked ${items.length} day${items.length === 1 ? '' : 's'} (commit ${sha}):\n${items.map(dayLine).join('\n')}\n${result.url}`.slice(0, 4800);
  }
  return result.message;
}

module.exports = { isRetryCommand, findUnbooked, listId, previewMessages, bookUnbooked, dayKey };
