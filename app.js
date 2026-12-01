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
const CLOSED = ["Completed", "Cancelled", "Uncollected"];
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

function newId() {
  return globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now();
}

function snapshot(item, quantity) {
  return { id: item.id, name: item.name, price: item.price, quantity };
}

function menuItem([id, name, category, price, stock, description, diet]) {
  return { id, name, category, price, stock, description, diet, available: true, image: id };
}

// Add the seasonal dishes once, including for browsers with saved orders and stock.
function addWinterDishes(data) {
  if (data.winterMenuAdded) return data;
  const newDishes = WINTER_FOOD.map(menuItem).filter((dish) => !data.menu.some((item) => item.id === dish.id));
  return { ...data, menu: [...newDishes, ...data.menu], winterMenuAdded: true };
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
  return { requestId: newId(), student: "", lines: [] };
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

let state = addWinterDishes(loadSafely(STATE_KEY, initialState));
let draft = loadSafely(CART_KEY, emptyCart);
let selectedCategory = "Winter picks";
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
    const latest = addWinterDishes(load(STATE_KEY, () => state));
    const next = structuredClone(latest);
    try {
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
function renderMenu() {
  const search = $("menu-search").value.trim().toLowerCase();
  const isWinterCollection = selectedCategory === "Winter picks";
  $("browse-title").textContent = isWinterCollection ? "The winter collection" : "Browse the menu";
  $("categories").innerHTML = CATEGORIES.map((category) => `
    <button type="button" data-action="category" data-category="${category}"
      aria-pressed="${category === selectedCategory}">${category}</button>`).join("");

  const items = state.menu.filter((item) => {
    const matchesCategory = isWinterCollection ? WINTER_PICKS.includes(item.id) : item.category === selectedCategory;
    return !item.archived && (selectedCategory === "All items" || matchesCategory) && item.name.toLowerCase().includes(search);
  });
  $("menu-grid").innerHTML = items.map((item) => {
    const available = item.available && item.stock > 0;
    const label = !item.available ? "Unavailable" : !item.stock ? "Sold out" : item.stock <= 4 ? `${item.stock} left` : item.category;
    const badgeClass = !available ? "alert" : item.stock <= 4 ? "warm" : "light";
    const photo = item.image
      ? `<img src="assets/${escapeHtml(item.image)}.webp" alt="" width="512" height="512" loading="lazy">`
      : `<span class="dish-placeholder">${escapeHtml(item.category)}</span>`;
    return `<article class="dish">
      <div class="dish-photo">${photo}<span class="badge ${badgeClass}">${escapeHtml(label)}</span></div>
      <div class="dish-body">
        <h3>${escapeHtml(item.name)}</h3>
        <p>${escapeHtml(item.description)}</p>
        ${item.diet ? `<p class="food-label">${escapeHtml(item.diet)}</p>` : ""}
        <div class="dish-foot">
          <strong>${money(item.price)}</strong>
          <button class="button outline" type="button" data-action="add" data-id="${item.id}"
            aria-label="Add ${escapeHtml(item.name)}" ${!available || state.paused ? "disabled" : ""}>+ Add</button>
        </div>
      </div>
    </article>`;
  }).join("") || emptyState("No dishes match your search.");

  $("canteen-status").textContent = state.paused ? "New orders paused" : "Taking pre-orders";
  $("canteen-status").toggleAttribute("data-paused", state.paused);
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
  $("cart-total").textContent = money(total(draft.lines));
  $("place-order").disabled = count === 0 || state.paused || placingOrder;
  $("place-order").textContent = state.paused ? "Ordering paused" : placingOrder ? "Placing order…" : "Place order";
  $("cart-items").innerHTML = draft.lines.map((line) => {
    const item = getMenuItem(line.id);
    const issue = itemIssue(line, item);
    const canUpdatePrice = item && item.price !== line.price && item.available && !item.archived && item.stock >= line.quantity;
    return `<div class="cart-line">
      <div><strong>${escapeHtml(line.name)}</strong>
        <small>${money(line.price)} each</small>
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
  if (!slots().includes(request.slotAt)) fail("That pickup window has passed or is unavailable. Choose another one.");
  if (!openSpots(data, request.slotAt)) fail("That window just filled up. Choose another pickup window.");

  for (const line of request.lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) fail("Use a whole number greater than zero for each quantity.");
    const issue = itemIssue(line, getMenuItem(line.id, data));
    if (issue) fail(`${line.name}: ${issue}. Review your cart before ordering.`);
  }

  for (const line of request.lines) getMenuItem(line.id, data).stock -= line.quantity;
  const order = {
    ...request, number: data.nextNumber++, code: nextCode(data),
    placedAt: Date.now(), status: "Placed"
  };
  data.orders.push(order);
  return order;
}

$("checkout-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (placingOrder) return;
  placingOrder = true;
  $("checkout-feedback").textContent = "";
  const request = {
    requestId: draft.requestId, student: $("student-name").value.trim(),
    slotAt: Number($("pickup-slot").value), lines: structuredClone(draft.lines)
  };
  renderCart();
  try {
    const order = await changeState((data) => createOrder(data, request));
    draft = { ...emptyCart(), student: request.student };
    saveCart();
    $("pickup-slot").value = "";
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


// 3. Student tracking, staff queue, and pickup
function statusBadge(status) {
  const style = ["Cancelled", "Uncollected"].includes(status) ? "alert" : status === "Preparing" ? "warm" : "";
  return `<span class="badge ${style}">${status}</span>`;
}

function summaryLines(lines) {
  return lines.map((line) => `${line.quantity} × ${escapeHtml(line.name)}`).join(" · ");
}

function renderStudentOrders() {
  const orders = state.orders.filter((order) => !order.sample).slice().reverse();
  $("student-orders").innerHTML = orders.map((order) => {
    const step = STEPS.indexOf(order.status);
    const progress = step < 0 ? "" : `<ol class="progress" aria-label="Order progress">
      ${STEPS.map((label, index) => `<li ${index <= step ? 'class="done"' : ""} ${index === step ? 'aria-current="step"' : ""}>${label}</li>`).join("")}
      </ol>`;
    const message = order.message ? `<p><strong>Staff note</strong> · ${escapeHtml(order.message)}</p>` : "";
    const pickup = `<p>Pickup code <strong class="pickup-code">${order.code}</strong></p>`;
    return `<article class="order-card">
      <div class="order-head"><h2>Order ${orderNumber(order)}</h2>${statusBadge(order.status)}</div>
      <p>${fullSlot(order.slotAt)} · ${money(total(order.lines))}</p>
      <p>${summaryLines(order.lines)}</p>
      ${progress}${pickup}${message}
    </article>`;
  }).join("") || emptyState('Your orders will appear here after checkout.');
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
      controls = orderButton(order, "advance", ORDER_BUTTONS[order.status], "primary");
      if (order.status === "Ready for Pickup") {
        controls += orderButton(order, "assisted-pickup", "Can’t show code");
        if (!waitingForGrace) controls += orderButton(order, "no-show", "Mark uncollected");
      } else {
        controls += orderButton(order, "delay", "Post delay");
      }
      controls += orderButton(order, "cancel-order", "Cancel order", "outline danger");
    }
    const pickup = isActive(order) ? `<p>Pickup code <strong>${order.code}</strong></p>` : "";
    const message = order.message ? `<p>${escapeHtml(order.message)}</p>` : "";
    return `<article class="order-card">
      <div class="order-head"><h3>${orderNumber(order)} · ${escapeHtml(order.student)}</h3>${statusBadge(order.status)}</div>
      <p>${fullSlot(order.slotAt)} · ${money(total(order.lines))}</p>
      <p>${summaryLines(order.lines)}</p>
      ${pickup}${message}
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
  if (!order || order.status !== expected || !isActive(order)) {
    fail("This order has already changed. Check its current status before trying again.");
  }

  if (action === "advance") {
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
    if (expected === "Placed" || expected === "Accepted") {
      for (const line of order.lines) getMenuItem(line.id, data).stock += line.quantity;
      order.releasedCapacity = true;
    }
    order.status = "Cancelled";
    order.message = reason;
    return "Order cancelled.";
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
  if (action === "advance" && status === "Ready for Pickup") {
    fields = await ask("Verify pickup", `Enter the code the student shows for ${orderNumber(order)}.`, "Complete order",
      '<label>Pickup code<input name="code" maxlength="4" minlength="4" autocomplete="off" required></label>');
  }
  if (action === "assisted-pickup") {
    fields = await ask("Staff-assisted pickup", "Verify the student in person. Ask them to give you both their order number and display name.", "Complete order",
      '<label>Order number<input name="number" maxlength="12" placeholder="Q-" required></label><label>Display name<input name="student" maxlength="40" required></label>');
  }
  if (action === "cancel-order") {
    fields = await ask("Cancel this order?", "The student will see your reason in their order status.", "Cancel order",
      '<label>Reason<textarea name="reason" maxlength="140" rows="2" required></textarea></label>');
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
        <p>${escapeHtml(item.category)} · ${money(item.price)} · ${item.stock} left</p>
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
  for (const field of ["id", "name", "description", "category", "price", "stock", "diet"]) {
    form.elements[field].value = item[field];
  }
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
    stock: Number(fields.get("stock")), diet: fields.get("diet").trim(),
    available: fields.has("available")
  };
  const saved = await runStaffChange((data) => {
    if (!values.name || !values.description) fail("Enter a dish name and description.");
    if (!Number.isInteger(values.price) || values.price < 1 || values.price > 9999) fail("Enter a valid whole-rupee price.");
    if (!Number.isInteger(values.stock) || values.stock < 0 || values.stock > 999) fail("Enter stock between 0 and 999.");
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
      if (order.status === "Cancelled") entry.cancelled += line.quantity;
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
    [orders.filter((order) => order.status === "Cancelled").length, "Cancelled"],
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
    ? `Estimates average recorded portions over ${historyDays} earlier matching weekday${historyDays === 1 ? "" : "s"}. Cancelled portions are excluded from estimates.`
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
    ? `<table><thead><tr><th>Dish</th><th>Ordered</th><th>Cancelled</th><th>Estimate</th><th>Made</th><th>Served</th><th>Discarded</th></tr></thead><tbody>${rows}</tbody></table>`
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


// 5. View switching and shared page events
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
  return ["orders", "staff", "board"].includes(fragment) ? fragment : "menu";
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
  if (view === "menu") {
    renderMenu();
    renderCart();
  }
  if (view === "orders") renderStudentOrders();
  if (view === "board") renderBoard();
  if (view === "staff" && staffUnlocked) {
    $("toggle-orders").textContent = state.paused ? "Resume new orders" : "Pause new orders";
    if (staffPanel === "queue") {
      renderStaffQueue();
      renderBatchPrep();
    }
    if (staffPanel === "inventory") renderInventory();
    if (staffPanel === "insights") renderInsights();
  }
  const saved = state.updatedAt ? `Last saved in this browser at ${clock(state.updatedAt)}.` : "Order updates will appear here.";
  $("sync-state").textContent = storageProblem ? "Browser storage is unavailable. Check storage before placing orders." : saved;
}

function route() {
  renderPage();
  const anchor = location.hash.slice(1);
  if (["browse", "cart"].includes(anchor)) $(anchor).scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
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
  if (button.dataset.number) await staffOrderAction(button);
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

$("menu-search").addEventListener("input", (event) => {
  if (event.target.value.trim() && selectedCategory === "Winter picks") selectedCategory = "All items";
  renderMenu();
});
$("petal-toggle").addEventListener("click", () => {
  const paused = $("petals").classList.toggle("paused");
  $("petal-toggle").textContent = paused ? "Play falling petals" : "Pause falling petals";
});
$("queue-filter").addEventListener("change", renderStaffQueue);
$("student-name").addEventListener("input", (event) => {
  draft.student = event.target.value;
  saveCart();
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
window.addEventListener("storage", (event) => {
  if (event.key === STATE_KEY) {
    const prior = state.orders;
    state = addWinterDishes(loadSafely(STATE_KEY, initialState));
    if (["menu", "orders"].includes(currentView())) {
      const updated = state.orders.find((order) => {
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
    draft = loadSafely(CART_KEY, emptyCart);
    if (document.activeElement !== $("student-name")) $("student-name").value = draft.student;
    $("pickup-slot").value = String(draft.slotAt || "");
    $("cart-count").textContent = draft.lines.reduce((sum, line) => sum + line.quantity, 0);
    if (currentView() === "menu") renderCart();
  }
});

$("student-name").value = draft.student;
$("insight-date").value = dateKey(Date.now());
$("insight-date").max = $("insight-date").value;
route();
if (storageProblem) showNotice("Saved data couldn’t be read. The standard menu is available.", true);

setInterval(() => {
  if (currentView() === "menu") renderSlots();
  if (currentView() === "staff" && staffUnlocked && staffPanel === "queue" && !$("action-dialog").open) {
    const active = document.activeElement;
    if (!active.matches("button, input, select")) renderStaffQueue();
  }
}, 30_000);
