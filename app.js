"use strict";

// 1. Sample data, browser storage, and pickup windows
const $ = (id) => document.getElementById(id);
const STATE_KEY = "queueless-campus-state-v1";
const CART_KEY = "queueless-campus-cart-v1";
const STAFF_SESSION_KEY = "queueless-campus-staff";
const STAFF_PASSWORD = "harshsircodinggita";
const MINUTE = 60_000;
const WINDOW = 10 * MINUTE;
const NO_SHOW_GRACE = 10 * MINUTE;
const STEPS = ["Placed", "Accepted", "Preparing", "Ready for Pickup", "Completed"];
const CLOSED = ["Completed", "Cancelled", "Uncollected", "Expired"];
const CATEGORIES = ["Winter picks", "All items", "Meals", "Snacks", "Drinks", "Desserts"];
const WINTER_PICKS = ["chai", "halwa", "samosa"];
const WINTER_FOOD = [
  ["chai", "Masala Chai", "Drinks", 30, 20, "Hot milk tea simmered with ginger and cardamom.", "Contains dairy"],
  ["halwa", "Gajar Halwa", "Desserts", 60, 12, "Slow-cooked carrot halwa with saffron and pistachio.", "Vegetarian · Contains dairy and nuts"]
];
const FOOD = [
  ["wrap", "Paneer Tikka Wrap", "Meals", 85, 12, "Grilled paneer, crunchy onions and green chutney.", "Vegetarian · Contains dairy and wheat"],
  ["sandwich", "Masala Grilled Sandwich", "Snacks", 65, 10, "Toasted bread, masala veggies and melted cheese.", "Vegetarian · Contains dairy and wheat"],
  ["samosa", "Punjabi Samosa", "Snacks", 25, 6, "A flaky potato and pea samosa with tamarind chutney.", "Vegetarian · Contains wheat"],
  ["coffee", "Cold Coffee", "Drinks", 55, 8, "Chilled coffee blended with milk, served over ice.", "Contains dairy"],
  ["rice", "Chole Rice Bowl", "Meals", 95, 4, "Spiced chickpeas, fluffy rice and fresh onion.", "Vegetarian"],
  ["tea", "Lemon Iced Tea", "Drinks", 45, 0, "Black tea with lemon and mint, served over ice.", "Vegan"]
];
const EXPANDED_FOOD = [
  ["corn", "Butter Masala Corn", "Snacks", 45, 12, "Warm buttered corn tossed with chaat masala and lime.", "Contains dairy"],
  ["veg-momos", "Steamed Veg Momos", "Snacks", 65, 14, "Vegetable dumplings served with chilli chutney.", "Contains wheat"],
  ["chicken-wrap", "Tandoori Chicken Wrap", "Meals", 115, 10, "Tandoori chicken, pickled onion and mint chutney.", "Contains dairy and wheat", "nonveg"],
  ["egg-bun", "Egg Bhurji Bun", "Snacks", 65, 12, "Spiced scrambled eggs tucked into a toasted bun.", "Contains egg and wheat", "nonveg"],
  ["biryani", "Chicken Biryani", "Meals", 140, 14, "Fragrant rice layered with spiced chicken and fried onions.", "Contains dairy", "nonveg"],
  ["chicken-momos", "Steamed Chicken Momos", "Snacks", 85, 10, "Chicken dumplings served with a tangy dipping sauce.", "Contains wheat", "nonveg"],
  ["chicken-sandwich", "Chicken Tikka Sandwich", "Snacks", 95, 10, "Grilled bread with chicken tikka, cucumber and chutney.", "Contains dairy and wheat", "nonveg"]
];

function newId() {
  return globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now();
}

function snapshot(item, quantity) {
  return { id: item.id, name: item.name, price: item.price, quantity };
}

function menuItem([id, name, category, price, stock, description, diet, dietType = "veg"]) {
  return { id, name, category, price, stock, description, diet, dietType, available: true, image: id };
}

// Receive the new menu and payment fields without losing existing canteen data.
function upgradeState(data) {
  if (data.menuVersion === 2) return data;
  const presets = [...WINTER_FOOD, ...FOOD, ...EXPANDED_FOOD].map(menuItem);
  const knownTypes = new Map(presets.map((dish) => [dish.id, dish.dietType]));
  const menu = data.menu.map((item) => ({ ...item, dietType: item.dietType || knownTypes.get(item.id) || "" }));
  const ids = new Set(menu.map((item) => item.id));
  const winter = presets.filter((dish) => WINTER_PICKS.includes(dish.id) && !ids.has(dish.id));
  const newDishes = presets.filter((dish) => !WINTER_PICKS.includes(dish.id) && !ids.has(dish.id));
  return { ...data, menu: [...winter, ...menu, ...newDishes], menuVersion: 2, walletCredits: [], transactions: [], messages: [] };
}

function initialState() {
  const menu = FOOD.map(menuItem);
  const orders = [14, 7, 1].map((daysAgo, index) => {
    const day = new Date();
    day.setDate(day.getDate() - daysAgo);
    day.setHours(12, 30, 0, 0);
    const lines = [snapshot(menu[0], index + 2), snapshot(menu[2], 2)];
    return {
      number: 101 + index, code: ["H3RT", "H4RT", "H5RT"][index], student: "Sample order",
      placedAt: +day, slotAt: +day + WINDOW, status: "Completed", lines, sample: true
    };
  });
  return { menu, orders, logs: {}, capacity: 4, paused: false, nextNumber: 104, updatedAt: null };
}

function emptyCart() {
  return { requestId: newId(), student: "", phone: "", method: "upi", useWallet: false, lines: [] };
}

let storageProblem = false;
function load(key, fallback) {
  const saved = localStorage.getItem(key);
  return saved === null ? fallback() : JSON.parse(saved);
}

function loadSafely(key, fallback) {
  try {
    return load(key, fallback);
  } catch {
    storageProblem = true;
    return fallback();
  }
}

let state = upgradeState(loadSafely(STATE_KEY, initialState));
let draft = { ...emptyCart(), ...loadSafely(CART_KEY, emptyCart) };
let selectedCategory = "All items";
let staffPanel = "queue";
let placingOrder = false;
let noticeTimer;

function fail(message) {
  throw new Error(message);
}

// Read the latest data before deciding, then save the whole update once.
// A browser lock, when available, lets only one tab make that decision at a time.
async function changeState(update) {
  function commit() {
    const latest = upgradeState(load(STATE_KEY, () => state));
    const next = structuredClone(latest);
    try {
      expireCounterBookings(next, Date.now());
      const result = update(next);
      next.updatedAt = Date.now();
      localStorage.setItem(STATE_KEY, JSON.stringify(next));
      state = next;
      storageProblem = false;
      return result;
    } catch (error) {
      state = latest;
      throw error;
    }
  }

  try {
    if (navigator.locks) return await navigator.locks.request(STATE_KEY, commit);
    return commit();
  } catch (error) {
    if (error instanceof DOMException || error instanceof SyntaxError) {
      storageProblem = true;
      fail("Couldn’t save to browser storage. Your current cart is still open. Check storage and try again.");
    }
    throw error;
  }
}

function saveCart() {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(draft));
    return true;
  } catch {
    showNotice("Cart changes are available in this tab. Browser storage couldn’t save them for refresh.", true);
    return false;
  }
}

