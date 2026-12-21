# BRIMCO. — Premium Caps for Every Fit

A premium cap shop website with a built-in storefront — 12+ styles (dad hats, snapbacks, 5-panel, truckers & fitted caps) priced in PHP, with shopping bag, sale/new badges, ratings, and a Brimco Club newsletter section.

## Screenshots

| Hero | Shop grid | Brimco Club |
| --- | --- | --- |
| ![Hero](images/hero.jpeg) | ![Shop](images/shop.jpeg) | ![Club](images/club.jpeg) |

## Features

- 🛍️ Product grid with prices, ratings, reviews, and SALE / NEW badges
- 🧺 Shopping bag with live item count and checkout overlay
- ✉️ Brimco Club newsletter signup (10% off)
- 📱 Responsive layout (desktop, tablet, mobile)
- ✨ Scroll & motion effects (`js/motion.js`, `css/motion.css`)
- 🇵🇭 Cash on Delivery nationwide, free shipping over ₱1,500, 7-day easy exchange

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
├── index.html          # Main site
├── assets/caps/        # Product images
├── css/                # Styles (base, layout, shop, overlays, motion, responsive)
├── js/                 # app.js (shop logic), products.js, motion.js
├── promo/              # Promo videos + HTML promo pages
└── images/             # Screenshots used in this README
```
