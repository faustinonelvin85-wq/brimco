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
    seed: "brimco.seed.v1"
  };

  var STATUSES = ["Pending", "Confirmed", "Shipped", "Delivered", "Cancelled"];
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
    return { ok: true, user: publicUser(user) };
  }

  function login(email, password) {
    var user = findUserByEmail(email);
    if (!user) return { ok: false, error: "No account found for that email. Create one first." };
    if (user.pass !== hashPassword(password)) return { ok: false, error: "Incorrect password. Please try again." };
    write(KEY.session, { userId: user.id, at: nowISO() });
    return { ok: true, user: publicUser(user) };
  }

  function logout() {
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

    var subtotal = items.reduce(function (sum, item) { return sum + item.price * item.qty; }, 0);
    var shipping = shippingFor(subtotal);
    var user = currentUser();
    var customer = payload.customer || {};
    var now = nowISO();
    var list = getOrders();

    var order = {
      id: makeOrderId(list),
      userId: payload.userId || (user ? user.id : null),
      customer: {
        name: String(customer.name || (user ? user.name : "") || "Guest").trim(),
        email: normaliseEmail(customer.email || (user ? user.email : "")),
        phone: String(customer.phone || (user ? user.phone : "") || "").trim(),
        address: String(customer.address || "").trim()
      },
      payment: String(payload.payment || "Cash on Delivery"),
      items: items,
      subtotal: subtotal,
      shipping: shipping,
      total: subtotal + shipping,
      status: STATUSES.indexOf(payload.status) !== -1 ? payload.status : "Pending",
      createdAt: now,
      updatedAt: now
    };

    list.push(order);
    saveOrders(list);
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
    order.status = status;
    order.updatedAt = nowISO();
    saveOrders(list);
    return true;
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
    return {
      id: opts.id,
      userId: opts.userId || null,
      customer: {
        name: opts.name,
        email: opts.email || "",
        phone: opts.phone || "0917 123 4567",
        address: opts.address || "Quezon City, Metro Manila"
      },
      payment: opts.payment || "Cash on Delivery",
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
      localStorage.removeItem(KEY.seed);
    } catch (err) { /* ignore */ }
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

    getOrders: getOrders,
    getOrdersForUser: getOrdersForUser,
    createOrder: createOrder,
    updateOrderStatus: updateOrderStatus,

    seedDemoData: seedDemoData,
    resetDemo: resetDemo
  };

  seedDemoData();
})();