function dateKey(value) {
  const date = new Date(value);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const clock = (value) => new Date(value).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const slotLabel = (start) => `${clock(start)}–${clock(start + WINDOW)}`;
const fullSlot = (start) => `${new Date(start).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · ${slotLabel(start)}`;
const money = (amount) => "₹" + amount.toLocaleString("en-IN");
const total = (lines) => lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
const orderNumber = (order) => "Q-" + order.number;
const isActive = (order) => !CLOSED.includes(order.status);
const emptyState = (message) => `<p class="empty-state">${message}</p>`;

function escapeHtml(value) {
  const symbols = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, (symbol) => symbols[symbol]);
}

function slots(now = Date.now()) {
  const first = Math.ceil((now + 5 * MINUTE) / WINDOW) * WINDOW;
  return Array.from({ length: 9 }, (_, index) => first + index * WINDOW);
}

function openSpots(data, start) {
  const booked = data.orders.filter((order) => order.slotAt === start && !order.releasedCapacity).length;
  return Math.max(0, data.capacity - booked);
}

function showNotice(message, error = false) {
  const notice = $("notice");
  notice.textContent = message;
  notice.classList.toggle("error", error);
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 5500);
}

function itemIssue(line, item) {
  if (!item || item.archived || !item.available || item.stock === 0) return "No longer available";
  if (item.stock < line.quantity) return `Only ${item.stock} left`;
  if (item.price !== line.price) return `New price: ${money(item.price)} per portion`;
  return "";
}

function getMenuItem(id, data = state) {
  return data.menu.find((item) => item.id === id);
}

// 2. Student menu, cart, and checkout
function bestsellers() {
  const sold = totalsByDish(state.orders.filter((order) => order.status === "Completed"));
  return new Set([...sold.entries()].sort((a, b) => b[1].portions - a[1].portions).slice(0, 3).map(([id]) => id));
}

function renderDish(item, featured) {
  const available = item.available && item.stock > 0;
  const label = !item.available ? "Unavailable" : !item.stock ? "Sold out" : "";
  const photo = item.photo || (item.image ? "assets/" + item.image + ".webp" : "");
  const picture = photo
    ? `<img src="${escapeHtml(photo)}" alt="" width="512" height="512" loading="lazy">`
    : '<span class="dish-placeholder">Photo unavailable</span>';
  const foodType = { veg: "Veg", nonveg: "Non-veg" }[item.dietType] || "";
  return `<article class="dish">
    <div class="dish-photo">${picture}${label ? `<span class="badge alert">${label}</span>` : ""}</div>
    <div class="dish-body">
      <h3>${escapeHtml(item.name)}</h3>
      <div class="dish-tags">
        ${foodType ? `<span class="food-type ${item.dietType}">${foodType}</span>` : ""}
        ${featured.has(item.id) ? '<span class="badge bestseller">Bestseller</span>' : ""}
      </div>
      <p>${escapeHtml(item.description)}</p>
      ${item.diet ? `<p class="food-label">${escapeHtml(item.diet)}</p>` : ""}
      <div class="dish-foot">
        <strong>${money(item.price)}</strong>
        <button class="button outline" type="button" data-action="add" data-id="${item.id}"
          aria-label="Add ${escapeHtml(item.name)}" ${!available || state.paused ? "disabled" : ""}>+ Add</button>
      </div>
    </div>
  </article>`;
}

function renderHome() {
  const featured = bestsellers();
  const specials = WINTER_PICKS.map((id) => getMenuItem(id)).filter((item) => item && !item.archived);
  $("winter-specials").innerHTML = specials.map((item) => renderDish(item, featured)).join("")
    || emptyState("Check the menu for the current selection.");
  $("canteen-status").textContent = state.paused ? "New orders paused" : "Taking pre-orders";
  $("canteen-status").toggleAttribute("data-paused", state.paused);
}

function renderMenu() {
  const search = $("menu-search").value.trim().toLowerCase();
  const diet = $("diet-filter").value;
  const isWinterCollection = selectedCategory === "Winter picks";
  $("browse-title").textContent = isWinterCollection ? "The winter collection" : selectedCategory === "All items" ? "All dishes" : selectedCategory;
  $("categories").innerHTML = CATEGORIES.map((category) => `
    <button type="button" data-action="category" data-category="${category}"
      aria-pressed="${category === selectedCategory}">${category}</button>`).join("");

  const items = state.menu.filter((item) => {
    const matchesCategory = isWinterCollection ? WINTER_PICKS.includes(item.id) : item.category === selectedCategory;
    return !item.archived && (selectedCategory === "All items" || matchesCategory)
      && (diet === "all" || item.dietType === diet) && item.name.toLowerCase().includes(search);
  });
  const featured = bestsellers();
  $("menu-grid").innerHTML = items.map((item) => renderDish(item, featured)).join("")
    || emptyState("No dishes match your search.");
}

function renderSlots() {
  const select = $("pickup-slot");
  const previous = select.value;
  const options = slots().map((start) => {
    const spots = openSpots(state, start);
    return `<option value="${start}" ${spots === 0 ? "disabled" : ""}>${fullSlot(start)} · ${spots === 0 ? "Full" : `${spots} left`}</option>`;
  }).join("");
  const html = `<option value="">Choose a time</option>${options}`;
  if (select.dataset.options === html) return;
  select.innerHTML = html;
  select.dataset.options = html;
  const desired = previous || String(draft.slotAt || "");
  if ([...select.options].some((option) => option.value === desired && !option.disabled)) {
    select.value = desired;
  } else if (previous && !placingOrder && !$("checkout-feedback").textContent) {
    $("checkout-feedback").textContent = "That pickup window is unavailable now. Choose another one.";
  }
}

function renderCart() {
  const count = draft.lines.reduce((sum, line) => sum + line.quantity, 0);
  $("cart-count").textContent = count;
  $("ticket-count").textContent = `${count} item${count === 1 ? "" : "s"}`;
  $("empty-cart").hidden = count > 0;
  $("clear-cart").hidden = count === 0;
  $("cart-items").innerHTML = draft.lines.map((line) => {
    const item = getMenuItem(line.id);
    const issue = itemIssue(line, item);
    const canUpdatePrice = item && item.price !== line.price && item.available && !item.archived && item.stock >= line.quantity;
    return `<div class="cart-line">
      <div><strong>${escapeHtml(line.name)}</strong>
        <small>${money(line.price)} each · ${money(line.price * line.quantity)} total</small>
        ${issue ? `<small class="issue">${escapeHtml(issue)}</small>` : ""}
        ${canUpdatePrice ? `<button class="text-button" type="button" data-action="update-price" data-id="${line.id}">Accept price</button>` : ""}
        ${issue && !canUpdatePrice ? `<button class="text-button danger" type="button" data-action="remove" data-id="${line.id}">Remove item</button>` : ""}
      </div>
      <div class="quantity">
        <button type="button" data-action="subtract" data-id="${line.id}" aria-label="Remove one ${escapeHtml(line.name)}">−</button>
        <span>${line.quantity}</span>
        <button type="button" data-action="add" data-id="${line.id}" aria-label="Add one ${escapeHtml(line.name)}"
          ${!item || !item.available || item.archived || item.stock <= line.quantity || state.paused ? "disabled" : ""}>+</button>
      </div>
    </div>`;
  }).join("");
  renderSlots();
  renderPayment();
}

