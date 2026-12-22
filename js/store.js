/* ============================================================
   BRIMCO. — store.js
   Shared client-side data layer for the demo shop:
   customer accounts, sessions and orders.

   Everything is persisted in localStorage so the storefront
   (index.html) and the admin dashboard (admin.html) read and
   write the same data in this browser.

   NOTE: frontend-only demo. Passwords use a small local hash —
   a production shop must move auth + orders to a real backend
   (Supabase / Firebase / your own API).
   ============================================================ */

(function () {
  "use strict";

  var KEY = {
    users: "brimco.users.v1",
    session: "brimco.session.v1",
    orders: "brimco.orders.v1",
    promos: "brimco.promos.v1",
    stock: "brimco.stock.v1",
    resets: "brimco.resets.v1",
    seed: "brimco.seed.v1"
  };

  var STATUSES = ["Pending", "Confirmed", "Shipped", "Delivered", "Cancelled"];
  var PAYMENT_STATUSES = ["Unpaid", "Awaiting Verification", "Paid"];
  var FREE_SHIP = 1500;
  var FLAT_SHIP = 79;
  var CATALOGUE = window.CAP_PRODUCTS || [];

  /* ---------- storage helpers ---------- */
  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var value = JSON.parse(raw);
      return value === null || value === undefined ? fallback : value;
    } catch (err) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      return false;
    }
  }

  function nowISO() {
    return new Date().toISOString();
  }

  /* Optional cloud sync layer (js/supabase.js). Every write below is
     mirrored to Supabase when it is configured — always fire-and-forget. */
  function cloud() {
    return window.BRIMCO_SUPABASE || null;
  }

  function uid(prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /* Small deterministic hash — good enough for a demo, NOT for production. */
  function hashPassword(password) {
    var s = "brimco::" + String(password);
    var h = 5381;
    for (var i = 0; i < s.length; i += 1) {
      h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    }
    return "h" + h.toString(16) + "-" + s.length.toString(16);
  }

  function normaliseEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function isEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(email || "").trim());
  }

  function isPhone(phone) {
    var digits = String(phone || "").replace(/[\s\-()]/g, "");
    return /^(09\d{9}|\+639\d{9}|639\d{9})$/.test(digits);
  }

  function peso(n) {
    return "₱" + Number(n || 0).toLocaleString("en-PH");
  }

  /* ============================================================
     USERS + SESSIONS
     ============================================================ */
  function getUsers() {
    var list = read(KEY.users, []);
    return Array.isArray(list) ? list : [];
  }

  function saveUsers(list) {
    return write(KEY.users, list);
  }

  function findUserByEmail(email) {
    var target = normaliseEmail(email);
    return getUsers().filter(function (u) { return normaliseEmail(u.email) === target; })[0] || null;
  }

  function getUserById(id) {
    return getUsers().filter(function (u) { return u.id === id; })[0] || null;
  }

  function getSession() {
    var s = read(KEY.session, null);
    if (!s || !s.userId) return null;
    return s;
  }

  function currentUser() {
    var s = getSession();
    if (!s) return null;
    var user = getUserById(s.userId);
    if (!user) {
      clearSession();
      return null;
    }
    return user;
  }

  function clearSession() {
    try { localStorage.removeItem(KEY.session); } catch (err) { /* ignore */ }
  }

  function signup(payload) {
    payload = payload || {};
    var name = String(payload.name || "").trim();
    var email = normaliseEmail(payload.email);
    var phone = String(payload.phone || "").trim();
    var password = String(payload.password || "");

    if (name.length < 2) return { ok: false, error: "Please enter your full name." };
    if (!isEmail(email)) return { ok: false, error: "Please enter a valid email address." };
    if (phone && !isPhone(phone)) return { ok: false, error: "Use a valid PH mobile number, e.g. 0917 123 4567." };
    if (password.length < 6) return { ok: false, error: "Password must be at least 6 characters." };

    /* Cloud path: Supabase Auth handles the account + session. */
    var cl = cloud();
    if (cl && cl.available && cl.available()) {
      return cl.signUpAccount({ name: name, email: email, phone: phone, password: password });
    }

    if (findUserByEmail(email)) return { ok: false, error: "An account with that email already exists. Try signing in." };

    var user = {
      id: uid("usr"),
      name: name,
      email: email,
      phone: phone,
      role: "customer",
      pass: hashPassword(password),
      createdAt: nowISO()
    };

    var users = getUsers();
    users.push(user);
    saveUsers(users);
    write(KEY.session, { userId: user.id, at: nowISO() });
    var c = cloud();
    if (c) c.pushUser(user);
    return { ok: true, user: publicUser(user) };
  }

  function login(email, password) {
    var cl = cloud();
    if (cl && cl.available && cl.available()) {
      return cl.signIn(email, password);
    }
    var user = findUserByEmail(email);
    if (!user) return { ok: false, error: "No account found for that email. Create one first." };
    if (user.pass !== hashPassword(password)) return { ok: false, error: "Incorrect password. Please try again." };
    write(KEY.session, { userId: user.id, at: nowISO() });
    return { ok: true, user: publicUser(user) };
  }

  function logout() {
    var cl = cloud();
    if (cl && cl.available && cl.available()) {
      cl.signOut();
    }
    clearSession();
  }

  function publicUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone || "",
      role: user.role || "customer",
      createdAt: user.createdAt
    };
  }

  /* ============================================================
     PASSWORDS — reset (simulated) + change
     ============================================================ */
  function requestPasswordReset(email) {
    var target = normaliseEmail(email);
    if (!isEmail(target)) return { ok: false, error: "Please enter a valid email address." };

    /* Cloud path: Supabase Auth emails a real recovery message. */
    var cl = cloud();
    if (cl && cl.available && cl.available()) {
      return cl.requestResetEmail(target);
    }

    var user = findUserByEmail(target);
    if (!user) return { ok: false, error: "No account found for that email." };

    var code = String(Math.floor(100000 + Math.random() * 900000));
    var resets = read(KEY.resets, {});
    resets[target] = {
      code: code,
      expiresAt: Date.now() + 10 * 60 * 1000
    };
    write(KEY.resets, resets);
    var cl2 = cloud();
    if (cl2) cl2.pushReset(target, resets[target]);

    /* Static hosting has no mail backend, so the demo returns the
       code inline instead of emailing it. */
    return { ok: true, code: code, message: "Reset code generated. In this demo it is shown here instead of being emailed." };
  }

  function resetPassword(email, code, newPass) {
    if (String(newPass || "").length < 6) return { ok: false, error: "Password must be at least 6 characters." };

    /* Cloud path: verify the 6-digit code from the email, then set
       the new password via Supabase Auth. */
    var cl = cloud();
    if (cl && cl.available && cl.available()) {
      return cl.verifyResetAndUpdate(email, code, newPass);
    }

    var target = normaliseEmail(email);
    var resets = read(KEY.resets, {});
    var entry = resets[target];

    if (!entry) return { ok: false, error: "No reset request found. Request a code first." };
    if (Date.now() > entry.expiresAt) {
      delete resets[target];
      write(KEY.resets, resets);
      return { ok: false, error: "That code has expired. Request a new one." };
    }
    if (String(code).trim() !== entry.code) return { ok: false, error: "Incorrect reset code." };

    var users = getUsers();
    var user = users.filter(function (u) { return normaliseEmail(u.email) === target; })[0];
    if (!user) return { ok: false, error: "No account found for that email." };

    user.pass = hashPassword(newPass);
    saveUsers(users);
    delete resets[target];
    write(KEY.resets, resets);
    var cl2 = cloud();
    if (cl2) {
      cl2.pushUser(user);
      cl2.clearReset(target);
    }
    return { ok: true, message: "Password updated. You can sign in now." };
  }

  function changePassword(currentPass, newPass) {
    var user = currentUser();
    if (!user) return { ok: false, error: "Please sign in first." };
    if (String(newPass || "").length < 6) return { ok: false, error: "New password must be at least 6 characters." };

    /* Cloud path: Supabase Auth updates the password server-side. */
    var cl = cloud();
    if (cl && cl.available && cl.available()) {
      return cl.updatePasswordCloud(newPass);
    }

    var users = getUsers();
    var stored = users.filter(function (u) { return u.id === user.id; })[0];
    if (!stored) return { ok: false, error: "Account not found." };
    if (stored.pass !== hashPassword(currentPass)) return { ok: false, error: "Current password is incorrect." };
    if (stored.pass === hashPassword(newPass)) return { ok: false, error: "New password must be different from the current one." };

    stored.pass = hashPassword(newPass);
    saveUsers(users);
    var cl2 = cloud();
    if (cl2) cl2.pushUser(stored);
    return { ok: true, message: "Password changed successfully." };
  }

  /* ============================================================
     ORDERS
     ============================================================ */
  function getOrders() {
    var list = read(KEY.orders, []);
    if (!Array.isArray(list)) return [];
    return list.slice().sort(function (a, b) {
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
  }

  function saveOrders(list) {
    return write(KEY.orders, list);
  }

  function shippingFor(subtotal) {
    return subtotal >= FREE_SHIP || subtotal === 0 ? 0 : FLAT_SHIP;
  }

  function makeOrderId(existing) {
    var taken = {};
    (existing || []).forEach(function (o) { taken[o.id] = true; });
    var id;
    do {
      id = "BR-" + Math.floor(100000 + Math.random() * 900000);
    } while (taken[id]);
    return id;
  }

  function createOrder(payload) {
    payload = payload || {};
    var items = Array.isArray(payload.items) ? payload.items : [];
    items = items
      .map(function (item) {
        return {
          id: String(item.id || ""),
          name: String(item.name || "Cap"),
          category: String(item.category || ""),
          price: Math.max(0, Number(item.price) || 0),
          qty: Math.max(1, Math.min(99, parseInt(item.qty, 10) || 1)),
          image: String(item.image || "")
        };
      })
      .filter(function (item) { return item.id && item.qty > 0; });

    if (!items.length) return null;

    /* Cloud path: the database itself checks stock atomically,
       revalidates the promo and recomputes the totals. */
    var cl = cloud();
    if (cl && cl.available && cl.available()) {
      var user = currentUser();
      var customer = payload.customer || {};
      var rpcPayload = {
        userId: payload.userId || (user ? user.id : "") || "",
        customer: {
          name: String(customer.name || (user ? user.name : "") || "Guest").trim(),
          email: normaliseEmail(customer.email || (user ? user.email : "")),
          phone: String(customer.phone || (user ? user.phone : "") || "").trim(),
          address: String(customer.address || "").trim()
        },
        payment: String(payload.payment || "Cash on Delivery"),
        payment_reference: String(payload.paymentReference || "").trim().toUpperCase().slice(0, 40),
        items: items,
        promoCode: payload.promoCode || ""
      };
      return cl.placeOrderRPC(rpcPayload).then(function (res) {
        if (res.ok && res.order) {
          /* Mirror the server's result into the local cache. */
          var orders = getOrders();
          orders.unshift(res.order);
          saveOrders(orders);
          (res.order.items || []).forEach(function (item) {
            adjustStockLocal(item.id, -item.qty);
          });
          return res.order;
        }
        return { error: true, message: res.error || "The order could not be placed." };
      });
    }

    /* Demo path: local double-check of stock right before creating
       the order. */
    for (var i = 0; i < items.length; i += 1) {
      var available = getStockFor(items[i].id);
      if (available < items[i].qty) {
        return {
          error: true,
          message: "Sorry, only " + available + " left of " + items[i].name + ". Please update your cart."
        };
      }
    }

    var subtotal = items.reduce(function (sum, item) { return sum + item.price * item.qty; }, 0);
    var user = currentUser();
    var customer = payload.customer || {};
    var now = nowISO();
    var list = getOrders();

    /* Promo is revalidated here so the stored totals always match. */
    var discount = 0;
    var freeShip = false;
    var promoCode = "";
    if (payload.promoCode) {
      var check = validatePromo(payload.promoCode, subtotal);
      if (check.ok) {
        discount = check.discount;
        freeShip = check.freeShip;
        promoCode = check.promo.code;
      }
    }

    var shipping = freeShip ? 0 : shippingFor(subtotal);
    var payment = String(payload.payment || "Cash on Delivery");
    var payRef = String(payload.paymentReference || "").trim().toUpperCase().slice(0, 40);
    var payStatus = (payment === "GCash" || payment === "Maya") && payRef ? "Awaiting Verification" : "Unpaid";

    var order = {
      id: makeOrderId(list),
      userId: payload.userId || (user ? user.id : null),
      customer: {
        name: String(customer.name || (user ? user.name : "") || "Guest").trim(),
        email: normaliseEmail(customer.email || (user ? user.email : "")),
        phone: String(customer.phone || (user ? user.phone : "") || "").trim(),
        address: String(customer.address || "").trim()
      },
      payment: payment,
      paymentStatus: payStatus,
      paymentReference: payRef,
      items: items,
      subtotal: subtotal,
      discount: discount,
      promo: promoCode,
      shipping: shipping,
      total: subtotal - discount + shipping,
      status: STATUSES.indexOf(payload.status) !== -1 ? payload.status : "Pending",
      createdAt: now,
      updatedAt: now
    };

    /* Take the purchased units off the shelf. */
    items.forEach(function (item) {
      adjustStock(item.id, -item.qty);
    });

    list.push(order);
    saveOrders(list);
    var cl = cloud();
    if (cl) {
      cl.pushOrder(order);
      items.forEach(function (item) {
        cl.pushStock(item.id, getStockFor(item.id));
      });
    }
    return order;
  }

  function getOrdersForUser(userId) {
    if (!userId) return [];
    return getOrders().filter(function (o) { return o.userId === userId; });
  }

  function updateOrderStatus(orderId, status) {
    if (STATUSES.indexOf(status) === -1) return false;
    var list = getOrders();
    var order = list.filter(function (o) { return o.id === orderId; })[0];
    if (!order) return false;

    var wasCancelled = order.status === "Cancelled";
    order.status = status;
    order.updatedAt = nowISO();

    /* Stock returns to the shelf once when an order is cancelled,
       and is taken back out if the cancellation is undone. */
    if (status === "Cancelled" && !wasCancelled && !order.stockRestored) {
      (order.items || []).forEach(function (item) {
        adjustStock(item.id, item.qty);
      });
      order.stockRestored = true;
    } else if (status !== "Cancelled" && wasCancelled && order.stockRestored) {
      (order.items || []).forEach(function (item) {
        adjustStock(item.id, -item.qty);
      });
      order.stockRestored = false;
    }

    saveOrders(list);
    var cl = cloud();
    if (cl) {
      cl.pushOrder(order);
      if (order.status === "Cancelled" && !wasCancelled && !order.stockRestored) {
        (order.items || []).forEach(function (item) { cl.pushStock(item.id, getStockFor(item.id)); });
      } else if (status !== "Cancelled" && wasCancelled && order.stockRestored) {
        (order.items || []).forEach(function (item) { cl.pushStock(item.id, getStockFor(item.id)); });
      }
    }
    return true;
  }

  /* Update the e-wallet payment verification state for an order.
     paymentStatus: "Unpaid" | "Awaiting Verification" | "Paid". */
  function updateOrderPayment(orderId, paymentStatus) {
    if (PAYMENT_STATUSES.indexOf(paymentStatus) === -1) return false;
    var list = getOrders();
    var order = list.filter(function (o) { return o.id === orderId; })[0];
    if (!order) return false;
    order.paymentStatus = paymentStatus;
    order.updatedAt = nowISO();
    saveOrders(list);
    var cl = cloud();
    if (cl) cl.pushOrder(order);
    return true;
  }

  /* ============================================================
     PROMO CODES
     ============================================================ */
  function defaultPromos() {
    return [
      {
        code: "BRIMCO10",
        label: "10% off your order",
        type: "percent",
        value: 10,
        minSubtotal: 0,
        freeShip: false,
        active: true
      },
      {
        code: "CAP50",
        label: "₱50 off orders over ₱500",
        type: "flat",
        value: 50,
        minSubtotal: 500,
        freeShip: false,
        active: true
      },
      {
        code: "FREESHIP",
        label: "Free shipping on orders over ₱800",
        type: "shipping",
        value: 0,
        minSubtotal: 800,
        freeShip: true,
        active: true
      }
    ];
  }

  function listPromos() {
    var promos = read(KEY.promos, null);
    if (!Array.isArray(promos) || !promos.length) {
      promos = defaultPromos();
      write(KEY.promos, promos);
      var cl = cloud();
      if (cl) promos.forEach(function (p) { cl.pushPromo(p); });
    }
    return promos;
  }

  function findPromo(code) {
    var target = String(code || "").trim().toUpperCase();
    if (!target) return null;
    return listPromos().filter(function (p) {
      return p.code === target && p.active !== false;
    })[0] || null;
  }

  /* Returns { ok, promo, discount, freeShip } or { ok:false, error } */
  function validatePromo(code, subtotal) {
    var promo = findPromo(code);
    if (!promo) return { ok: false, error: "That promo code is not valid." };

    var sub = Math.max(0, Number(subtotal) || 0);
    if (sub < promo.minSubtotal) {
      return { ok: false, error: "Spend at least " + peso(promo.minSubtotal) + " to use " + promo.code + "." };
    }

    var discount = 0;
    if (promo.type === "percent") discount = Math.round(sub * promo.value) / 100;
    else if (promo.type === "flat") discount = Math.min(promo.value, sub);

    return {
      ok: true,
      promo: promo,
      discount: discount,
      freeShip: !!promo.freeShip
    };
  }

  /* ============================================================
     STOCK
     ============================================================ */
  function seedStock() {
    var map = read(KEY.stock, null);
    if (map && typeof map === "object") return map;
    map = {};
    CATALOGUE.forEach(function (p) {
      map[p.id] = Math.max(0, Number(p.stock) || 0);
    });
    write(KEY.stock, map);
    return map;
  }

  function getStock() {
    return seedStock();
  }

  function getStockFor(productId) {
    var map = getStock();
    var product = CATALOGUE.filter(function (p) { return p.id === productId; })[0];
    if (map[productId] === undefined) {
      return product ? Math.max(0, Number(product.stock) || 0) : 0;
    }
    return Math.max(0, Number(map[productId]) || 0);
  }

  function setStock(productId, qty) {
    var map = getStock();
    map[productId] = Math.max(0, parseInt(qty, 10) || 0);
    write(KEY.stock, map);
    var cl = cloud();
    if (cl) cl.pushStock(productId, map[productId]);
    return map[productId];
  }

  function adjustStock(productId, delta) {
    return setStock(productId, getStockFor(productId) + (Number(delta) || 0));
  }

  /* Update the local cache only — no cloud push. Used after the
     server-side place_order() RPC, which already decremented the
     cloud stock (and anon users are not allowed to write stock). */
  function adjustStockLocal(productId, delta) {
    var map = getStock();
    map[productId] = Math.max(0, (Number(map[productId]) || 0) + (Number(delta) || 0));
    write(KEY.stock, map);
    return map[productId];
  }

  /* ============================================================
     DEMO SEEDING
     ============================================================ */
  function sampleProduct(id) {
    var product = CATALOGUE.filter(function (p) { return p.id === id; })[0];
    if (product) {
      return {
        id: product.id,
        name: product.name,
        category: product.category,
        price: product.price,
        image: product.image
      };
    }
    return { id: id, name: "BRIMCO Cap", category: "Snapback", price: 499, image: "" };
  }

  function buildSeedOrder(opts) {
    var items = opts.items.map(function (line) {
      var base = sampleProduct(line[0]);
      return {
        id: base.id,
        name: base.name,
        category: base.category,
        price: base.price,
        qty: line[1],
        image: base.image
      };
    });
    var subtotal = items.reduce(function (sum, item) { return sum + item.price * item.qty; }, 0);
    var shipping = shippingFor(subtotal);
    var created = new Date();
    created.setDate(created.getDate() - opts.daysAgo);
    created.setHours(9 + ((opts.hour || 0) % 10), 15, 0, 0);
    var payment = opts.payment || "Cash on Delivery";
    var isEwallet = payment === "GCash" || payment === "Maya";
    return {
      id: opts.id,
      userId: opts.userId || null,
      customer: {
        name: opts.name,
        email: opts.email || "",
        phone: opts.phone || "0917 123 4567",
        address: opts.address || "Quezon City, Metro Manila"
      },
      payment: payment,
      paymentStatus: opts.paymentStatus || (isEwallet ? (opts.status === "Pending" ? "Awaiting Verification" : "Paid") : "Unpaid"),
      paymentReference: opts.paymentReference || (isEwallet ? opts.id.replace("BR-", "") + "8801" : ""),
      items: items,
      subtotal: subtotal,
      shipping: shipping,
      total: subtotal + shipping,
      status: opts.status,
      createdAt: created.toISOString(),
      updatedAt: created.toISOString()
    };
  }

  function seedDemoData() {
    if (localStorage.getItem(KEY.seed) === "1") return;
    var users = getUsers();

    if (!users.length) {
      saveUsers([
        {
          id: "usr_admin_demo",
          name: "Nelvin Faustino",
          email: "admin@brimco.ph",
          phone: "09171234567",
          role: "admin",
          pass: hashPassword("admin123"),
          createdAt: nowISO()
        },
        {
          id: "usr_maria_demo",
          name: "Maria Santos",
          email: "demo@brimco.ph",
          phone: "09176543210",
          role: "customer",
          pass: hashPassword("demo123"),
          createdAt: nowISO()
        }
      ]);
    } else {
      var hasAdmin = users.some(function (u) { return u.role === "admin"; });
      if (!hasAdmin) {
        users.push({
          id: "usr_admin_demo",
          name: "Nelvin Faustino",
          email: "admin@brimco.ph",
          phone: "09171234567",
          role: "admin",
          pass: hashPassword("admin123"),
          createdAt: nowISO()
        });
        saveUsers(users);
      }
    }

    if (!getOrders().length) {
      saveOrders([
        buildSeedOrder({ id: "BR-704128", daysAgo: 13, status: "Delivered", userId: "usr_maria_demo", name: "Maria Santos", email: "demo@brimco.ph", phone: "0917 654 3210", address: "12 Mabini St., Brgy. Poblacion, Makati City", items: [["midnight-classic-snapback", 1], ["washed-sage-dad-hat", 1]], payment: "GCash" }),
        buildSeedOrder({ id: "BR-704129", daysAgo: 11, status: "Delivered", name: "Juan Dela Cruz", email: "juan.dc@example.com", phone: "0918 222 3344", address: "45 Rizal Ave., Brgy. San Roque, Quezon City", items: [["sunrise-trucker", 1]], payment: "Cash on Delivery" }),
        buildSeedOrder({ id: "BR-704130", daysAgo: 9, status: "Delivered", name: "Ana Reyes", email: "ana.reyes@example.com", phone: "0920 555 1122", address: "8 Katipunan Rd., Brgy. Milagrosa, Quezon City", items: [["cherry-retro-snapback", 2]], payment: "Maya" }),
        buildSeedOrder({ id: "BR-704131", daysAgo: 7, status: "Delivered", name: "Liza Mercado", email: "liza.m@example.com", phone: "0917 888 9090", address: "77 Ortigas Ave., Pasig City", items: [["harbor-denim-dad-hat", 1], ["rope-detail-trucker", 1]], payment: "GCash" }),
        buildSeedOrder({ id: "BR-704132", daysAgo: 6, status: "Cancelled", name: "Paolo Cruz", email: "paolo.cruz@example.com", phone: "0999 111 2233", address: "3 Bonifacio St., Cebu City", items: [["two-tone-court-snapback", 1]], payment: "Cash on Delivery" }),
        buildSeedOrder({ id: "BR-704133", daysAgo: 5, status: "Shipped", userId: "usr_maria_demo", name: "Maria Santos", email: "demo@brimco.ph", phone: "0917 654 3210", address: "12 Mabini St., Brgy. Poblacion, Makati City", items: [["terracotta-suede-5panel", 1]], payment: "GCash" }),
        buildSeedOrder({ id: "BR-704134", daysAgo: 4, status: "Delivered", name: "Carlo Diaz", email: "carlo.d@example.com", phone: "0916 404 5566", address: "19 Session Rd., Baguio City", items: [["jungle-camo-field-cap", 2]], payment: "Cash on Delivery" }),
        buildSeedOrder({ id: "BR-704135", daysAgo: 3, status: "Confirmed", userId: "usr_maria_demo", name: "Maria Santos", email: "demo@brimco.ph", phone: "0917 654 3210", address: "12 Mabini St., Brgy. Poblacion, Makati City", items: [["pine-performance-run-cap", 1]], payment: "Maya" }),
        buildSeedOrder({ id: "BR-704136", daysAgo: 2, status: "Pending", name: "Bea Lopez", email: "bea.lopez@example.com", phone: "0921 303 7788", address: "5 Luna St., Iloilo City", items: [["heavyweight-fitted-cap", 1], ["washed-sage-dad-hat", 1]], payment: "Cash on Delivery" }),
        buildSeedOrder({ id: "BR-704137", daysAgo: 1, status: "Pending", name: "Ryan Lim", email: "ryan.lim@example.com", phone: "0917 202 9090", address: "31 Osmeña Blvd., Cebu City", items: [["cloud-corduroy-5panel", 1]], payment: "GCash" }),
        buildSeedOrder({ id: "BR-704138", daysAgo: 0, status: "Pending", userId: "usr_maria_demo", name: "Maria Santos", email: "demo@brimco.ph", phone: "0917 654 3210", address: "12 Mabini St., Brgy. Poblacion, Makati City", items: [["rope-detail-trucker", 1]], payment: "GCash" })
      ]);
    }

    try { localStorage.setItem(KEY.seed, "1"); } catch (err) { /* ignore */ }
  }

  function resetDemo() {
    try {
      localStorage.removeItem(KEY.orders);
      localStorage.removeItem(KEY.promos);
      localStorage.removeItem(KEY.stock);
      localStorage.removeItem(KEY.resets);
      localStorage.removeItem(KEY.seed);
    } catch (err) { /* ignore */ }
    var cl = cloud();
    if (cl) cl.deleteAllOrders();
    seedDemoData();
  }

  /* ============================================================
     PUBLIC API
     ============================================================ */
  window.BRIMCO_DB = {
    STATUSES: STATUSES,
    peso: peso,
    isEmail: isEmail,
    isPhone: isPhone,

    getUsers: getUsers,
    getUserById: getUserById,
    findUserByEmail: findUserByEmail,
    currentUser: currentUser,

    signup: signup,
    login: login,
    logout: logout,
    changePassword: changePassword,
    requestPasswordReset: requestPasswordReset,
    resetPassword: resetPassword,

    getOrders: getOrders,
    getOrdersForUser: getOrdersForUser,
    createOrder: createOrder,
    updateOrderStatus: updateOrderStatus,
    updateOrderPayment: updateOrderPayment,
    PAYMENT_STATUSES: PAYMENT_STATUSES,

    listPromos: listPromos,
    validatePromo: validatePromo,

    getStock: getStock,
    getStockFor: getStockFor,
    setStock: setStock,
    adjustStock: adjustStock,

    seedDemoData: seedDemoData,
    resetDemo: resetDemo
  };

  seedDemoData();

  /* Cloud sync (Supabase) — resolve the auth session, pull remote
     state at boot; the "brimco:cloudsync" event lets the UI
     re-render fresh data. */
  if (window.BRIMCO_SUPABASE && window.BRIMCO_SUPABASE.available()) {
    if (window.BRIMCO_SUPABASE.bootSync) {
      window.BRIMCO_SUPABASE.bootSync();
    } else {
      window.BRIMCO_SUPABASE.pullAll();
    }
  }
})();
