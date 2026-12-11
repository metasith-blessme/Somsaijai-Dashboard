const { observedNumber, bookableNumber } = require('./fields');

/**
 * Ice on the day's sheet, and the gross figures Approve books.
 *
 * Parn books revenue and cash before ice (gross), with ice in Expenses and
 * Cash-Exp = cash - ice. Staff sometimes take the ice off the written Total, or
 * add it on top; the menu rows then differ from the Total by exactly the ice:
 *   items - Total = ice  -> ICE_DEDUCTED_IN_TOTAL, gross Total = items
 *   Total - items = ice  -> ICE_DOUBLE_ADDED,      gross Total = items
 * Cash written after ice (cash + ice + scan = gross Total) books cash + ice.
 * Every value here is read from the sheet; nothing is guessed to make it balance.
 */
const cents = n => Math.round(n * 100);
const UNREAD = ['illegible', 'ambiguous'];

/** The day's ice / shift expense: the written expense box, else the Ice line. */
function dayExpense(record) {
  const written = observedNumber(record.financials && record.financials.total_expense);
  return written != null ? written : observedNumber(record.other && record.other.ice);
}

/** Sum of the menu-row amounts, or null when none was read or one could not be read. */
function itemsTotal(record) {
  let sum = 0;
  let any = false;
  for (const item of record.sales_items || []) {
    if (!item || item.struck) continue;
    const amount = observedNumber(item.amount);
    if (amount != null) { sum += cents(amount); any = true; } else if (item.amount && UNREAD.includes(item.amount.state)) return null;
  }
  return any ? sum / 100 : null;
}

function iceReconcile(record) {
  const fin = record.financials || {};
  const total = bookableNumber(fin.total_sales);
  const cash = bookableNumber(fin.cash_sales);
  const scan = bookableNumber(fin.scan_sales);
  const exp = dayExpense(record);
  const items = itemsTotal(record);
  const hasIce = exp != null && exp > 0;
  let code = null;
  let grossTotal = total;
  if (hasIce && total != null && items != null) {
    if (cents(items) - cents(total) === cents(exp)) code = 'ICE_DEDUCTED_IN_TOTAL';
    else if (cents(total) - cents(items) === cents(exp)) code = 'ICE_DOUBLE_ADDED';
    if (code) grossTotal = items;
  }
  let cashCode = null;
  let grossCash = cash;
  if (hasIce && cash != null && scan != null && grossTotal != null && cents(cash) + cents(scan) !== cents(grossTotal)) {
    if (cents(cash) + cents(exp) + cents(scan) === cents(grossTotal)) { cashCode = 'CASH_AFTER_ICE'; grossCash = (cents(cash) + cents(exp)) / 100; }
    else if (cents(cash) - cents(exp) + cents(scan) === cents(grossTotal)) { cashCode = 'CASH_ICE_ADDED'; grossCash = (cents(cash) - cents(exp)) / 100; }
  }
  const net = grossCash != null && exp != null ? (cents(grossCash) - cents(exp)) / 100 : null;
  const balanced = grossCash != null && scan != null && grossTotal != null && cents(grossCash) + cents(scan) === cents(grossTotal);
  return { code, cashCode, exp, items, total, grossTotal, cash, grossCash, scan, net, balanced };
}

module.exports = { iceReconcile, dayExpense, itemsTotal };