function renderPayment() {
  const subtotal = total(draft.lines);
  const balance = walletBalance(state, $("student-phone").value.trim());
  const credit = $("apply-wallet").checked ? Math.min(balance, subtotal) : 0;
  const online = $("checkout-form").elements.method.value === "upi";
  const needsPayment = subtotal > credit;
  $("cart-total").textContent = money(subtotal);
  $("wallet-discount-row").hidden = credit === 0;
  $("wallet-discount").textContent = "−" + money(credit);
  $("bill-total").textContent = money(subtotal - credit);
  $("wallet-option").textContent = "Use canteen wallet · " + money(balance) + " available";
  $("apply-wallet").disabled = balance === 0 || subtotal === 0 || placingOrder;
  $("upi-payment").hidden = !online || !needsPayment;
  $("counter-help").hidden = online;
  $("place-order").disabled = !subtotal || state.paused || placingOrder;
  $("place-order").textContent = state.paused ? "Ordering paused" : placingOrder ? "Placing order…"
    : !online ? "Book counter pickup" : needsPayment ? "Confirm simulated payment" : "Place order with wallet";
}

function changeQuantity(id, change) {
  if (placingOrder) return;
  const line = draft.lines.find((entry) => entry.id === id);
  if (change > 0) {
    const item = getMenuItem(id);
    if (state.paused || !item || item.archived || !item.available || item.stock <= (line?.quantity || 0)) {
      return showNotice("This item can’t be added right now.", true);
    }
    if (line) line.quantity += 1;
    else draft.lines.push(snapshot(item, 1));
  } else if (line) {
    line.quantity += change;
    if (line.quantity <= 0) draft.lines = draft.lines.filter((entry) => entry.id !== id);
  }
  const saved = cartChanged();
  if (change > 0 && saved) showNotice("Added to your order.");
}

function cartChanged() {
  draft.requestId = newId();
  $("checkout-feedback").textContent = "";
  const saved = saveCart();
  renderCart();
  return saved;
}

function nextCode(data) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  } while (data.orders.some((order) => order.code === code));
  return code;
}

function createOrder(data, request) {
  const existing = data.orders.find((order) => order.requestId === request.requestId);
  if (existing) return existing;
  if (data.paused) fail("The canteen is paused. Your cart has been kept.");
  if (!request.lines.length) fail("Add an item before placing an order.");
  if (!request.student || request.student.length > 40) fail("Enter a display name of up to 40 characters.");
  if (!/^[0-9]{10}$/.test(request.phone)) fail("Enter a fictional 10-digit phone number.");
  if (!["upi", "counter"].includes(request.method)) fail("Choose a payment method.");
  if (!slots().includes(request.slotAt)) fail("That pickup window has passed or is unavailable. Choose another one.");
  if (!openSpots(data, request.slotAt)) fail("That window just filled up. Choose another pickup window.");
  if (request.method === "counter" && data.orders.some((order) =>
    order.phone === request.phone && order.method === "counter" && !order.checkedInAt && isActive(order))) {
    fail("You already have a counter booking awaiting check-in.");
  }

  for (const line of request.lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) fail("Use a whole number greater than zero for each quantity.");
    const issue = itemIssue(line, getMenuItem(line.id, data));
    if (issue) fail(`${line.name}: ${issue}. Review your cart before ordering.`);
  }

  const now = Date.now();
  const subtotal = total(request.lines);
  const credit = request.useWallet ? Math.min(subtotal, walletBalance(data, request.phone, now)) : 0;
  if (credit !== request.walletApplied) fail("Your wallet balance changed. Check the updated total and try again.");
  const order = {
    ...request, number: data.nextNumber++, code: nextCode(data),
    placedAt: now, status: "Placed", walletUses: spendWallet(data, request.phone, credit, now),
    onlinePaid: request.method === "upi" ? subtotal - credit : 0,
    dueAtCounter: request.method === "counter" ? subtotal - credit : 0
  };
  for (const line of request.lines) getMenuItem(line.id, data).stock -= line.quantity;
  recordMoney(data, order, "Simulated UPI payment", order.onlinePaid, now);
  recordMoney(data, order, "Wallet used", credit, now);
  data.orders.push(order);
  return order;
}

$("checkout-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (placingOrder) return;
  placingOrder = true;
  $("checkout-feedback").textContent = "";
  const phone = $("student-phone").value.trim();
  const useWallet = $("apply-wallet").checked;
  const request = {
    requestId: draft.requestId, student: $("student-name").value.trim(), phone, useWallet,
    method: event.currentTarget.elements.method.value,
    walletApplied: useWallet ? Math.min(total(draft.lines), walletBalance(state, phone)) : 0,
    slotAt: Number($("pickup-slot").value), lines: structuredClone(draft.lines)
  };
  renderCart();
  try {
    const order = await changeState((data) => createOrder(data, request));
    draft = { ...emptyCart(), student: request.student, phone, method: request.method };
    saveCart();
    loadCartFields();
    location.hash = "orders";
    showNotice(`Order ${orderNumber(order)} placed.`);
  } catch (error) {
    $("checkout-feedback").textContent = error.message;
    showNotice(error.message, true);
  } finally {
    placingOrder = false;
    renderPage();
  }
});

$("fail-payment").addEventListener("click", () => {
  $("checkout-feedback").textContent = "Simulated payment failed. Your cart is still available. Try again when ready.";
});


// 3. Student tracking, staff queue, and pickup
function statusBadge(status) {
  const style = ["Cancelled", "Uncollected", "Expired"].includes(status) ? "alert" : status === "Preparing" ? "warm" : "";
  return `<span class="badge ${style}">${status}</span>`;
}

function summaryLines(lines) {
  return lines.map((line) => `${line.quantity} × ${escapeHtml(line.name)}`).join(" · ");
}

function renderStudentOrders() {
  const orders = state.orders.filter((order) => !order.sample && belongsToStudent(order)).slice().reverse();
  function orderCard(order) {
    const step = STEPS.indexOf(order.status);
    const progress = step < 0 ? "" : `<ol class="progress" aria-label="Order progress">
      ${STEPS.map((label, index) => `<li ${index <= step ? 'class="done"' : ""} ${index === step ? 'aria-current="step"' : ""}>${label}</li>`).join("")}
      </ol>`;
    const message = order.message ? `<p>${escapeHtml(order.message)}</p>` : "";
    const pickup = `<p>Pickup code <strong class="pickup-code">${order.code}</strong></p>`;
    const payment = orderPaymentLabel(order);
    return `<article class="order-card">
      <div class="order-head"><h2>Order ${orderNumber(order)}</h2>${statusBadge(order.status)}</div>
      <p>${fullSlot(order.slotAt)} · ${money(total(order.lines))}</p>
      <p>${summaryLines(order.lines)}</p>
      ${progress}${pickup}${message}${payment ? `<p class="payment-note">${escapeHtml(payment)}</p>` : ""}
      ${isActive(order) ? `<div class="button-row">${orderButton(order, "student-cancel", "Cancel order", "outline danger")}</div>` : ""}
    </article>`;
  }
  $("student-orders").innerHTML = orders.filter(isActive).map(orderCard).join("")
    || emptyState("You have no active orders.");
  $("previous-orders").innerHTML = orders.filter((order) => !isActive(order)).map(orderCard).join("")
    || emptyState("Completed, cancelled and expired orders will appear here.");
}

