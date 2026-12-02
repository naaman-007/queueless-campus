<div align="center">
  <img src="assets/canteen-logo.webp" width="88" height="88" alt="QueueLess Campus canteen tray logo">
  <h1>QueueLess Campus</h1>
  <p><strong>Order before the break. Pick up when it’s ready.</strong></p>
  <p>A winter-themed campus canteen built with HTML, CSS, and vanilla JavaScript.</p>
  <p><strong><a href="https://naaman-007.github.io/queueless-campus/">Open the live website</a></strong></p>
  <p><a href="#see-it-in-action">Walkthrough</a> · <a href="#run-locally">Run locally</a> · <a href="#how-it-works">How it works</a> · <a href="#edge-cases-to-try">Edge cases</a></p>
</div>
<p><strong><a href="https://naaman-007.github.io/queueless-campus/">Open the live website</a></strong></p>

## See it in action

![Animated walkthrough showing the winter homepage, UPI practice checkout, a cancellation wallet credit, staff pickup controls and sales reporting](assets/queue-walkthrough.gif)

## The problem

A short college break can disappear in the queue. QueueLess Campus lets students order ahead, gives the kitchen a count of portions due in each pickup window, and records how much food was made, served, or discarded.

| Who uses it | What they can do |
| --- | --- |
| **Student** | Search 15 dishes by name or diet, choose UPI simulation or pay at counter, view active and previous orders, use wallet credits, and submit feedback. |
| **Canteen staff** | Check in counter orders before preparation, verify pickups, cancel with a reason, upload menu photos, and review feedback. |
| **Canteen manager** | Review demand estimates, log prepared and discarded portions, and download daily sales and refund totals as a CSV. |
| **Pickup counter** | Display ready order numbers on a public board. The board displays order numbers only. |

## Run locally

1. Download or clone the repository and keep the HTML, CSS and both JavaScript files beside the `assets/` folder.
2. Open `index.html` in Chrome. The project runs directly in the browser with the included images.
3. Add an item from **Menu**, open **Cart**, enter a fictional 10-digit phone number, and pick a time. Select **Confirm simulated payment**, or book a **Pay at Counter** pickup.
4. Open the same address in a second tab. Use **Staff access** in the footer and the project passcode set in [`app.js`](app.js#L8).
5. For counter bookings, record check-in and payment first. Then accept the order, prepare it, mark it ready, and enter the student's pickup code to complete it.

> The QR contains practice instructions, and online payments and refunds are simulated. Use fictional phone numbers. The Staff desk passcode is visible in the browser source. A live canteen would need server-side authentication, shared storage, and payment verification.

## How it works

~~~mermaid
flowchart LR
    P[Placed] --> A[Accepted]
    A --> K[Preparing]
    K --> R[Ready for Pickup]
    R -->|Code verified| C[Completed]
    R -->|Grace period ends| U[Uncollected]
~~~

- **Checkout.** `createOrder()` in `app.js` validates stock, price and pickup capacity before reserving portions, recording the chosen payment, and issuing a pickup code.
- **Counter check-in.** An unpaid booking waits for staff check-in before preparation. An unchecked booking expires five minutes after its pickup window ends. The reserved portions and slot are released.
- **Cancellation.** `cancellationRoute()` in `order-rules.js` chooses the outcome. For a 6 PM pickup, a student cancelling before 5 PM gets a full simulated UPI refund even if preparation started. From 5 PM, an eligible paid cancellation credits the wallet. A staff cancellation returns funds through their original methods.
- **Wallet.** Cancellation credits last 14 days. Checkout spends the earliest-expiring credit first and preserves any unused balance.
- **Browser storage.** `localStorage` holds menu, cart, and order data across refreshes and updates other tabs opened to the same site in the same browser. `sessionStorage` remembers the desk unlock for the current tab. The app uses browser locks where available to coordinate concurrent updates.
- **Winter design.** The canteen photos are bundled in `assets/`. CSS draws and animates the falling petals. The footer has a pause control, and the animation respects the browser’s reduced-motion setting.

## Edge cases to try

| Try this | Expected result |
| --- | --- |
| Add a dish, then pause it in the Staff desk. | Checkout flags the dish and keeps the cart open. |
| Change a dish’s price with the item already in the cart. | The student sees the updated price and can accept it before placing the order. |
| Set capacity to one order per window, then book a window. | The booked window shows **Full** for the next order. |
| Click **Place order** twice quickly. | A single order is saved, and stock is reserved once. |
| Attempt a second unpaid counter booking using the same fictional phone number. | Checkout asks the student to check in for or cancel their existing booking. |
| Cancel a paid 6 PM order at 4:50 PM while it is preparing, then test a different order at 5:00 PM. | The first gets a simulated refund. The second receives a 14-day wallet credit. |
| Verify pickup using a wrong code. | The order stays ready. Staff can try again with the correct code. |
| Cancel an order before prep. | The student sees the reason, and the reserved stock and slot capacity are released. |
| Leave a ready order uncollected. | Staff can mark it **Uncollected** after the grace period. |
| Save a waste log where served plus discarded exceeds the amount made. | The form rejects the counts and keeps the entries available to correct. |

## Project files

~~~text
queueless-campus/
├── index.html                 Page structure and forms
├── style.css                  Winter theme, responsive layout, and animation
├── app.js                     Ordering and staff workflows
├── order-rules.js             Payment, check-in, cancellation, and wallet rules
├── assets/
│   ├── *.webp                 Logo, hero, and food photos
│   └── queue-walkthrough.gif  Animated project walkthrough
└── README.md
~~~
<<<<<<< HEAD
=======


>>>>>>> 573859114ea6bb588d1299eeda261e1271f479e3
