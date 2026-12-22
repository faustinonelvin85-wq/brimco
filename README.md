# BRIMCO. — Premium Caps for Every Fit

A premium cap shop website with a built-in storefront — 12+ styles (dad hats, snapbacks, 5-panel, truckers & fitted caps) priced in PHP, with shopping bag, sale/new badges, ratings, and a Brimco Club newsletter section.

## Screenshots

| Hero | Shop grid | Brimco Club |
| --- | --- | --- |
| ![Hero](images/hero.jpeg) | ![Shop](images/shop.jpeg) | ![Club](images/club.jpeg) |

## Features

- 👤 **Customer accounts** — create an account / sign in from the header, checkout requires sign-in, and every order is saved to your account
- 🔑 **Password reset & change** — "Forgot password?" sends a demo 6-digit reset code (10-min expiry), and signed-in users can change their password from the account panel
- 📧 **Email notifications** (via EmailJS) — password reset codes, order confirmations and status updates are emailed to customers. Fill in `js/email-config.js` to enable; falls back to on-screen codes when not configured
- 🗄️ **Cloud database** (via Supabase) — orders, users, stock and promos sync to the cloud, with atomic stock, Row Level Security and real Auth. Fill in `js/supabase-config.js` to enable; runs on localStorage (demo mode) until then
- 📦 **Stock management** — every product has a live stock level: storefront shows "Only X left" / "Sold out" badges, cart quantity is capped by stock, checkout decrements inventory, cancelled orders restore it, and the admin **Products & stock** view edits levels with ± steppers plus low-stock/sold-out KPIs
- 🏷️ **Promo codes** — apply codes at checkout (`BRIMCO10` 10% off, `CAP50` ₱50 off min ₱500, `FREESHIP` free shipping min ₱800); discounts are revalidated server-side (store) when the order is placed and shown to admin
- 🧾 **Order receipts** — branded printable HTML receipt you can view or download from checkout success, **My orders**, and the admin order modal
- 🧾 **My orders** — customers see their order history with live status (Pending → Confirmed → Shipped → Delivered)
- 🛠️ **Admin dashboard** (`admin.html`) — separate staff login with role-based access
  - Sales monitoring: total revenue, order count, average order value, customers, "needs action" queue
  - 7-day sales chart and payment mix (COD / GCash / Maya)
  - Sales records: searchable & filterable orders table, order detail view, status updates, CSV export (now with promo/discount columns)
  - Products & stock view: stock steppers per product, low-stock and sold-out tracking, active promo codes
  - Customers list with orders count and total spent
- 🛍️ Product grid with prices, ratings, reviews, and SALE / NEW badges
- 🧺 Shopping bag with live item count and checkout overlay
- ✉️ Brimco Club newsletter signup (10% off)
- 📱 Responsive layout (desktop, tablet, mobile)
- ✨ Scroll & motion effects (`js/motion.js`, `css/motion.css`)
- 🇵🇭 Cash on Delivery nationwide, free shipping over ₱1,500, 7-day easy exchange

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Admin (dashboard) | `admin@brimco.ph` | `admin123` |
| Customer (storefront) | `demo@brimco.ph` | `demo123` |

- Customer sign in: click **Sign in** in the site header.
- Admin dashboard: open **`admin.html`** (or the “Staff login” link in the footer).
- Sample customers and orders are seeded automatically the first time the app runs in a browser. Use **Reset demo data** in the dashboard to restore them.

> **Data layer:** without Supabase configured, accounts, sessions and orders are stored in this browser's `localStorage` (`js/store.js`) so the whole system works on static hosting. Once Supabase is configured (see below), auth, orders and stock move to the cloud with proper security — only payments remain to add for full production.

## Email setup (EmailJS)

Email notifications are powered by [EmailJS](https://www.emailjs.com) (free tier: 200 emails/month):

1. Create a free EmailJS account and connect your Gmail (**Email Services → Add New Service → Gmail → Connect Account**) — copy the **Service ID**.
2. Create three email templates (**Email Templates → Create**) — paste the template HTML from `promo/emailjs-templates/` — and copy each **Template ID**:
   - Password reset code
   - Order confirmation
   - Status update
3. Copy your **Public Key** (Account → General).
4. Fill in `js/email-config.js` (public key, service ID, 3 template IDs) and set `enabled: true`.
5. Test it from the admin dashboard (**Overview → Email notifications → Send test email**).

Until configured, everything still works: reset codes are shown on screen instead of being emailed.

## Database setup (Supabase)

Orders, accounts, stock and promos sync to a free [Supabase](https://supabase.com) database when configured:

1. Create a free Supabase project (no credit card needed).
2. **SQL Editor → New query** → paste all of `supabase-schema.sql` → **Run**.
3. **Project Settings → API** → copy the **Project URL** and **anon public key**.
4. Fill in `js/supabase-config.js` (URL, anon key) and set `enabled: true`.
5. Open the shop once — demo stock and promos are seeded to the cloud, and after that every order/account/stock change syncs automatically.

### What the schema gives you (v2)

- **Atomic orders** — `place_order()` is a single database transaction: stock check → promo revalidation → stock decrement → order insert. Two customers can never buy the last piece at the same time; the database itself rejects short-stock orders and recomputes totals server-side (prices and promos can't be faked from the browser).
- **Row Level Security** — customers can read only their own orders/profile; stock and promo writes are admin-only; the admin check (`is_admin()`) lives in the database, not in the client.
- **Supabase Auth** — signup/login use real server-side password hashing; password resets email a real recovery message (no more on-screen demo codes); the admin role comes from the `brimco_users.role` column (emails listed in `adminEmails` in `js/supabase-config.js` get it automatically).

Until configured, the shop runs in demo mode on localStorage — nothing breaks either way.

## Promo assets

The `promo/` folder contains the promo video masters and voiceovers:

| File | What it is |
| --- | --- |
| `brimco-promo-16x9.mp4` | Landscape promo (YouTube / web) |
| `brimco-promo-9x16.mp4` | Vertical promo with BGM (Reels / TikTok) |
| `brimco-promo-9x16-no-bgm.mp4` | Vertical promo, silent — ready for your own music |
| `brimco-promo-9x16-silent.mp4` | Vertical promo, fully silent |
| `promo.html` / `promo-landscape.html` | Animated HTML promo pages (source) |
| `voiceover.mp3` / `voiceover-with-music.mp3` | Voiceover audio tracks |
| `voiceover-script.txt` | Voiceover script |

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
npx serve .
```

## Structure

```
├── index.html          # Main storefront (shop + account modal)
├── admin.html          # Admin dashboard (staff login + sales monitoring)
├── assets/caps/        # Product images
├── css/                # Styles (base, layout, shop, overlays, motion, responsive, account, admin)
├── js/                 # app.js (shop), products.js, motion.js,
│                       # store.js (accounts + orders + stock + promos data layer),
│                       # receipt.js (order receipts), account.js (customer auth),
│                       # admin.js (dashboard)
├── promo/              # Promo videos + HTML promo pages
└── images/             # Screenshots used in this README
```