function belongsToStudent(order) {
  return !order.phone || order.phone === draft.phone;
}

async function studentCancel(number) {
  const order = state.orders.find((entry) => entry.number === number && belongsToStudent(entry));
  if (!order || !isActive(order)) return;
  const route = cancellationRoute(order, "student", Date.now());
  const paid = (order.onlinePaid || 0) + (order.counterPaid || 0);
  const descriptions = {
    refund: money(paid) + " will be refunded using the original payment method.",
    wallet: money(paid) + " will go to your canteen wallet with a 14-day expiry.",
    release: "Your booking will be cancelled."
  };
  if (!await ask("Cancel order " + orderNumber(order) + "?", descriptions[route], "Cancel order")) return;
  try {
    const message = await changeState((data) => {
      const latest = data.orders.find((entry) => entry.number === number && belongsToStudent(entry));
      if (!latest || !isActive(latest)) fail("This order is already closed.");
      if (cancellationRoute(latest, "student", Date.now()) !== route) {
        fail("The refund option has changed. Open the cancellation again to review the new option.");
      }
      return cancelOrder(data, latest, "student", "Cancelled by the student.");
    });
    showNotice(message);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    renderPage();
  }
}

const ORDER_BUTTONS = {
  "Placed": "Accept order",
  "Accepted": "Start preparing",
  "Preparing": "Mark ready",
  "Ready for Pickup": "Verify pickup"
};

function orderButton(order, action, label, style = "outline") {
  return `<button type="button" class="button ${style}" data-action="${action}"
    data-number="${order.number}" data-status="${order.status}">${label}</button>`;
}

function renderStaffQueue() {
  const filter = $("queue-filter").value;
  const visible = state.orders.filter((order) =>
    filter === "all" || (filter === "active" ? isActive(order) : order.status === filter)
  ).sort((a, b) => a.slotAt - b.slotAt || a.number - b.number);

  $("staff-orders").innerHTML = visible.map((order) => {
    let controls = "";
    const waitingForGrace = order.status === "Ready for Pickup" && Date.now() < noShowAfter(order);
    if (isActive(order)) {
      const awaitingCounter = order.method === "counter" && !order.checkedInAt;
      controls = awaitingCounter
        ? orderButton(order, "check-in", order.dueAtCounter ? "Check in & collect " + money(order.dueAtCounter) : "Check in", "primary")
        : orderButton(order, "advance", ORDER_BUTTONS[order.status], "primary");
      if (order.status === "Ready for Pickup") {
        controls += orderButton(order, "assisted-pickup", "Can’t show code");
        if (!waitingForGrace) controls += orderButton(order, "no-show", "Mark uncollected");
      } else if (!awaitingCounter) {
        controls += orderButton(order, "delay", "Post delay");
      }
      controls += orderButton(order, "cancel-order", "Cancel order", "outline danger");
    }
    if (order.cashRefundDue) controls += orderButton(order, "cash-refund", "Record counter refund");
    const pickup = isActive(order) ? `<p>Pickup code <strong>${order.code}</strong></p>` : "";
    const message = order.message ? `<p>${escapeHtml(order.message)}</p>` : "";
    return `<article class="order-card">
      <div class="order-head"><h3>${orderNumber(order)} · ${escapeHtml(order.student)}</h3>${statusBadge(order.status)}</div>
      <p>${fullSlot(order.slotAt)} · ${money(total(order.lines))}</p>
      <p>${summaryLines(order.lines)}</p>
      ${pickup}${message}
      ${orderPaymentLabel(order) ? `<p class="payment-note">${escapeHtml(orderPaymentLabel(order))}</p>` : ""}
      ${waitingForGrace ? `<p><small>Uncollected available after ${clock(noShowAfter(order))}.</small></p>` : ""}
      ${controls ? `<div class="button-row">${controls}</div>` : ""}
    </article>`;
  }).join("") || emptyState("No orders match this filter.");

  $("slot-capacity").value = state.capacity;
  $("toggle-orders").textContent = state.paused ? "Resume new orders" : "Pause new orders";
}

function renderBatchPrep() {
  const batches = new Map();
  for (const order of state.orders) {
    if (!["Accepted", "Preparing"].includes(order.status)) continue;
    if (!batches.has(order.slotAt)) batches.set(order.slotAt, new Map());
    const batch = batches.get(order.slotAt);
    for (const line of order.lines) {
      batch.set(line.name, (batch.get(line.name) || 0) + line.quantity);
    }
  }
  $("batch-list").innerHTML = [...batches.entries()].sort(([a], [b]) => a - b).map(([slot, foods]) =>
    `<div class="batch"><h3>${fullSlot(slot)}</h3><ul>${[...foods].map(([name, count]) =>
      `<li>${count} × ${escapeHtml(name)}</li>`).join("")}</ul></div>`
  ).join("") || '<p class="batch">Accepted orders will appear here.</p>';
}

function renderBoard() {
  const ready = state.orders.filter((order) => order.status === "Ready for Pickup");
  $("pickup-board").innerHTML = ready.map((order) => `<div class="board-card">${orderNumber(order)}</div>`).join("")
    || emptyState("No orders are ready at the moment.");
}

function noShowAfter(order) {
  return Math.max(order.slotAt + WINDOW, order.readyAt || 0) + NO_SHOW_GRACE;
}

function updateOrder(data, number, expected, action, fields) {
  const order = data.orders.find((entry) => entry.number === number);
  if (action === "cash-refund") {
    if (!order?.cashRefundDue || order.status !== "Cancelled") fail("This counter refund has already been recorded.");
    recordMoney(data, order, "Counter refund", order.cashRefundDue, Date.now());
    order.paymentNote = money(order.cashRefundDue) + " refunded at the counter.";
    delete order.cashRefundDue;
    return order.paymentNote;
  }
  if (!order || order.status !== expected || !isActive(order)) {
    fail("This order has already changed. Check its current status before trying again.");
  }

  if (action === "check-in") {
    checkInCounterOrder(data, order, Date.now());
    return "Counter check-in and payment recorded.";
  }

  if (action === "advance") {
    if (order.method === "counter" && !order.checkedInAt) fail("Check in the student at the counter before preparation.");
    if (expected === "Ready for Pickup" && fields.code.trim().toUpperCase() !== order.code) {
      fail("That pickup code doesn’t match this order. Check the code and try again.");
    }
    order.status = STEPS[STEPS.indexOf(expected) + 1];
    if (order.status === "Ready for Pickup") {
      order.readyAt = Date.now();
      delete order.message;
    }
    return `Order ${orderNumber(order)}: ${order.status}.`;
  }

  if (action === "assisted-pickup") {
    if (expected !== "Ready for Pickup") fail("The order needs to be ready before collection.");
    if (fields.number.trim().toUpperCase() !== orderNumber(order) || fields.student.trim().toLowerCase() !== order.student.toLowerCase()) {
      fail("The order number and display name must both match.");
    }
    order.status = "Completed";
    order.message = "Collected with staff verification.";
    return "Pickup confirmed.";
  }

  if (action === "delay") {
    if (!["Placed", "Accepted", "Preparing"].includes(expected)) fail("A delay can be posted before the order is ready.");
    const minutes = Number(fields.minutes);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 60) fail("Enter a delay estimate between 5 and 60 minutes.");
    order.message = `Running late. Estimated ready by ${clock(Date.now() + minutes * MINUTE)}.`;
    return "Delay posted to My orders.";
  }

  if (action === "cancel-order") {
    const reason = fields.reason.trim();
    if (!reason) fail("Enter a reason so the student knows what happened.");
    return cancelOrder(data, order, "staff", reason);
  }

  if (action === "no-show") {
    if (expected !== "Ready for Pickup" || Date.now() < noShowAfter(order)) fail("The pickup grace period is still open.");
    order.status = "Uncollected";
    order.message = "The pickup window and grace period have ended.";
    return "Marked uncollected. Record the food outcome in the waste log.";
  }
}

