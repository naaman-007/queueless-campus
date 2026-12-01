<div align="center">
  <img src="assets/winter-logo.webp" width="88" height="88" alt="QueueLess Campus chai logo">
  <h1>QueueLess Campus</h1>
  <p><strong>Order before the break. Pick up when it’s ready.</strong></p>
  <p>A winter-themed campus canteen built with HTML, CSS, and vanilla JavaScript.</p>
  <p><a href="#see-it-in-action">Walkthrough</a> · <a href="#run-locally">Run locally</a> · <a href="#how-it-works">How it works</a> · <a href="#edge-cases-to-try">Edge cases</a></p>
</div>
<p><strong><a href="https://naaman-007.github.io/queueless-campus/">Open the live website</a></strong></p>

## See it in action

![Animated walkthrough showing the winter menu, cart and pickup slot, staff marking an order ready, the public pickup board, and verified collection](assets/queue-walkthrough.gif)

## The problem

A short college break can disappear in the queue. QueueLess Campus lets students order ahead, gives the kitchen a count of portions due in each pickup window, and records how much food was made, served, or discarded.

| Who uses it | What they can do |
| --- | --- |
| **Student** | Browse the winter collection, search dishes, check availability, pick a time, and follow their order. |
| **Canteen staff** | Open the password-gated Staff desk, manage stock and pickup capacity, group portions for prep, post delays, and verify pickup codes. |
| **Canteen manager** | Review daily orders and same-weekday demand estimates. Log portions made, served, and discarded, including walk-ins. |
| **Pickup counter** | Display ready order numbers on a public board. The board displays order numbers only. |

## Run locally

1. Download or clone the repository and keep `index.html`, `style.css`, `app.js`, and the `assets/` folder together.
2. Open `index.html` in Chrome. The project runs directly in the browser with the included images.
3. Open the same address in a second tab. Place an order in one tab, then open **Staff desk** in the other. Use the project passcode set in [`app.js`](app.js#L8).
4. Accept the order, start preparing it, and mark it ready. Use the student’s pickup code to complete the handover, then refresh to check that the order was saved.

> The Staff desk passcode lives in the browser source. Use a passcode dedicated to this project. A live canteen would need server-side authentication and a shared database for orders across devices.

## How it works

~~~mermaid
flowchart LR
    P[Placed] --> A[Accepted]
    A --> K[Preparing]
    K --> R[Ready for Pickup]
    R -->|Code verified| C[Completed]
    R -->|Grace period ends| U[Uncollected]
~~~

- **Checkout.** `createOrder()` rechecks the requested quantities, current price, and pickup window, then reserves stock and issues a pickup code. A retry of the same checkout request returns the saved order.
- **Staff actions.** `updateOrder()` checks that the order still has the expected status before moving it forward. Staff can also cancel with a visible reason. Cancellations before prep release stock and pickup capacity.
- **Browser storage.** `localStorage` holds menu, cart, and order data across refreshes and updates other tabs opened to the same site in the same browser. `sessionStorage` remembers the desk unlock for the current tab. The app uses browser locks where available to coordinate concurrent updates.
- **Winter design.** The canteen photos are bundled in `assets/`. CSS draws and animates the falling petals. The footer has a pause control, and the animation respects the browser’s reduced-motion setting.

## Edge cases to try

| Try this | Expected result |
| --- | --- |
| Add a dish, then pause it in the Staff desk. | Checkout flags the dish and keeps the cart open. |
| Change a dish’s price with the item already in the cart. | The student sees the updated price and can accept it before placing the order. |
| Set capacity to one order per window, then book a window. | The booked window shows **Full** for the next order. |
| Click **Place order** twice quickly. | A single order is saved, and stock is reserved once. |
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
├── assets/
│   ├── *.webp                 Logo, hero, and food photos
│   └── queue-walkthrough.gif  Animated project walkthrough
└── README.md
~~~

## GitHub Pages

To host the site, put `index.html` in the repository root. In the repository’s **Settings → Pages**, choose **Deploy from a branch**, select `main` and `/(root)`, then save. The Pages settings show the site URL after deployment. [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
