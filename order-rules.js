"use strict";

// Payment and wallet rules. Each function works on a single browser transaction.
const CANCELLATION_CUTOFF = 60 * 60_000;
const COUNTER_GRACE = 5 * 60_000;
const WALLET_LIFETIME = 14 * 24 * 60 * 60_000;

function activeCredits(data, phone, now) {
  return data.walletCredits
    .filter((credit) => credit.phone === phone && credit.remaining > 0 && credit.expiresAt > now)
    .sort((a, b) => a.expiresAt - b.expiresAt);
}

function walletBalance(data, phone, now = Date.now()) {
  return activeCredits(data, phone, now).reduce((sum, credit) => sum + credit.remaining, 0);
}

function recordMoney(data, order, kind, amount, now) {
  if (amount > 0) data.transactions.push({ number: order.number, kind, amount, at: now });
}

function spendWallet(data, phone, amount, now) {
  const uses = [];
  for (const credit of activeCredits(data, phone, now)) {
    if (amount === 0) break;
    const used = Math.min(amount, credit.remaining);
    credit.remaining -= used;
    amount -= used;
    uses.push({ id: credit.id, amount: used });
  }
  return uses;
}

function restoreWallet(data, order, now) {
  let restored = 0;
  for (const use of order.walletUses || []) {
    const credit = data.walletCredits.find((entry) => entry.id === use.id);
    if (credit && credit.expiresAt > now) {
      credit.remaining += use.amount;
      restored += use.amount;
    }
  }
  recordMoney(data, order, "Wallet restored", restored, now);
  return restored;
}

function issueWalletCredit(data, order, amount, now) {
  if (amount <= 0) return;
  data.walletCredits.push({
    id: "credit-" + order.number, phone: order.phone, orderNumber: order.number,
    value: amount, remaining: amount, createdAt: now, expiresAt: now + WALLET_LIFETIME
  });
  recordMoney(data, order, "Wallet credit issued", amount, now);
}

function cancellationRoute(order, actor, now) {
  const payment = (order.onlinePaid || 0) + (order.counterPaid || 0);
  if (payment === 0) return "release";
  if (actor === "staff" || now < order.slotAt - CANCELLATION_CUTOFF) return "refund";
  return "wallet";
}

function releaseReservation(data, order) {
  if (!["Placed", "Accepted"].includes(order.status) || order.releasedCapacity) return;
  for (const line of order.lines) {
    const item = getMenuItem(line.id, data);
    if (item) item.stock += line.quantity;
  }
  order.releasedCapacity = true;
}

function cancelOrder(data, order, actor, reason, now = Date.now()) {
  const route = cancellationRoute(order, actor, now);
  const paidOnline = order.onlinePaid || 0;
  const paidCounter = order.counterPaid || 0;
  const restored = restoreWallet(data, order, now);
  const walletUsed = (order.walletUses || []).reduce((sum, use) => sum + use.amount, 0);
  releaseReservation(data, order);
  order.status = "Cancelled";
  order.message = reason;
  order.cancelledBy = actor;
  order.cancelledAt = now;

  const outcomes = [];
  if (route === "wallet") {
    issueWalletCredit(data, order, paidOnline + paidCounter, now);
    outcomes.push(money(paidOnline + paidCounter) + " credited to your canteen wallet for 14 days.");
  }
  if (route === "refund") {
    if (paidOnline) {
      recordMoney(data, order, "Simulated UPI refund", paidOnline, now);
      outcomes.push(money(paidOnline) + " simulated refund to the original UPI payment method.");
    }
    if (paidCounter) {
      order.cashRefundDue = paidCounter;
      outcomes.push(money(paidCounter) + " counter refund due. Visit the canteen for collection.");
    }
  }
  if (restored) outcomes.push(money(restored) + " returned to its original wallet credit.");
  if (restored < walletUsed) {
    if (actor === "staff") {
      const replacement = walletUsed - restored;
      issueWalletCredit(data, order, replacement, now);
      outcomes.push(money(replacement) + " returned as a new 14-day credit for the staff cancellation.");
    } else {
      outcomes.push("Wallet credit that already expired could not be restored.");
    }
  }
  if (!outcomes.length) outcomes.push("No payment was collected.");
  order.paymentNote = outcomes.join(" ");
  return order.paymentNote;
}

function counterCheckInDeadline(order) {
  return order.slotAt + WINDOW + COUNTER_GRACE;
}

function isOverdueCounterOrder(order, now) {
  return order.method === "counter" && !order.checkedInAt
    && isActive(order) && now >= counterCheckInDeadline(order);
}

function expireCounterBookings(data, now) {
  for (const order of data.orders) {
    if (!isOverdueCounterOrder(order, now)) continue;
    releaseReservation(data, order);
    const restored = restoreWallet(data, order, now);
    order.status = "Expired";
    order.message = "The counter check-in window ended.";
    order.paymentNote = restored ? money(restored) + " returned to your wallet." : "No payment was collected.";
  }
}

function checkInCounterOrder(data, order, now) {
  if (order.method !== "counter" || order.checkedInAt || now >= counterCheckInDeadline(order)) {
    fail("This order is no longer eligible for counter check-in.");
  }
  order.checkedInAt = now;
  order.counterPaid = order.dueAtCounter;
  recordMoney(data, order, "Counter payment", order.counterPaid, now);
}

function orderPaymentLabel(order) {
  if (order.paymentNote) return order.paymentNote;
  if (order.method === "upi") return order.onlinePaid ? "Simulated UPI payment confirmed." : "Paid with canteen wallet.";
  if (order.method === "counter") {
    if (order.checkedInAt) return "Checked in · Payment recorded.";
    return "Check in at the counter before " + clock(counterCheckInDeadline(order)) + " · " + money(order.dueAtCounter) + " due.";
  }
  return "";
}