function ask(title, description, confirmLabel, fields = "") {
  const dialog = $("action-dialog");
  const form = $("dialog-form");
  $("dialog-title").textContent = title;
  $("dialog-description").textContent = description;
  $("dialog-confirm").textContent = confirmLabel;
  $("dialog-fields").innerHTML = fields;
  dialog.returnValue = "";
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      resolve(dialog.returnValue === "confirm" ? Object.fromEntries(new FormData(form)) : null);
    }, { once: true });
    dialog.showModal();
  });
}

async function staffOrderAction(button) {
  const { action, status } = button.dataset;
  const number = Number(button.dataset.number);
  const order = state.orders.find((entry) => entry.number === number);
  if (!order) return;
  let fields = {};
  if (action === "check-in") {
    const text = order.dueAtCounter ? "Confirm the student is here and you received " + money(order.dueAtCounter) + " at the counter."
      : "Confirm the student is here for their pickup booking.";
    fields = await ask("Check in " + orderNumber(order) + "?", text, "Record check-in");
  }
  if (action === "cash-refund") {
    fields = await ask("Record counter refund?", "Confirm you returned " + money(order.cashRefundDue) + " to the student.", "Record refund");
  }
  if (action === "advance" && status === "Ready for Pickup") {
    fields = await ask("Verify pickup", `Enter the code the student shows for ${orderNumber(order)}.`, "Complete order",
      '<label>Pickup code<input name="code" maxlength="4" minlength="4" autocomplete="off" required></label>');
  }
  if (action === "assisted-pickup") {
    fields = await ask("Staff-assisted pickup", "Verify the student in person. Ask them to give you both their order number and display name.", "Complete order",
      '<label>Order number<input name="number" maxlength="12" placeholder="Q-" required></label><label>Display name<input name="student" maxlength="40" required></label>');
  }
  if (action === "cancel-order") {
    fields = await ask("Cancel this order?", "Paid amounts are refunded through the original payment method.", "Cancel order",
      '<label>Reason<textarea name="reason" maxlength="140" rows="2" placeholder="e.g. Dish unavailable, equipment issue or canteen closure" required></textarea></label>');
  }
  if (action === "delay") {
    fields = await ask("Post a delay", "Add a new estimate to the student’s order.", "Post delay",
      '<label>Ready in minutes<input type="number" name="minutes" min="5" max="60" value="10" required></label>');
  }
  if (action === "no-show") {
    fields = await ask("Mark uncollected?", "Use this once the pickup window and grace period have ended.", "Mark uncollected");
  }
  if (!fields) return;
  await runStaffChange((data) => updateOrder(data, number, status, action, fields));
}

async function runStaffChange(update) {
  try {
    const message = await changeState((data) => {
      if (!staffUnlocked) fail("Unlock the Staff desk first.");
      return update(data);
    });
    if (message) showNotice(message);
    return true;
  } catch (error) {
    showNotice(error.message, true);
    return false;
  } finally {
    renderPage();
  }
}


// 4. Menu management and daily reporting
function renderInventory() {
  $("inventory-list").innerHTML = state.menu.filter((item) => !item.archived).map((item) => `
    <article class="inventory-item">
      <div><h3>${escapeHtml(item.name)}</h3>
        <p>${escapeHtml(item.category)} · ${item.dietType === "nonveg" ? "Non-veg" : item.dietType === "veg" ? "Veg" : "Type unassigned"} · ${money(item.price)} · ${item.stock} left</p>
        <p><span class="badge ${!item.available || !item.stock ? "alert" : ""}">${!item.available ? "Unavailable" : item.stock ? "Available" : "Sold out"}</span></p>
      </div>
      <div class="button-row">
        <button class="button outline" data-action="edit-dish" data-id="${item.id}">Edit</button>
        <button class="button outline" data-action="toggle-dish" data-id="${item.id}">${item.available ? "Pause dish" : "Enable dish"}</button>
        <button class="text-button danger" data-action="remove-dish" data-id="${item.id}">Remove</button>
      </div>
    </article>`).join("") || emptyState("Add a dish to get started.");
}

function editDish(id) {
  const item = getMenuItem(id);
  if (!item || item.archived) return;
  const form = $("menu-form");
  for (const field of ["id", "name", "description", "category", "price", "stock", "diet", "dietType"]) {
    form.elements[field].value = item[field] || "";
  }
  form.elements.stock.value = item.stock;
  form.elements.photo.value = "";
  form.dataset.originalStock = item.stock;
  form.elements.available.checked = item.available;
  form.dataset.originalAvailability = item.available;
  $("menu-form-title").textContent = "Edit dish";
  $("cancel-edit").hidden = false;
  form.elements.name.focus();
}

function resetMenuForm() {
  const form = $("menu-form");
  form.reset();
  form.elements.id.value = "";
  $("menu-form-title").textContent = "Add a dish";
  $("cancel-edit").hidden = true;
}

async function resizeDishPhoto(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
    fail("Choose a JPEG, PNG or WebP photo up to 5 MB.");
  }
  const photo = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 640 / Math.max(photo.width, photo.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(photo.width * scale));
    canvas.height = Math.max(1, Math.round(photo.height * scale));
    canvas.getContext("2d").drawImage(photo, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", 0.8);
  } finally {
    photo.close();
  }
}

