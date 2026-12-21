# BRIMCO. — Premium Caps for Every Fit

A premium cap shop website with a built-in storefront — 12+ styles (dad hats, snapbacks, 5-panel, truckers & fitted caps) priced in PHP, with shopping bag, sale/new badges, ratings, and a Brimco Club newsletter section.

## Screenshots

| Hero | Shop grid | Brimco Club |
| --- | --- | --- |
| ![Hero](images/hero.jpeg) | ![Shop](images/shop.jpeg) | ![Club](images/club.jpeg) |

## Features

- 👤 **Customer accounts** — create an account / sign in from the header, checkout requires sign-in, and every order is saved to your account
- 🧾 **My orders** — customers see their order history with live status (Pending → Confirmed → Shipped → Delivered)
- 🛠️ **Admin dashboard** (`admin.html`) — separate staff login with role-based access
  - Sales monitoring: total revenue, order count, average order value, customers, "needs action" queue
  - 7-day sales chart and payment mix (COD / GCash / Maya)
  - Sales records: searchable & filterable orders table, order detail view, status updates, CSV export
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

> ⚠️ **Demo data layer:** accounts, sessions and orders are stored in this browser's `localStorage` (`js/store.js`) so the whole system works on static hosting. For a real production store, move auth, orders and payments to a backend such as Supabase or Firebase.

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
│                       # store.js (accounts + orders data layer),
│                       # account.js (customer auth), admin.js (dashboard)
├── promo/              # Promo videos + HTML promo pages
└── images/             # Screenshots used in this README
```
