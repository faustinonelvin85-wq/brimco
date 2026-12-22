/* ============================================================
   BRIMCO. — app.js
   Storefront logic: catalogue, filters, cart, quick view,
   checkout and small UI interactions.
   ============================================================ */

(function () {
  "use strict";

  /* ---------- Constants ---------- */
  const PRODUCTS = window.CAP_PRODUCTS || [];
  const FREE_SHIP = 1500;
  const FLAT_SHIP = 79;
  const LS_KEY = "brimco-cart-v1";
  const HERO_CARDS = [
    { id: "sunrise-trucker", label: "Sunrise Trucker" },
    { id: "washed-sage-dad-hat", label: "Sage Dad Hat" },
    { id: "cherry-retro-snapback", label: "" }
  ];
  const DROP_ID = "rope-detail-trucker";
  const CATEGORIES = ["All"].concat(Array.from(new Set(PRODUCTS.map(function (p) { return p.category; }))));

  /* ---------- Helpers ---------- */
  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $$(sel, ctx) { return Array.from((ctx || document).querySelectorAll(sel)); }
  function peso(n) { return "₱" + Number(n).toLocaleString("en-PH"); }
  function byId(id) { return PRODUCTS.find(function (p) { return p.id === id; }); }
  function stockOf(id) {
    const db = window.BRIMCO_DB;
    return db && db.getStockFor ? db.getStockFor(id) : 99;
  }
  function stockChipHTML(p) {
    const s = stockOf(p.id);
    if (s <= 0) return '<span class="stock-chip stock-out">Sold out</span>';
    if (s <= 5) return '<span class="stock-chip stock-low">Only ' + s + " left</span>";
    return "";
  }
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  /* Real cap photo markup (assets/caps/*.jpg, 1200x960) */
  function capPhoto(p, opts) {
    opts = opts || {};
    const cls = opts.className ? ' class="' + opts.className + '"' : "";
    const alt = opts.alt || "";
    const priority = opts.eager ? ' fetchpriority="high"' : ' loading="lazy"';
    return '<img src="' + escapeHtml(p.image) + '" alt="' + escapeHtml(alt) + '"' + cls +
      ' width="1200" height="960" decoding="async"' + priority + ">";
  }

  const ICON = {
    check: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    checkBig: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
    bagPlus: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 7h12l1 13H5L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/><path d="M12 11v5M9.5 13.5h5"/></svg>',
    star: '<span class="star" aria-hidden="true">★</span>'
  };

  /* ---------- State ---------- */
  const state = {
    cart: loadCart(),
    filters: { category: "All", query: "", sort: "featured" },
    promo: null
  };

  /* ============================================================
     CART
     ============================================================ */
  function loadCart() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return [];
      const data = JSON.parse(raw);
      if (!Array.isArray(data)) return [];
      return data
        .map(function (item) {
          const qty = Math.max(1, Math.min(99, parseInt(item && item.qty, 10) || 0));
          return { id: String(item && item.id), qty: qty };
        })
        .filter(function (item) { return byId(item.id) && item.qty > 0; });
    } catch (err) {
      return [];
    }
  }

  function saveCart() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state.cart)); } catch (err) { /* storage unavailable */ }
  }

  function cartCount() {
    return state.cart.reduce(function (sum, item) { return sum + item.qty; }, 0);
  }

  function cartSubtotal() {
    return state.cart.reduce(function (sum, item) {
      const p = byId(item.id);
      return sum + (p ? p.price * item.qty : 0);
    }, 0);
  }

  function shippingFee() {
    if (!state.cart.length) return 0;
    if (state.promo && state.promo.freeShip) return 0;
    return cartSubtotal() >= FREE_SHIP ? 0 : FLAT_SHIP;
  }

  function promoDiscount() {
    return state.promo ? state.promo.discount : 0;
  }

  function cartTotal() { return Math.max(0, cartSubtotal() - promoDiscount() + shippingFee()); }

  function maxFor(id) {
    return Math.max(1, Math.min(99, stockOf(id)));
  }

  function addToCart(id, qty, bump) {
    const p = byId(id);
    if (!p) return;
    if (stockOf(id) <= 0) {
      showToast(p.name + " is sold out", "error");
      return;
    }
    const existing = state.cart.find(function (item) { return item.id === id; });
    const amount = qty || 1;
    if (existing) existing.qty = Math.min(maxFor(id), existing.qty + amount);
    else state.cart.push({ id: id, qty: Math.min(amount, maxFor(id)) });
    saveCart();
    syncCartUI(bump);
  }

  function setQty(id, qty) {
    const item = state.cart.find(function (i) { return i.id === id; });
    if (!item) return;
    item.qty = Math.max(1, Math.min(maxFor(id), qty));
    saveCart();
    syncCartUI();
  }

  function removeFromCart(id) {
    state.cart = state.cart.filter(function (item) { return item.id !== id; });
    saveCart();
    syncCartUI();
  }

  function cartItemHTML(item) {
    const p = byId(item.id);
    return (
      '<li class="cart-item" data-id="' + p.id + '">' +
        '<div class="cart-thumb" style="--bg1:' + p.bg[0] + ";--bg2:" + p.bg[1] + '" aria-hidden="true">' + capPhoto(p, { className: "cart-photo" }) + "</div>" +
        '<div class="cart-item-info">' +
          '<p class="cart-item-name">' + escapeHtml(p.name) + "</p>" +
          '<p class="cart-item-meta">' + escapeHtml(p.category) + " · " + peso(p.price) + "</p>" +
          '<div class="qty" role="group" aria-label="Quantity for ' + escapeHtml(p.name) + '">' +
            '<button type="button" data-action="dec" aria-label="Decrease quantity"' + (item.qty <= 1 ? " disabled" : "") + ">−</button>" +
            '<span aria-live="polite">' + item.qty + "</span>" +
            '<button type="button" data-action="inc" aria-label="Increase quantity"' + (item.qty >= maxFor(item.id) ? " disabled" : "") + ">+</button>" +
          "</div>" +
        "</div>" +
        '<div class="cart-item-right">' +
          '<span class="cart-line-price">' + peso(p.price * item.qty) + "</span>" +
          '<button type="button" class="remove-btn" data-action="remove" aria-label="Remove ' + escapeHtml(p.name) + ' from bag">Remove</button>' +
        "</div>" +
      "</li>"
    );
  }

  function syncCartUI(bump) {
    const count = cartCount();
    const badge = $("#cartCount");
    badge.textContent = String(count);
    if (bump) {
      badge.classList.remove("bump");
      void badge.offsetWidth;
      badge.classList.add("bump");
    }
    $("#cartHeadCount").textContent = count ? "(" + count + (count === 1 ? " item" : " items") + ")" : "";

    const itemsEl = $("#cartItems");
    const emptyEl = $("#cartEmpty");
    const footEl = $("#cartFoot");
    const meterEl = $("#shipMeter");

    if (!state.cart.length) {
      itemsEl.innerHTML = "";
      itemsEl.hidden = true;
      emptyEl.hidden = false;
      footEl.hidden = true;
      meterEl.hidden = true;
      return;
    }

    itemsEl.hidden = false;
    emptyEl.hidden = true;
    footEl.hidden = false;
    meterEl.hidden = false;
    itemsEl.innerHTML = state.cart.map(cartItemHTML).join("");

    const sub = cartSubtotal();
    const ship = shippingFee();
    $("#cartSubtotal").textContent = peso(sub);
    const shipEl = $("#cartShipping");
    shipEl.textContent = ship === 0 ? "FREE" : peso(ship);
    shipEl.classList.toggle("free-text", ship === 0);
    $("#cartTotal").textContent = peso(sub + ship);

    const pct = Math.min(100, Math.round((sub / FREE_SHIP) * 100));
    $("#shipFill").style.width = pct + "%";
    $("#shipTrack").setAttribute("aria-valuenow", String(Math.min(sub, FREE_SHIP)));
    const meter = $("#shipMeter");
    const msg = $("#shipMsg");
    if (sub >= FREE_SHIP) {
      meter.classList.add("free");
      msg.innerHTML = "<strong>Free shipping unlocked!</strong> Nice one.";
    } else {
      meter.classList.remove("free");
      msg.innerHTML = "Add <strong>" + peso(FREE_SHIP - sub) + "</strong> more for free shipping.";
    }
  }

  function refocusCartItem(id, action) {
    if (!state.cart.length) {
      const browse = $("#browseBtn");
      if (browse) browse.focus();
      return;
    }
    let el = null;
    if (action === "remove") {
      el = $("#cartItems .cart-item .remove-btn");
    } else {
      el = $('#cartItems .cart-item[data-id="' + id + '"] [data-action="' + action + '"]');
      if (el && el.disabled) {
        el = $('#cartItems .cart-item[data-id="' + id + '"] [data-action="' + (action === "dec" ? "inc" : "dec") + '"]');
      }
    }
    if (el && !el.disabled) el.focus();
  }

  /* ============================================================
     CATALOGUE
     ============================================================ */
  function badgeInfo(p) {
    if (!p.badge) return null;
    if (p.badge === "Sale" && p.oldPrice) {
      const off = Math.round((1 - p.price / p.oldPrice) * 100);
      return { text: "Sale · −" + off + "%", cls: "badge-sale" };
    }
    if (p.badge === "New") return { text: "New", cls: "badge-new" };
    return { text: "Bestseller", cls: "badge-bestseller" };
  }

  function getVisibleProducts() {
    const rawQuery = state.filters.query.trim().toLowerCase();
    const terms = rawQuery ? rawQuery.split(/\s+/) : [];
    let list = PRODUCTS.filter(function (p) {
      const matchCat = state.filters.category === "All" || p.category === state.filters.category;
      const hay = (p.name + " " + p.category + " " + p.desc + " " + p.details.join(" ")).toLowerCase();
      const matchQuery = terms.every(function (term) { return hay.indexOf(term) !== -1; });
      return matchCat && matchQuery;
    });

    const sort = state.filters.sort;
    if (sort === "price-asc") list = list.slice().sort(function (a, b) { return a.price - b.price; });
    else if (sort === "price-desc") list = list.slice().sort(function (a, b) { return b.price - a.price; });
    else if (sort === "rating") list = list.slice().sort(function (a, b) { return b.rating - a.rating || b.reviews - a.reviews; });
    else if (sort === "newest") list = list.slice().sort(function (a, b) { return (b.badge === "New" ? 1 : 0) - (a.badge === "New" ? 1 : 0); });

    return list;
  }

  function renderFilters() {
    $("#filterBar").innerHTML = CATEGORIES.map(function (cat) {
      const n = cat === "All" ? PRODUCTS.length : PRODUCTS.filter(function (p) { return p.category === cat; }).length;
      const active = state.filters.category === cat;
      return '<button type="button" class="filter-btn" data-category="' + escapeHtml(cat) + '" aria-pressed="' + active + '">' +
        escapeHtml(cat) + '<span class="filter-count" aria-hidden="true">' + n + "</span></button>";
    }).join("");
  }

  function productCardHTML(p, index) {
    const b = badgeInfo(p);
    const old = p.oldPrice ? '<span class="price-old">' + peso(p.oldPrice) + "</span>" : "";
    const soldOut = stockOf(p.id) <= 0;
    return (
      '<article class="product-card' + (soldOut ? " is-sold-out" : "") + '" style="--i:' + index + '">' +
        '<div class="cap-stage" style="--bg1:' + p.bg[0] + ";--bg2:" + p.bg[1] + '">' +
          (b ? '<span class="badge ' + b.cls + '">' + b.text + "</span>" : "") +
          '<button type="button" class="stage-btn" data-quick="' + p.id + '" aria-label="Quick view: ' + escapeHtml(p.name) + '">' + capPhoto(p, { className: "product-photo" }) + "</button>" +
          '<span class="stage-hint" aria-hidden="true">Quick view</span>' +
        "</div>" +
        '<div class="product-info">' +
          '<p class="product-cat">' + escapeHtml(p.category) + "</p>" +
          '<h3 class="product-name">' + escapeHtml(p.name) + "</h3>" +
          '<p class="product-rating">' + ICON.star + "<span>" + p.rating.toFixed(1) + '</span><span class="dot-sep" aria-hidden="true">·</span><span class="muted">' + p.reviews + " reviews</span></p>" +
          '<div class="product-foot">' +
            '<div class="price-wrap"><span class="price">' + peso(p.price) + "</span>" + old + "</div>" +
            '<button type="button" class="add-btn" data-add="' + p.id + '" aria-label="Add ' + escapeHtml(p.name) + ' to bag"' + (soldOut ? " disabled" : "") + ">" + ICON.bagPlus + "</button>" +
          "</div>" +
          stockChipHTML(p) +
        "</div>" +
      "</article>"
    );
  }

  function renderProducts() {
    const grid = $("#productGrid");
    const empty = $("#emptyState");
    const countEl = $("#resultCount");
    const list = getVisibleProducts();
    const query = state.filters.query.trim();

    if (!list.length) {
      grid.innerHTML = "";
      grid.hidden = true;
      empty.hidden = false;
      countEl.innerHTML = "No caps found" + (query ? ' for "<strong>' + escapeHtml(query) + '</strong>"' : "") + ".";
      return;
    }

    grid.hidden = false;
    empty.hidden = true;

    let text = "Showing <strong>" + list.length + "</strong> of " + PRODUCTS.length + " caps";
    if (state.filters.category !== "All") text += " in <strong>" + escapeHtml(state.filters.category) + "</strong>";
    if (query) text += ' matching "<strong>' + escapeHtml(query) + '</strong>"';
    countEl.innerHTML = text + ".";
    grid.innerHTML = list.map(productCardHTML).join("");
  }

  function applyFilterState() {
    $$(".filter-btn").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.category === state.filters.category));
    });
    $("#sortSelect").value = state.filters.sort;
    renderProducts();
  }

  function clearSearch() {
    state.filters.query = "";
    $("#searchInput").value = "";
    $("#searchClear").hidden = true;
  }

  function handleAdd(id, btn) {
    const p = byId(id);
    if (!p) return;
    if (stockOf(id) <= 0) {
      showToast(p.name + " is sold out", "error");
      return;
    }
    if (stockOf(id) <= 5) {
      showToast("Hurry — only " + stockOf(id) + " left of " + p.name, "error");
    }
    addToCart(id, 1, true);
    showToast(p.name + " added to your bag", "success");
    if (btn) {
      btn.classList.add("added");
      btn.innerHTML = ICON.checkBig;
      clearTimeout(btn._timer);
      btn._timer = setTimeout(function () {
        if (btn.isConnected) {
          btn.classList.remove("added");
          btn.innerHTML = ICON.bagPlus;
        }
      }, 1300);
    }
  }

  /* ============================================================
     HERO + DROP ARTWORK
     ============================================================ */
  function renderHero() {
    const letters = ["a", "b", "c"];
    $("#heroCards").innerHTML = HERO_CARDS.map(function (card, i) {
      const p = byId(card.id);
      if (!p) return "";
      return (
        '<button type="button" class="hero-card hero-card--' + letters[i] + '" data-quick="' + p.id + '" aria-label="Quick view: ' + escapeHtml(p.name) + '">' +
          '<span class="hero-cap" style="--bg1:' + p.bg[0] + ";--bg2:" + p.bg[1] + '">' + capPhoto(p, { className: "hero-photo", eager: true }) + "</span>" +
          '<span class="hero-card-meta">' + (card.label ? "<span>" + escapeHtml(card.label) + "</span>" : "") + "<strong>" + peso(p.price) + "</strong></span>" +
        "</button>"
      );
    }).join("");
  }

  function renderDrop() {
    const p = byId(DROP_ID);
    if (!p) return;
    $("#dropArt").innerHTML =
      '<span class="drop-tag">Fresh drop</span>' +
      '<div class="drop-art-card">' + capPhoto(p, { className: "drop-photo", eager: true, alt: p.name + " — " + p.category + " cap" }) + "</div>";
  }

  /* ============================================================
     OVERLAYS (cart drawer, quick view, checkout)
     ============================================================ */
  const cartLayer = $("#cartLayer");
  const quickModal = $("#quickModal");
  const checkoutModal = $("#checkoutModal");
  const overlayStack = [];
  let lastFocus = null;
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function getFocusable(root) {
    return $$(FOCUSABLE, root).filter(function (el) {
      return el.getClientRects().length > 0 && !el.closest("[hidden]") && el.getAttribute("aria-hidden") !== "true";
    });
  }

  function openOverlay(layer, focusTarget) {
    if (overlayStack.indexOf(layer) !== -1) return;
    if (!overlayStack.length) lastFocus = document.activeElement;
    layer.classList.add("open");
    layer.removeAttribute("inert");
    layer.setAttribute("aria-hidden", "false");
    overlayStack.push(layer);
    document.body.classList.add("no-scroll");
    const target = focusTarget || getFocusable(layer)[0];
    if (target) requestAnimationFrame(function () { target.focus({ preventScroll: true }); });
  }

  function closeOverlay(layer) {
    const idx = overlayStack.indexOf(layer);
    if (idx === -1) return;
    overlayStack.splice(idx, 1);
    layer.classList.remove("open");
    layer.setAttribute("inert", "");
    layer.setAttribute("aria-hidden", "true");
    if (!overlayStack.length) {
      document.body.classList.remove("no-scroll");
      if (lastFocus && document.contains(lastFocus) && typeof lastFocus.focus === "function") {
        lastFocus.focus({ preventScroll: true });
      }
      lastFocus = null;
    }
  }

  function closeTopOverlay() {
    const top = overlayStack[overlayStack.length - 1];
    if (top === cartLayer) closeCart();
    else if (top === quickModal) closeOverlay(quickModal);
    else if (top === checkoutModal) closeCheckout();
  }

  document.addEventListener("keydown", function (e) {
    if (!overlayStack.length) return;
    const top = overlayStack[overlayStack.length - 1];
    if (e.key === "Escape") {
      e.preventDefault();
      closeTopOverlay();
      return;
    }
    if (e.key === "Tab") {
      const items = getFocusable(top);
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !top.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !top.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  /* ---------- Cart drawer ---------- */
  function openCart() {
    $$("#toasts .toast").forEach(function (t) { if (t.parentNode) t.parentNode.removeChild(t); });
    syncCartUI();
    openOverlay(cartLayer, $("#closeCartBtn"));
  }

  function closeCart() {
    closeOverlay(cartLayer);
  }

  $("#openCartBtn").addEventListener("click", openCart);
  $("#closeCartBtn").addEventListener("click", closeCart);
  $("#cartScrim").addEventListener("click", closeCart);
  $("#browseBtn").addEventListener("click", function () {
    closeCart();
    $("#shop").scrollIntoView();
  });

  $("#cartItems").addEventListener("click", function (e) {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const li = btn.closest(".cart-item");
    if (!li) return;
    const id = li.dataset.id;
    const item = state.cart.find(function (i) { return i.id === id; });
    if (!item) return;
    const action = btn.dataset.action;
    if (action === "inc") setQty(id, item.qty + 1);
    else if (action === "dec") { if (item.qty > 1) setQty(id, item.qty - 1); }
    else if (action === "remove") {
      const p = byId(id);
      removeFromCart(id);
      showToast("Removed " + (p ? p.name : "item") + " from your bag");
    }
    refocusCartItem(id, action);
  });

  /* ---------- Quick view ---------- */
  function openQuick(id) {
    const p = byId(id);
    if (!p) return;
    const b = badgeInfo(p);
    const old = p.oldPrice ? '<span class="price-old">' + peso(p.oldPrice) + "</span>" : "";
    const save = p.oldPrice ? '<span class="quick-save-chip">Save ' + peso(p.oldPrice - p.price) + "</span>" : "";

    $("#quickBody").innerHTML =
      '<div class="quick-stage" style="--bg1:' + p.bg[0] + ";--bg2:" + p.bg[1] + '">' +
        (b ? '<span class="badge ' + b.cls + '">' + b.text + "</span>" : "") +
        capPhoto(p, { className: "quick-photo", eager: true, alt: p.name + " — " + p.category + " cap" }) +
      "</div>" +
      '<div class="quick-info">' +
        '<button type="button" class="icon-btn quick-close" id="quickCloseBtn" aria-label="Close quick view">' + ICON.close + "</button>" +
        '<p class="quick-cat">' + escapeHtml(p.category) + "</p>" +
        '<h2 id="quickTitle">' + escapeHtml(p.name) + "</h2>" +
        '<p class="quick-rating">' + ICON.star + "<span>" + p.rating.toFixed(1) + '</span><span class="dot-sep" aria-hidden="true">·</span><span class="muted">' + p.reviews + " reviews</span></p>" +
        '<p class="quick-desc">' + escapeHtml(p.desc) + "</p>" +
        stockChipHTML(p) +
        '<ul class="quick-features">' + p.details.map(function (d) {
          return '<li><span class="tick" aria-hidden="true">' + ICON.check + "</span>" + escapeHtml(d) + "</li>";
        }).join("") + "</ul>" +
        '<div class="quick-buy">' +
          '<div class="quick-price"><span class="price">' + peso(p.price) + "</span>" + old + save + "</div>" +
          '<button type="button" class="btn btn-primary" id="quickAddBtn" data-add="' + p.id + '">' + ICON.bagPlus + ' <span id="quickAddLabel">Add to bag</span></button>' +
        "</div>" +
      "</div>";

    openOverlay(quickModal, $("#quickCloseBtn"));
  }

  quickModal.addEventListener("click", function (e) {
    if (e.target.closest("[data-close-modal]") || e.target.closest("#quickCloseBtn")) {
      closeOverlay(quickModal);
      return;
    }
    const add = e.target.closest("#quickAddBtn");
    if (!add) return;
    const p = byId(add.dataset.add);
    if (!p) return;
    if (stockOf(p.id) <= 0) {
      showToast(p.name + " is sold out", "error");
      return;
    }
    addToCart(p.id, 1, true);
    showToast(p.name + " added to your bag", "success");
    add.classList.add("added");
    add.disabled = true;
    add.innerHTML = ICON.checkBig + " Added to bag";
    setTimeout(function () {
      if (!add.isConnected) return;
      add.disabled = false;
      add.classList.remove("added");
      add.innerHTML = ICON.bagPlus + ' <span id="quickAddLabel">Add another</span>';
    }, 1100);
  });

  /* ---------- Checkout ---------- */
  const checkoutForm = $("#checkoutForm");
  let checkoutCloseTimer = null;
  let pendingCheckout = false;

  function accountApi() { return window.BRIMCO_ACCOUNT || null; }

  function openAccountGate(message) {
    const api = accountApi();
    if (!api) return;
    api.open({ mode: "signin", message: message });
  }

  document.addEventListener("brimco:login", function (e) {
    const user = e.detail && e.detail.user;
    if (user) showToast("Welcome, " + String(user.name || "friend").split(/\s+/)[0] + "!", "success");
    if (pendingCheckout && state.cart.length) {
      pendingCheckout = false;
      if (api) api.close();
      setTimeout(function () { openCheckout(); }, 80);
    }
  });

  document.addEventListener("brimco:logout", function () {
    pendingCheckout = false;
    showToast("Signed out. Your bag is saved on this device.");
  });

  /* ---------- E-wallet payment panel (GCash / Maya) ---------- */
  function paymentCfg() {
    return (window.BRIMCO_PAYMENT_CONFIG && typeof window.BRIMCO_PAYMENT_CONFIG === "object")
      ? window.BRIMCO_PAYMENT_CONFIG : {};
  }

  function selectedPayment() {
    const input = checkoutForm.querySelector('input[name="payment"]:checked');
    return input ? input.value : "Cash on Delivery";
  }

  function isEwallet(method) {
    return method === "GCash" || method === "Maya";
  }

  function checkoutTotal() {
    return Math.max(0, cartSubtotal() - promoDiscount() + shippingFee());
  }

  function syncEwalletPanel() {
    const panel = $("#ewalletPanel");
    if (!panel) return;
    const method = selectedPayment();
    const show = isEwallet(method);
    panel.hidden = !show;
    if (!show) {
      const ref = $("#coPaymentRef");
      if (ref) {
        ref.closest(".field").classList.remove("invalid");
        ref.removeAttribute("aria-invalid");
      }
      const err = $("#coPaymentRefErr");
      if (err) err.textContent = "";
      return;
    }
    const cfg = paymentCfg()[method.toLowerCase()] || {};
    const label = cfg.label || method;
    const amount = peso(checkoutTotal());
    $("#ewalletLabel").textContent = label;
    $("#ewalletApp").textContent = label;
    $("#ewalletApp2").textContent = label;
    $("#ewalletAmount").textContent = amount;
    $("#ewalletNumber").textContent = cfg.number || "0966 349 4590";
    $("#ewalletName").textContent = cfg.name || "";
    const qr = $("#ewalletQr");
    if (cfg.qr) {
      qr.innerHTML = "";
      const img = document.createElement("img");
      img.src = cfg.qr;
      img.alt = label + " payment QR code";
      qr.appendChild(img);
    } else {
      qr.innerHTML = '<span class="ewallet-qr-ph">QR code<br>placeholder</span>';
    }
  }

  $$('input[name="payment"]', checkoutForm).forEach(function (input) {
    input.addEventListener("change", syncEwalletPanel);
  });
  $("#coPaymentRef").addEventListener("input", function () {
    const field = this.closest(".field");
    if (field.classList.contains("invalid")) {
      field.classList.remove("invalid");
      this.removeAttribute("aria-invalid");
      $("#coPaymentRefErr").textContent = "";
    }
  });

  function renderCheckoutSummary() {
    const sub = cartSubtotal();
    const disc = promoDiscount();
    const ship = shippingFee();
    const total = Math.max(0, sub - disc + ship);
    const count = cartCount();
    const lines = state.cart.map(function (i) {
      const p = byId(i.id);
      return escapeHtml(p.name) + " × " + i.qty;
    }).join(", ");

    let html =
      '<p class="os-items">' + lines + "</p>" +
      '<div class="os-row"><span>Subtotal (' + count + " " + (count === 1 ? "item" : "items") + ')</span><span>' + peso(sub) + "</span></div>";
    if (disc) {
      html += '<div class="os-row os-discount"><span>Discount (' + escapeHtml(state.promo.code) + ")</span><span>−" + peso(disc) + "</span></div>";
    }
    html += '<div class="os-row"><span>Shipping</span><span>' + (ship === 0 ? "FREE" : peso(ship)) + "</span></div>" +
      '<div class="os-row os-total"><span>Total</span><span>' + peso(total) + "</span></div>";

    $("#checkoutSummary").innerHTML = html;
    syncEwalletPanel();
  }

  /* ---------- Promo codes ---------- */
  function setPromoMsg(msg, isError) {
    const el = $("#promoMsg");
    el.textContent = msg || "";
    el.classList.toggle("error", !!isError);
  }

  function renderPromoState() {
    const applied = $("#promoApplied");
    if (state.promo) {
      applied.hidden = false;
      $("#promoAppliedLabel").textContent = state.promo.code + " — " + state.promo.label;
      $("#promoInput").value = "";
      setPromoMsg("");
    } else {
      applied.hidden = true;
    }
  }

  function applyPromo(code) {
    const db = window.BRIMCO_DB;
    if (!db || !db.validatePromo) return;
    const result = db.validatePromo(code, cartSubtotal());
    if (!result.ok) {
      setPromoMsg(result.error, true);
      return;
    }
    state.promo = {
      code: result.promo.code,
      label: result.promo.label,
      discount: result.discount,
      freeShip: result.freeShip
    };
    renderPromoState();
    renderCheckoutSummary();
    showToast("Promo " + result.promo.code + " applied!", "success");
  }

  function removePromo() {
    state.promo = null;
    renderPromoState();
    renderCheckoutSummary();
  }

  function setFieldError(input, errEl, msg) {
    const field = input.closest(".field");
    field.classList.toggle("invalid", !!msg);
    if (msg) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
    errEl.textContent = msg || "";
  }

  function validateCheckout() {
    let valid = true;
    const name = $("#coName"), phone = $("#coPhone"), address = $("#coAddress");
    let msg;

    msg = name.value.trim().length < 2 ? "Please enter your full name." : "";
    setFieldError(name, $("#coNameErr"), msg);
    if (msg) valid = false;

    const digits = phone.value.replace(/[\s\-()]/g, "");
    if (!digits) msg = "Please enter your mobile number.";
    else if (!/^(09\d{9}|\+639\d{9}|639\d{9})$/.test(digits)) msg = "Use a valid PH mobile number, e.g. 0917 123 4567.";
    else msg = "";
    setFieldError(phone, $("#coPhoneErr"), msg);
    if (msg) valid = false;

    msg = address.value.trim().length < 10 ? "Please enter your complete delivery address." : "";
    setFieldError(address, $("#coAddressErr"), msg);
    if (msg) valid = false;

    /* GCash / Maya — require the payment reference number. */
    const method = selectedPayment();
    if (isEwallet(method)) {
      const ref = $("#coPaymentRef");
      const val = ref.value.trim();
      if (!val) msg = "Enter the reference number from your " + method + " receipt.";
      else if (!/^[A-Za-z0-9]{6,24}$/.test(val)) msg = "Reference number should be 6–24 letters or digits — check your " + method + " receipt.";
      else msg = "";
      setFieldError(ref, $("#coPaymentRefErr"), msg);
      if (msg) valid = false;
    }

    if (!valid) {
      const firstInvalid = $(".field.invalid input, .field.invalid textarea", checkoutForm);
      if (firstInvalid) firstInvalid.focus();
    }
    return valid;
  }

  function resetCheckoutView() {
    const panel = $(".modal-panel", checkoutModal);
    panel.setAttribute("aria-labelledby", "checkoutTitle");
    $("#successView").hidden = true;
    $("#checkoutView").hidden = false;
    $$(".field", checkoutForm).forEach(function (f) { f.classList.remove("invalid"); });
    $$(".field-error", checkoutForm).forEach(function (el) { el.textContent = ""; });
    $$("input, textarea", checkoutForm).forEach(function (el) { el.removeAttribute("aria-invalid"); });
    syncEwalletPanel();
  }

  function openCheckout() {
    if (!state.cart.length) return;
    clearTimeout(checkoutCloseTimer);
    resetCheckoutView();
    checkoutForm.reset();
    const api = accountApi();
    const user = api ? api.getUser() : null;
    if (user) {
      if (!$("#coName").value) $("#coName").value = user.name || "";
      if (!$("#coPhone").value) $("#coPhone").value = user.phone || "";
    }
    removePromo();
    setPromoMsg("");
    renderCheckoutSummary();
    closeOverlay(cartLayer);
    openOverlay(checkoutModal, $("#coName"));
  }

  function closeCheckout() {
    closeOverlay(checkoutModal);
    clearTimeout(checkoutCloseTimer);
    checkoutCloseTimer = setTimeout(function () {
      if (overlayStack.indexOf(checkoutModal) === -1) resetCheckoutView();
    }, 340);
  }

  $("#checkoutBtn").addEventListener("click", function () {
    const api = accountApi();
    if (api && !api.getUser()) {
      pendingCheckout = true;
      closeCart();
      openAccountGate("Sign in to complete your checkout — your bag stays saved.");
      return;
    }
    openCheckout();
  });
  $("#successCloseBtn").addEventListener("click", closeCheckout);

  checkoutModal.addEventListener("click", function (e) {
    if (e.target.closest("[data-close-modal]")) closeCheckout();
  });

  [["#coName", "#coNameErr"], ["#coPhone", "#coPhoneErr"], ["#coAddress", "#coAddressErr"]].forEach(function (pair) {
    const input = $(pair[0]);
    const errEl = $(pair[1]);
    input.addEventListener("input", function () {
      if (input.closest(".field").classList.contains("invalid")) setFieldError(input, errEl, "");
    });
  });

  checkoutForm.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!validateCheckout()) return;

    const name = $("#coName").value.trim();
    const firstName = name.split(/\s+/)[0];
    const phone = $("#coPhone").value.trim();
    const address = $("#coAddress").value.trim();
    const paymentInput = checkoutForm.querySelector('input[name="payment"]:checked');
    const payment = paymentInput ? paymentInput.value : "Cash on Delivery";
    const paymentReference = isEwallet(payment) ? $("#coPaymentRef").value.trim().toUpperCase() : "";
    const count = cartCount();

    const db = window.BRIMCO_DB;
    const api = accountApi();
    const user = api ? api.getUser() : null;

    /* Cloud mode returns a promise; demo mode returns the order
       synchronously. Both are handled here. */
    const pending = db ? db.createOrder({
      customer: { name: name, phone: phone, address: address, email: user ? user.email : "" },
      payment: payment,
      paymentReference: paymentReference,
      promoCode: state.promo ? state.promo.code : "",
      items: state.cart.map(function (item) {
        const p = byId(item.id);
        return {
          id: item.id,
          name: p ? p.name : item.id,
          category: p ? p.category : "",
          price: p ? p.price : 0,
          image: p ? p.image : "",
          qty: item.qty
        };
      })
    }) : null;

    Promise.resolve(pending).then(function (order) {
      if (order && order.error) {
        showToast(order.message, "error");
        setPromoMsg(order.message, true);
        state.cart = state.cart.filter(function (item) { return stockOf(item.id) > 0; });
        state.cart.forEach(function (item) { item.qty = Math.min(item.qty, stockOf(item.id)); });
        saveCart();
        syncCartUI();
        closeCheckout();
        openCart();
        return;
      }
      if (order && user) {
        showToast("Order #" + order.id + " saved to your account", "success");
      }

      /* Fall back to client-side totals only if the DB layer is missing. */
      const total = order ? order.total : cartTotal();
      const orderNo = order ? order.id : "BR-" + Math.floor(100000 + Math.random() * 900000);
      const shipping = order ? order.shipping : shippingFee();
      const discount = order ? order.discount : promoDiscount();

      const paymentHtml = payment === "Cash on Delivery"
        ? "Prepare <strong>" + peso(total) + "</strong> for Cash on Delivery."
        : "We'll verify your " + escapeHtml(payment) + " payment" +
          (paymentReference ? " (ref <strong>" + escapeHtml(paymentReference) + "</strong>)" : "") +
          " within a few hours and confirm your order.";

      $("#successTitle").textContent = "Salamat, " + firstName + "!";
      $("#successText").innerHTML =
        'Your order <strong>#' + orderNo + "</strong> — " + count + " " + (count === 1 ? "cap" : "caps") +
        (discount ? ' with <strong>' + peso(discount) + " off</strong>" : "") +
        ", total <strong>" + peso(total) + "</strong>" + (shipping === 0 ? " (free shipping!)" : "") +
        " — has been placed. " + paymentHtml + " Delivering to: " + escapeHtml(address) + ".";

      lastOrder = order || {
        id: orderNo,
        customer: { name: name, email: user ? user.email : "", phone: phone, address: address },
        payment: payment,
        paymentStatus: isEwallet(payment) && paymentReference ? "Awaiting Verification" : "Unpaid",
        paymentReference: paymentReference,
        items: state.cart.map(function (item) {
          const p = byId(item.id);
          return { name: p ? p.name : item.id, category: p ? p.category : "", price: p ? p.price : 0, qty: item.qty };
        }),
        subtotal: cartSubtotal(),
        discount: discount,
        promo: state.promo ? state.promo.code : "",
        shipping: shipping,
        total: total,
        status: "Pending",
        createdAt: new Date().toISOString()
      };

      /* Order confirmation email — fire-and-forget, never blocks checkout. */
      if (window.BRIMCO_EMAIL && lastOrder.customer.email) {
        window.BRIMCO_EMAIL.sendOrderConfirmation(lastOrder).then(function (res) {
          if (res && res.ok) {
            const note = $("#successEmailNote");
            if (note) {
              note.textContent = "📬 A confirmation email was sent to " + lastOrder.customer.email + ".";
              note.hidden = false;
            }
          }
        });
      }

      state.cart = [];
      removePromo();
      saveCart();
      syncCartUI();

      $(".modal-panel", checkoutModal).setAttribute("aria-labelledby", "successTitle");
      $("#checkoutView").hidden = true;
      $("#successView").hidden = false;
      const emailNote = $("#successEmailNote");
      if (emailNote) emailNote.hidden = true;
      $("#successViewReceipt").focus();
    });
  });

  /* ---------- Receipt buttons (checkout success) ---------- */
  let lastOrder = null;
  $("#successViewReceipt").addEventListener("click", function () {
    if (lastOrder && window.BRIMCO_RECEIPT) window.BRIMCO_RECEIPT.open(lastOrder);
  });
  $("#successDownloadReceipt").addEventListener("click", function () {
    if (lastOrder && window.BRIMCO_RECEIPT) window.BRIMCO_RECEIPT.download(lastOrder);
  });

  /* ---------- Promo UI wiring ---------- */
  $("#promoApplyBtn").addEventListener("click", function () {
    const code = $("#promoInput").value.trim();
    if (!code) {
      setPromoMsg("Enter a promo code first.", true);
      return;
    }
    applyPromo(code);
  });
  $("#promoInput").addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      e.preventDefault();
      $("#promoApplyBtn").click();
    }
  });
  $("#promoInput").addEventListener("input", function () {
    setPromoMsg("");
  });
  $("#promoRemoveBtn").addEventListener("click", removePromo);

  /* ============================================================
     TOASTS
     ============================================================ */
  function showToast(message, type) {
    const wrap = $("#toasts");
    const el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.innerHTML = '<span class="toast-icon" aria-hidden="true">' + ICON.check + "</span><span>" + escapeHtml(message) + "</span>";
    wrap.appendChild(el);
    while (wrap.children.length > 3) wrap.removeChild(wrap.firstElementChild);
    setTimeout(function () {
      el.classList.add("out");
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 320);
    }, 2400);
  }

  /* ============================================================
     EVENT WIRING
     ============================================================ */
  const searchInput = $("#searchInput");
  const searchClear = $("#searchClear");

  searchInput.addEventListener("input", function () {
    searchClear.hidden = !searchInput.value;
    state.filters.query = searchInput.value;
    renderProducts();
  });

  searchClear.addEventListener("click", function () {
    clearSearch();
    renderProducts();
    searchInput.focus();
  });

  $("#sortSelect").addEventListener("change", function (e) {
    state.filters.sort = e.target.value;
    renderProducts();
  });

  $("#filterBar").addEventListener("click", function (e) {
    const btn = e.target.closest(".filter-btn");
    if (!btn) return;
    state.filters.category = btn.dataset.category;
    applyFilterState();
  });

  $("#resetFilters").addEventListener("click", function () {
    state.filters.category = "All";
    state.filters.sort = "featured";
    clearSearch();
    applyFilterState();
    searchInput.focus();
  });

  $("#productGrid").addEventListener("click", function (e) {
    const quick = e.target.closest("[data-quick]");
    if (quick) {
      openQuick(quick.dataset.quick);
      return;
    }
    const add = e.target.closest("[data-add]");
    if (add) handleAdd(add.dataset.add, add);
  });

  $("#heroCards").addEventListener("click", function (e) {
    const card = e.target.closest("[data-quick]");
    if (card) openQuick(card.dataset.quick);
  });

  $("#heroDropBtn").addEventListener("click", function () { openQuick(DROP_ID); });
  $("#dropBtn").addEventListener("click", function () { openQuick(DROP_ID); });

  $$("[data-filter-link]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      const cat = btn.dataset.filterLink;
      state.filters.category = CATEGORIES.indexOf(cat) !== -1 ? cat : "All";
      state.filters.sort = "featured";
      clearSearch();
      applyFilterState();
      $("#shop").scrollIntoView();
    });
  });

  /* ---------- Newsletter ---------- */
  $("#newsletterForm").addEventListener("submit", function (e) {
    e.preventDefault();
    const input = $("#newsletterEmail");
    const msg = $("#newsletterMsg");
    const value = input.value.trim();
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

    if (!ok) {
      msg.textContent = "Please enter a valid email address.";
      msg.classList.add("error");
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    input.removeAttribute("aria-invalid");
    msg.classList.remove("error");
    msg.textContent = "You're in! Check your inbox for your 10% off code.";
    showToast("Welcome to the BRIMCO Club!", "success");
    input.value = "";
  });

  /* ---------- Mobile menu ---------- */
  const menuToggle = $("#menuToggle");
  const mobileMenu = $("#mobileMenu");

  function setMenu(open) {
    mobileMenu.hidden = !open;
    menuToggle.setAttribute("aria-expanded", String(open));
    menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }

  menuToggle.addEventListener("click", function () {
    setMenu(mobileMenu.hidden);
  });

  mobileMenu.addEventListener("click", function (e) {
    if (e.target.closest("a")) setMenu(false);
  });

  document.addEventListener("click", function (e) {
    if (mobileMenu.hidden) return;
    if (e.target.closest("#mobileMenu") || e.target.closest("#menuToggle")) return;
    setMenu(false);
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !mobileMenu.hidden && !overlayStack.length) {
      setMenu(false);
      menuToggle.focus();
    }
  });

  /* ---------- Sticky header shadow ---------- */
  const header = $("#siteHeader");
  function onScroll() {
    header.classList.toggle("scrolled", window.scrollY > 8);
  }
  window.addEventListener("scroll", onScroll, { passive: true });

  /* ---------- Scroll reveal ---------- */
  function initReveal() {
    const els = $$(".reveal");
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!("IntersectionObserver" in window) || reduce) {
      els.forEach(function (el) { el.classList.add("in"); });
      return;
    }
    const io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ============================================================
     INIT
     ============================================================ */
  $("#year").textContent = String(new Date().getFullYear());
  renderHero();
  renderDrop();
  renderFilters();
  renderProducts();
  syncCartUI();
  onScroll();
  initReveal();

  /* Cloud data just arrived (Supabase pull at boot) — re-render. */
  window.addEventListener("brimco:cloudsync", function () {
    syncCartUI();
    renderProducts();
  });
})();