$("menu-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = new FormData(form);
  const id = fields.get("id");
  const originalStock = Number(form.dataset.originalStock);
  const originalAvailability = form.dataset.originalAvailability === "true";
  const values = {
    name: fields.get("name").trim(), description: fields.get("description").trim(),
    category: fields.get("category"), price: Number(fields.get("price")),
    stock: Number(fields.get("stock")), diet: fields.get("diet").trim(), dietType: fields.get("dietType"),
    available: fields.has("available")
  };
  const photo = fields.get("photo");
  if (photo.size) {
    try {
      values.photo = await resizeDishPhoto(photo);
    } catch (error) {
      showNotice(error instanceof DOMException ? "This photo couldn’t be opened." : error.message, true);
      return;
    }
  }
  const saved = await runStaffChange((data) => {
    if (!values.name || !values.description) fail("Enter a dish name and description.");
    if (!Number.isInteger(values.price) || values.price < 1 || values.price > 9999) fail("Enter a valid whole-rupee price.");
    if (!Number.isInteger(values.stock) || values.stock < 0 || values.stock > 999) fail("Enter stock between 0 and 999.");
    if (!["veg", "nonveg"].includes(values.dietType)) fail("Choose whether the dish is veg or non-veg.");
    if (data.menu.some((item) => item.id !== id && !item.archived && item.name.toLowerCase() === values.name.toLowerCase())) {
      fail("A dish with that name already exists.");
    }

    if (id) {
      const item = getMenuItem(id, data);
      if (!item || item.archived) fail("This dish was removed in another view.");
      if (item.stock !== originalStock && values.stock !== originalStock) {
        fail("Stock changed while the form was open. Reopen the dish to see the latest stock.");
      }
      if (values.stock === originalStock) values.stock = item.stock;
      if (values.available === originalAvailability) values.available = item.available;
      Object.assign(item, values);
      return "Dish updated.";
    }
    data.menu.push({ id: newId(), ...values });
    return "Dish added.";
  });
  if (saved) resetMenuForm();
});

function totalsByDish(orders) {
  const counts = new Map();
  for (const order of orders) {
    for (const line of order.lines) {
      const entry = counts.get(line.id) || { name: line.name, portions: 0, cancelled: 0 };
      entry.portions += line.quantity;
      if (["Cancelled", "Expired"].includes(order.status)) entry.cancelled += line.quantity;
      counts.set(line.id, entry);
    }
  }
  return counts;
}

function renderInsights() {
  const date = $("insight-date").value;
  const orders = state.orders.filter((order) => dateKey(order.placedAt) === date);
  const logs = state.logs[date] || {};
  const stats = [
    [orders.length, "Orders placed"],
    [orders.filter((order) => order.status === "Completed").length, "Completed"],
    [orders.filter((order) => ["Cancelled", "Expired"].includes(order.status)).length, "Cancelled or expired"],
    [orders.filter((order) => order.status === "Uncollected").length, "Uncollected"]
  ];
  $("insight-totals").innerHTML = stats.map(([value, label]) => `<div class="panel"><strong>${value}</strong>${label}</div>`).join("");

  const weekday = new Date(date + "T12:00:00").getDay();
  const history = state.orders.filter((order) =>
    new Date(order.placedAt).getDay() === weekday && dateKey(order.placedAt) < date
  );
  const historyDays = new Set(history.map((order) => dateKey(order.placedAt))).size;
  const pastCounts = totalsByDish(history);
  const dailyCounts = totalsByDish(orders);
  $("demand-note").textContent = historyDays
    ? `Estimates average recorded portions over ${historyDays} earlier matching weekday${historyDays === 1 ? "" : "s"}. Cancelled and expired portions are excluded.`
    : "Demand estimates appear when a previous matching weekday has recorded orders.";
  const ids = new Set([...dailyCounts.keys(), ...pastCounts.keys(), ...Object.keys(logs)]);
  const list = [...ids].sort((a, b) => (dailyCounts.get(b)?.portions || 0) - (dailyCounts.get(a)?.portions || 0));
  const rows = list.map((id) => {
    const today = dailyCounts.get(id);
    const historical = pastCounts.get(id);
    const log = logs[id];
    const name = getMenuItem(id)?.name || today?.name || historical?.name || log?.name;
    const estimate = historyDays ? Math.round(((historical?.portions || 0) - (historical?.cancelled || 0)) / historyDays) : "—";
    return `<tr><th scope="row">${escapeHtml(name)}</th><td>${today?.portions || 0}</td>
      <td>${today?.cancelled || 0}</td><td>${estimate}</td>
      <td>${log?.made ?? "—"}</td><td>${log?.served ?? "—"}</td><td>${log?.discarded ?? "—"}</td></tr>`;
  }).join("");
  $("demand-table").innerHTML = rows
    ? `<table><thead><tr><th>Dish</th><th>Ordered</th><th>Cancelled or expired</th><th>Estimate</th><th>Made</th><th>Served</th><th>Discarded</th></tr></thead><tbody>${rows}</tbody></table>`
    : '<p class="batch">There are no orders or waste entries for this date.</p>';

  const select = $("waste-dish");
  const previous = select.value;
  select.innerHTML = '<option value="">Choose a dish</option>' + state.menu.map((item) =>
    `<option value="${item.id}">${escapeHtml(item.name)}${item.archived ? " (removed)" : ""}</option>`
  ).join("");
  select.value = previous;
}

const wasteForm = $("waste-form");

function showWasteBalance() {
  const inputs = ["made", "served", "discarded"].map((field) => wasteForm.elements[field].value);
  if (inputs.some((value) => value === "")) {
    $("waste-balance").textContent = "Enter counts to see portions still unaccounted for.";
    return;
  }
  const [made, served, discarded] = inputs.map(Number);
  const balance = made - served - discarded;
  $("waste-balance").textContent = balance < 0
    ? "Served and discarded portions together exceed the number made."
    : `Portions still unaccounted for: ${balance}.`;
}

function loadWasteFields() {
  const saved = state.logs[$("insight-date").value]?.[$("waste-dish").value];
  for (const field of ["made", "served", "discarded"]) wasteForm.elements[field].value = saved?.[field] ?? "";
  showWasteBalance();
}

wasteForm.addEventListener("input", showWasteBalance);
$("waste-dish").addEventListener("change", loadWasteFields);
$("insight-date").addEventListener("change", () => {
  if (!$("insight-date").value) $("insight-date").value = dateKey(Date.now());
  renderInsights();
  loadWasteFields();
});
wasteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = new FormData(wasteForm);
  const date = $("insight-date").value;
  const id = fields.get("item");
  const [made, served, discarded] = ["made", "served", "discarded"].map((field) => Number(fields.get(field)));
  await runStaffChange((data) => {
    const item = getMenuItem(id, data);
    if (!item || !date || date > dateKey(Date.now())) fail("Choose a dish and a date up to today.");
    if ([made, served, discarded].some((count) => !Number.isInteger(count) || count < 0 || count > 9999)) {
      fail("Enter whole numbers between 0 and 9,999.");
    }
    if (served + discarded > made) fail("Served plus discarded can’t exceed portions made.");
    if (!data.logs[date]) data.logs[date] = {};
    data.logs[date][id] = { name: item.name, made, served, discarded };
    return "Prep and waste counts saved.";
  });
});

// 5. Wallet, sales reporting, and feedback
function renderWallet() {
  const phone = draft.phone;
  $("wallet-balance").textContent = money(walletBalance(state, phone));
  $("wallet-profile").textContent = phone ? "Phone ending in " + phone.slice(-4) : "Use the same fictional phone number at checkout.";
  const credits = state.walletCredits.filter((credit) => credit.phone === phone).slice().reverse();
  $("wallet-history").innerHTML = credits.map((credit) => {
    const expired = credit.expiresAt <= Date.now();
    const status = expired ? "Expired" : credit.remaining ? "Available" : "Used";
    return `<article class="order-card">
      <div class="order-head"><h3>Cancellation credit · Q-${credit.orderNumber}</h3><span class="badge ${expired ? "alert" : ""}">${status}</span></div>
      <p>${money(credit.value)} credited on ${dateKey(credit.createdAt)} · Expires ${dateKey(credit.expiresAt)} at ${clock(credit.expiresAt)}</p>
      <p>${money(expired ? 0 : credit.remaining)} remaining</p>
    </article>`;
  }).join("") || emptyState("Your cancellation credits will appear here.");
}

function dailyTransactions() {
  return state.transactions.filter((entry) => dateKey(entry.at) === $("sales-date").value);
}

function salesSummary(entries) {
  const amount = (kind) => entries.filter((entry) => entry.kind === kind).reduce((sum, entry) => sum + entry.amount, 0);
  const online = amount("Simulated UPI payment");
  const counter = amount("Counter payment");
  const refunds = amount("Simulated UPI refund") + amount("Counter refund");
  return [
    ["Simulated UPI collected", online], ["Counter collected", counter], ["Refunds", refunds],
    ["Net collections", online + counter - refunds], ["Wallet credits issued", amount("Wallet credit issued")],
    ["Wallet used", amount("Wallet used")], ["Wallet restored", amount("Wallet restored")]
  ];
}

function renderSales() {
  const entries = dailyTransactions();
  $("sales-totals").innerHTML = salesSummary(entries).map(([label, value]) =>
    `<div class="panel"><strong>${money(value)}</strong>${label}</div>`
  ).join("");
  $("download-sales").disabled = entries.length === 0;
  $("sales-table").innerHTML = entries.length
    ? `<table><thead><tr><th>Time</th><th>Order</th><th>Transaction</th><th>Amount</th></tr></thead><tbody>
      ${entries.map((entry) => `<tr><td>${clock(entry.at)}</td><td>Q-${entry.number}</td><td>${entry.kind}</td><td>${money(entry.amount)}</td></tr>`).join("")}
    </tbody></table>`
    : '<p class="batch">No transactions for this date.</p>';
}

$("sales-date").addEventListener("change", renderSales);
$("download-sales").addEventListener("click", () => {
  if (!staffUnlocked) return;
  const entries = dailyTransactions();
  const csv = ["Date,Time,Order,Transaction,Amount (INR)", ...entries.map((entry) =>
    [dateKey(entry.at), clock(entry.at), "Q-" + entry.number, entry.kind, entry.amount].join(",")
  )];
  csv.push("", "Summary,Amount (INR)", ...salesSummary(entries).map(([label, value]) => [label, value].join(",")));
  const url = URL.createObjectURL(new Blob([csv.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "queueless-sales-" + $("sales-date").value + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

function renderFeedbackInbox() {
  $("staff-feedback").innerHTML = state.messages.slice().reverse().map((entry) =>
    `<article class="order-card">
      <div class="order-head"><h3>${entry.kind}${entry.rating ? " · " + entry.rating + "/5" : ""}</h3><span>${dateKey(entry.at)}</span></div>
      ${entry.order ? `<p>Order ${escapeHtml(entry.order)}</p>` : ""}
      ${entry.message ? `<p>${escapeHtml(entry.message)}</p>` : ""}
    </article>`
  ).join("") || emptyState("Feedback and complaints will appear here.");
}

async function saveFeedback(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector("button");
  const fields = new FormData(form);
  const kind = form.dataset.kind;
  const message = fields.get("message").trim();
  const order = (fields.get("order") || "").trim().toUpperCase();
  const rating = Number(fields.get("rating"));
  if (kind === "Complaint" && !message) return showNotice("Describe the problem before submitting.", true);
  if (kind === "Feedback" && (rating < 1 || rating > 5)) return showNotice("Choose an overall rating.", true);
  if (order && !/^Q-[0-9]+$/.test(order)) return showNotice("Enter an order number like Q-104.", true);
  submit.disabled = true;
  try {
    await changeState((data) => data.messages.push({ kind, rating, order, message, at: Date.now() }));
    form.reset();
    showNotice(kind + " saved for the canteen staff in this browser.");
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    submit.disabled = false;
  }
}

$("feedback-form").addEventListener("submit", saveFeedback);
$("complaint-form").addEventListener("submit", saveFeedback);

// 6. Navigation and shared page events
let staffUnlocked = false;
try {
  staffUnlocked = sessionStorage.getItem(STAFF_SESSION_KEY) === "unlocked";
} catch {
  // The desk can still be unlocked until refresh if session storage is disabled.
}

function setStaffAccess(unlocked) {
  staffUnlocked = unlocked;
  try {
    if (unlocked) sessionStorage.setItem(STAFF_SESSION_KEY, "unlocked");
    else sessionStorage.removeItem(STAFF_SESSION_KEY);
  } catch {
    // Keep the new access state in memory for this page.
  }
  renderPage();
}

function currentView() {
  const fragment = location.hash.slice(1);
  if (fragment === "browse") return "menu";
  return ["menu", "cart", "orders", "wallet", "feedback", "staff", "board"].includes(fragment) ? fragment : "home";
}

function renderPage() {
  const view = currentView();
  document.querySelectorAll(".view").forEach((section) => {
    section.hidden = section.id !== "view-" + view;
  });
  document.querySelectorAll("[data-view]").forEach((link) => {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  $("staff-access").hidden = staffUnlocked;
  $("staff-actions").hidden = !staffUnlocked;
  $("staff-nav").hidden = !staffUnlocked;
  document.querySelectorAll(".staff-panel").forEach((section) => {
    section.hidden = !staffUnlocked || section.id !== "panel-" + staffPanel;
  });
  document.querySelectorAll("[data-panel]").forEach((button) => {
    if (button.dataset.panel === staffPanel) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  });

  $("cart-count").textContent = draft.lines.reduce((sum, line) => sum + line.quantity, 0);
  if (view === "home") renderHome();
  if (view === "menu") renderMenu();
  if (view === "cart") renderCart();
  if (view === "orders") renderStudentOrders();
  if (view === "wallet") renderWallet();
  if (view === "board") renderBoard();
  if (view === "staff" && staffUnlocked) {
    $("toggle-orders").textContent = state.paused ? "Resume new orders" : "Pause new orders";
    if (staffPanel === "queue") {
      renderStaffQueue();
      renderBatchPrep();
    }
    if (staffPanel === "inventory") renderInventory();
    if (staffPanel === "insights") renderInsights();
    if (staffPanel === "sales") renderSales();
    if (staffPanel === "feedback") renderFeedbackInbox();
  }
  const saved = state.updatedAt ? `Last saved in this browser at ${clock(state.updatedAt)}.` : "Order updates will appear here.";
  $("sync-state").textContent = storageProblem ? "Browser storage is unavailable. Check storage before placing orders." : saved;
}

function route() {
  renderPage();
  window.scrollTo(0, 0);
  refreshExpiredOrders();
}

let sweepingOrders = false;
async function refreshExpiredOrders() {
  if (sweepingOrders || !state.orders.some((order) => isOverdueCounterOrder(order, Date.now()))) return;
  sweepingOrders = true;
  try {
    // changeState expires old counter bookings while holding the browser lock.
    await changeState(() => {});
    renderPage();
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    sweepingOrders = false;
  }
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action], button[data-panel]");
  if (!button) return;
  if (!staffUnlocked && button.closest("#view-staff")) return;
  if (button.dataset.panel) {
    staffPanel = button.dataset.panel;
    renderPage();
    if (staffPanel === "insights") loadWasteFields();
    return;
  }

  const { action, id } = button.dataset;
  if (action === "category") {
    selectedCategory = button.dataset.category;
    renderMenu();
    document.querySelector('[data-category="' + selectedCategory + '"]').focus();
  }
  if (action === "add" || action === "subtract") changeQuantity(id, action === "add" ? 1 : -1);
  if (action === "remove") {
    draft.lines = draft.lines.filter((line) => line.id !== id);
    cartChanged();
  }
  if (action === "update-price") {
    const item = getMenuItem(id);
    const line = draft.lines.find((entry) => entry.id === id);
    if (item && line) {
      line.price = item.price;
      cartChanged();
    }
  }
  if (action === "clear-cart" && await ask("Clear your cart?", "This removes all items from your current order.", "Clear cart")) {
    draft.lines = [];
    cartChanged();
  }
  if (action === "toggle-orders") {
    await runStaffChange((data) => {
      data.paused = !data.paused;
      return data.paused ? "New orders paused. Existing orders can still be processed." : "New orders resumed.";
    });
  }
  if (action === "student-cancel") await studentCancel(Number(button.dataset.number));
  else if (button.dataset.number) await staffOrderAction(button);
  if (action === "edit-dish") editDish(id);
  if (action === "reset-menu") resetMenuForm();
  if (action === "toggle-dish" || action === "remove-dish") {
    if (action === "remove-dish" && !await ask("Remove this dish?", "The dish will leave the menu. Past orders will keep its details.", "Remove dish")) return;
    await runStaffChange((data) => {
      const item = getMenuItem(id, data);
      if (!item || item.archived) fail("This dish has already been removed.");
      if (action === "remove-dish") {
        item.archived = true;
        item.available = false;
        return "Dish removed.";
      }
      item.available = !item.available;
      return item.available ? "Dish enabled. Add stock if it is sold out." : "Dish paused for new orders.";
    });
  }
});

$("staff-access").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("staff-password");
  if (input.value !== STAFF_PASSWORD) {
    input.setAttribute("aria-invalid", "true");
    $("staff-access-feedback").textContent = "Incorrect password. Try again.";
    input.select();
    return;
  }
  event.currentTarget.reset();
  input.removeAttribute("aria-invalid");
  $("staff-access-feedback").textContent = "";
  setStaffAccess(true);
  $("staff-title").focus();
});
$("staff-password").addEventListener("input", (event) => {
  event.target.removeAttribute("aria-invalid");
  $("staff-access-feedback").textContent = "";
});
$("staff-lock").addEventListener("click", () => {
  staffPanel = "queue";
  resetMenuForm();
  setStaffAccess(false);
  $("staff-password").focus();
});

$("search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  selectedCategory = "All items";
  $("diet-filter").value = "all";
  if (currentView() === "menu") renderMenu();
  else location.hash = "menu";
});
$("menu-search").addEventListener("input", () => {
  if (currentView() === "menu") renderMenu();
});
$("diet-filter").addEventListener("change", renderMenu);
$("petal-toggle").addEventListener("click", () => {
  const paused = $("petals").classList.toggle("paused");
  $("petal-toggle").textContent = paused ? "Play falling petals" : "Pause falling petals";
});
$("queue-filter").addEventListener("change", renderStaffQueue);
function loadCartFields() {
  if (document.activeElement !== $("student-name")) $("student-name").value = draft.student;
  if (document.activeElement !== $("student-phone")) $("student-phone").value = draft.phone;
  $("checkout-form").elements.method.value = draft.method;
  $("apply-wallet").checked = draft.useWallet;
  $("pickup-slot").value = String(draft.slotAt || "");
}

$("student-name").addEventListener("input", (event) => {
  draft.student = event.target.value;
  saveCart();
});
$("student-phone").addEventListener("input", (event) => {
  draft.phone = event.target.value.replace(/\D/g, "").slice(0, 10);
  event.target.value = draft.phone;
  if ($("apply-wallet").checked) {
    $("apply-wallet").checked = false;
    draft.useWallet = false;
  }
  draft.requestId = newId();
  saveCart();
  renderPayment();
});
$("checkout-form").addEventListener("change", (event) => {
  if (event.target.name !== "method" && event.target.id !== "apply-wallet") return;
  draft.method = event.currentTarget.elements.method.value;
  draft.useWallet = $("apply-wallet").checked;
  draft.requestId = newId();
  $("checkout-feedback").textContent = "";
  saveCart();
  renderPayment();
});
$("pickup-slot").addEventListener("change", (event) => {
  draft.slotAt = Number(event.target.value);
  saveCart();
});
$("capacity-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const capacity = Number($("slot-capacity").value);
  await runStaffChange((data) => {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) fail("Choose between 1 and 30 orders per window.");
    data.capacity = capacity;
    return "Pickup capacity saved for new orders.";
  });
});

window.addEventListener("hashchange", route);
const THEME_KEY = "queueless-campus-theme";
function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("theme-toggle").textContent = dark ? "Light mode" : "Dark mode";
}

$("theme-toggle").addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // The theme remains available in this tab.
  }
});

window.addEventListener("storage", (event) => {
  if (event.key === STATE_KEY) {
    const prior = state.orders;
    state = upgradeState(loadSafely(STATE_KEY, initialState));
    if (["home", "menu", "cart", "orders", "wallet"].includes(currentView())) {
      const updated = state.orders.find((order) => {
        if (!belongsToStudent(order)) return false;
        const old = prior.find((entry) => entry.number === order.number);
        const becameReady = order.status === "Ready for Pickup" && old?.status !== order.status;
        const newDelay = order.message?.startsWith("Running late.") && order.message !== old?.message;
        return becameReady || newDelay;
      });
      if (updated) showNotice(updated.status === "Ready for Pickup" ? `Order ${orderNumber(updated)} is ready for pickup.` : updated.message);
    }
    renderPage();
  }
  if (event.key === CART_KEY && !placingOrder) {
    draft = { ...emptyCart(), ...loadSafely(CART_KEY, emptyCart) };
    loadCartFields();
    $("cart-count").textContent = draft.lines.reduce((sum, line) => sum + line.quantity, 0);
    if (currentView() === "cart") renderCart();
    if (currentView() === "orders") renderStudentOrders();
    if (currentView() === "wallet") renderWallet();
  }
  if (event.key === THEME_KEY) applyTheme(event.newValue);
});

try {
  applyTheme(localStorage.getItem(THEME_KEY));
} catch {
  applyTheme("light");
}
loadCartFields();
$("insight-date").value = dateKey(Date.now());
$("insight-date").max = $("insight-date").value;
$("sales-date").value = dateKey(Date.now());
route();
if (storageProblem) showNotice("Saved data couldn’t be read. The standard menu is available.", true);

setInterval(() => {
  refreshExpiredOrders();
  if (currentView() === "cart") {
    renderSlots();
    renderPayment();
  }
  if (currentView() === "wallet") renderWallet();
  if (currentView() === "staff" && staffUnlocked && staffPanel === "queue" && !$("action-dialog").open) {
    const active = document.activeElement;
    if (!active.matches("button, input, select")) renderStaffQueue();
  }
}, 15_000);
