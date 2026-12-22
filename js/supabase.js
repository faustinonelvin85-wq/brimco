/* ============================================================
   BRIMCO. — supabase.js
   Cloud sync layer between the shop (localStorage, js/store.js)
   and a Supabase project (https://supabase.com).

   Exposes window.BRIMCO_SUPABASE:
     available()      → true when configured + SDK loaded
     pullAll()        → fetch cloud rows into the local cache
     pushUser / pushOrder / pushStock / pushPromo / pushReset
     clearReset(email)
     status()         → { configured, connected, lastError }

   HOW IT WORKS
   - store.js keeps working exactly as before (synchronous,
     localStorage-backed). This layer mirrors every write to
     Supabase in the background (fire-and-forget) and pulls the
     cloud state once at boot.
   - First run against an empty project auto-seeds it from the
     local demo data (users, orders, stock, promos).
   - A "brimco:cloudsync" event fires after every successful
     pull so the UI can re-render fresh data.

   Every network call is guarded: if Supabase is unreachable the
   shop keeps working from localStorage.
   ============================================================ */

(function () {
  "use strict";

  var CONFIG = window.BRIMCO_SUPABASE_CONFIG || {};
  var TABLES = {
    users: "brimco_users",
    orders: "brimco_orders",
    stock: "brimco_stock",
    promos: "brimco_promos",
    resets: "brimco_resets"
  };

  var client = null;
  var lastError = null;
  var pulled = false;

  function configured() {
    return !!(CONFIG.enabled &&
      CONFIG.url && CONFIG.url.indexOf("YOUR_") !== 0 &&
      CONFIG.anonKey && CONFIG.anonKey.indexOf("YOUR_") !== 0);
  }

  function available() {
    if (!configured()) return false;
    if (typeof window.supabase === "undefined" || !window.supabase.createClient) {
      console.warn("BRIMCO_SUPABASE: SDK not loaded.");
      return false;
    }
    return true;
  }

  function getClient() {
    if (!client) {
      client = window.supabase.createClient(CONFIG.url, CONFIG.anonKey);
    }
    return client;
  }

  function notify() {
    try { window.dispatchEvent(new CustomEvent("brimco:cloudsync")); } catch (err) { /* ignore */ }
  }

  /* Guarded wrapper — never rejects, never blocks the caller. */
  function guarded(label, fn) {
    if (!available()) return Promise.resolve({ ok: false, reason: "not-configured" });
    try {
      return fn(getClient()).then(
        function (res) {
          if (res && res.error) {
            lastError = label + ": " + res.error.message;
            console.warn("BRIMCO_SUPABASE:", lastError);
            return { ok: false, error: res.error };
          }
          lastError = null;
          return { ok: true, data: res ? res.data : null };
        },
        function (err) {
          lastError = label + ": " + (err && err.message ? err.message : "network error");
          console.warn("BRIMCO_SUPABASE:", lastError);
          return { ok: false, error: err };
        }
      );
    } catch (err) {
      lastError = label + ": unexpected error";
      console.warn("BRIMCO_SUPABASE:", lastError, err);
      return Promise.resolve({ ok: false, error: err });
    }
  }

  /* ============================================================
     ROW MAPPERS — Supabase columns ⇆ store.js shapes
     ============================================================ */
  function userToRow(u) {
    return {
      id: u.id, name: u.name, email: u.email,
      phone: u.phone || "", role: u.role || "customer",
      pass: u.pass || "", created_at: u.createdAt || new Date().toISOString()
    };
  }
  function rowToUser(r) {
    return {
      id: r.id, name: r.name, email: r.email,
      phone: r.phone || "", role: r.role || "customer",
      pass: r.pass || "", createdAt: r.created_at
    };
  }

  function orderToRow(o) {
    var c = o.customer || {};
    return {
      id: o.id, user_id: o.userId || null,
      customer_name: c.name || "Guest",
      customer_email: c.email || "",
      customer_phone: c.phone || "",
      customer_address: c.address || "",
      payment: o.payment || "Cash on Delivery",
      payment_status: o.paymentStatus || "Unpaid",
      payment_reference: o.paymentReference || "",
      items: o.items || [],
      subtotal: o.subtotal || 0, discount: o.discount || 0,
      promo: o.promo || "", shipping: o.shipping || 0,
      total: o.total || 0, status: o.status || "Pending",
      stock_restored: !!o.stockRestored,
      created_at: o.createdAt || new Date().toISOString(),
      updated_at: o.updatedAt || o.createdAt || new Date().toISOString()
    };
  }
  function rowToOrder(r) {
    return {
      id: r.id, userId: r.user_id || null,
      customer: {
        name: r.customer_name || "Guest",
        email: r.customer_email || "",
        phone: r.customer_phone || "",
        address: r.customer_address || ""
      },
      payment: r.payment || "Cash on Delivery",
      paymentStatus: r.payment_status || "Unpaid",
      paymentReference: r.payment_reference || "",
      items: Array.isArray(r.items) ? r.items : [],
      subtotal: Number(r.subtotal) || 0,
      discount: Number(r.discount) || 0,
      promo: r.promo || "",
      shipping: Number(r.shipping) || 0,
      total: Number(r.total) || 0,
      status: r.status || "Pending",
      stockRestored: !!r.stock_restored,
      createdAt: r.created_at,
      updatedAt: r.updated_at || r.created_at
    };
  }

  function promoToRow(p) {
    return {
      code: p.code, label: p.label || "",
      type: p.type || "percent", value: p.value || 0,
      min_subtotal: p.minSubtotal || 0,
      free_ship: !!p.freeShip, active: p.active !== false
    };
  }
  function rowToPromo(r) {
    return {
      code: r.code, label: r.label || "",
      type: r.type || "percent", value: Number(r.value) || 0,
      minSubtotal: Number(r.min_subtotal) || 0,
      freeShip: !!r.free_ship, active: r.active !== false
    };
  }

  /* ============================================================
     PUSH — called by store.js after every local write
     ============================================================ */
  function pushUser(user) {
    return guarded("pushUser", function (c) {
      return c.from(TABLES.users).upsert(userToRow(user), { onConflict: "id" });
    });
  }

  function pushOrder(order) {
    return guarded("pushOrder", function (c) {
      return c.from(TABLES.orders).upsert(orderToRow(order), { onConflict: "id" });
    });
  }

  function pushStock(productId, qty) {
    return guarded("pushStock", function (c) {
      return c.from(TABLES.stock).upsert({
        product_id: productId, qty: Math.max(0, parseInt(qty, 10) || 0),
        updated_at: new Date().toISOString()
      }, { onConflict: "product_id" });
    });
  }

  function pushPromo(promo) {
    return guarded("pushPromo", function (c) {
      return c.from(TABLES.promos).upsert(promoToRow(promo), { onConflict: "code" });
    });
  }

  function pushReset(email, entry) {
    return guarded("pushReset", function (c) {
      return c.from(TABLES.resets).upsert({
        email: String(email).toLowerCase(),
        code: String(entry.code),
        expires_at: new Date(entry.expiresAt).toISOString()
      }, { onConflict: "email" });
    });
  }

  function clearReset(email) {
    return guarded("clearReset", function (c) {
      return c.from(TABLES.resets).delete().eq("email", String(email).toLowerCase());
    });
  }

  function deleteAllOrders() {
    return guarded("deleteAllOrders", function (c) {
      return c.from(TABLES.orders).delete().neq("id", "");
    });
  }

  function pushAllStock(map) {
    return guarded("pushAllStock", function (c) {
      var rows = Object.keys(map || {}).map(function (pid) {
        return { product_id: pid, qty: Math.max(0, parseInt(map[pid], 10) || 0), updated_at: new Date().toISOString() };
      });
      if (!rows.length) return Promise.resolve({ data: null });
      return c.from(TABLES.stock).upsert(rows, { onConflict: "product_id" });
    });
  }

  /* ============================================================
     PULL — boot-time sync (cloud wins, auto-seeds empty tables)
     ============================================================ */
  function pullTable(key) {
    return guarded("pull." + key, function (c) {
      return c.from(TABLES[key]).select("*");
    });
  }

  function pullAll() {
    return Promise.all([pullTable("users"), pullTable("orders"), pullTable("stock"), pullTable("promos"), pullTable("resets")])
      .then(function (results) {
        var users = results[0], orders = results[1], stock = results[2], promos = results[3], resets = results[4];
        var changed = false;

        /* USERS — cloud wins. With Supabase Auth the cloud only
           ever returns the signed-in user's own row (or all rows
           for admins); merge, never seed from local. */
        if (users.ok && users.data && users.data.length) {
          var localUsers = readJSON("brimco.users.v1", []);
          users.data.map(rowToUser).forEach(function (ru) {
            var idx = localUsers.findIndex(function (lu) { return lu.id === ru.id; });
            if (idx === -1) localUsers.push(ru);
            else localUsers[idx] = ru;
          });
          writeJSON("brimco.users.v1", localUsers);
          changed = true;
        }

        /* ORDERS — cloud wins. */
        if (orders.ok && orders.data && orders.data.length) {
          var localOrders = readJSON("brimco.orders.v1", []);
          var remoteOrders = orders.data.map(rowToOrder);
          remoteOrders.forEach(function (ro) {
            var idx = localOrders.findIndex(function (lo) { return lo.id === ro.id; });
            if (idx === -1) localOrders.push(ro);
            else localOrders[idx] = ro;
          });
          writeJSON("brimco.orders.v1", localOrders);
          changed = true;
        }

        /* STOCK — cloud wins; seed cloud when the table is empty. */
        if (stock.ok && stock.data) {
          if (stock.data.length) {
            var localStock = readJSON("brimco.stock.v1", {});
            stock.data.forEach(function (r) {
              localStock[r.product_id] = Math.max(0, Number(r.qty) || 0);
            });
            writeJSON("brimco.stock.v1", localStock);
            changed = true;
          } else {
            var ls = readJSON("brimco.stock.v1", null);
            if (ls && Object.keys(ls).length) pushAllStock(ls);
          }
        }

        /* PROMOS — cloud wins; seed cloud when empty. */
        if (promos.ok && promos.data) {
          if (promos.data.length) {
            writeJSON("brimco.promos.v1", promos.data.map(rowToPromo));
            changed = true;
          } else {
            var lp = readJSON("brimco.promos.v1", []);
            if (lp && lp.length) lp.forEach(function (p) { pushPromo(p); });
          }
        }

        /* RESETS — short-lived, cloud wins. */
        if (resets.ok && resets.data) {
          var map = {};
          var now = Date.now();
          resets.data.forEach(function (r) {
            if (new Date(r.expires_at).getTime() > now) {
              map[r.email] = { code: r.code, expiresAt: new Date(r.expires_at).getTime() };
            }
          });
          writeJSON("brimco.resets.v1", map);
        }

        pulled = true;
        if (changed) notify();
        return { ok: true, changed: changed };
      });
  }

  /* ---------- tiny JSON helpers (mirror store.js read/write) ---------- */
  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v === null || v === undefined ? fallback : v;
    } catch (err) {
      return fallback;
    }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* ignore */ }
  }

  function status() {
    return {
      configured: configured(),
      sdkLoaded: typeof window.supabase !== "undefined" && !!window.supabase.createClient,
      pulled: pulled,
      lastError: lastError
    };
  }

  /* ============================================================
     AUTH — Supabase Auth (email + password)
     Falls back to nothing when unconfigured; store.js keeps its
     own local demo auth in that case.
     ============================================================ */
  function authError(msg) {
    var m = String(msg || "");
    if (/Invalid login credentials/i.test(m)) return "Incorrect email or password.";
    if (/already registered/i.test(m)) return "An account with that email already exists. Try signing in.";
    if (/Email not confirmed/i.test(m)) return "Please confirm your email first (check your inbox).";
    if (/rate limit/i.test(m)) return "Too many attempts — please wait a minute and try again.";
    return m || "Something went wrong. Please try again.";
  }

  function isAdminEmail(email) {
    var list = CONFIG.adminEmails || [];
    var target = String(email || "").toLowerCase();
    return list.some(function (e) { return String(e).toLowerCase() === target; });
  }

  function mergeCachedUser(user) {
    var users = readJSON("brimco.users.v1", []);
    var idx = users.findIndex(function (u) { return u.id === user.id; });
    if (idx === -1) users.push(user);
    else users[idx] = user;
    writeJSON("brimco.users.v1", users);
  }

  function profileRow(user) {
    return {
      id: user.id, name: user.name, email: user.email,
      phone: user.phone || "", role: user.role || "customer",
      pass: "", created_at: user.createdAt || new Date().toISOString()
    };
  }

  /* Build the local user shape from an auth session + profile row. */
  function userFromSession(sess, prof) {
    return {
      id: sess.user.id,
      name: (prof && prof.name) || (sess.user.user_metadata && sess.user.user_metadata.name) || sess.user.email,
      email: sess.user.email,
      phone: (prof && prof.phone) || (sess.user.user_metadata && sess.user.user_metadata.phone) || "",
      role: (prof && prof.role) || (isAdminEmail(sess.user.email) ? "admin" : "customer"),
      createdAt: sess.user.created_at
    };
  }

  function setLocalSession(user) {
    mergeCachedUser(user);
    writeJSON("brimco.session.v1", { userId: user.id, at: new Date().toISOString() });
  }

  function clearLocalSession() {
    try { localStorage.removeItem("brimco.session.v1"); } catch (err) { /* ignore */ }
  }

  function authClient() {
    return getClient().auth;
  }

  function signUpAccount(payload) {
    if (!available()) return Promise.resolve({ ok: false, reason: "not-configured" });
    return guarded("auth.signUp", function () {
      return authClient().signUp({
        email: String(payload.email).toLowerCase(),
        password: String(payload.password),
        options: { data: { name: payload.name, phone: payload.phone || "" } }
      });
    }).then(function (res) {
      if (!res.ok) return { ok: false, error: authError(res.error && res.error.message) };
      var data = res.data;
      if (!data || !data.user) return { ok: false, error: "Signup failed — please try again." };
      var role = isAdminEmail(data.user.email) ? "admin" : "customer";
      var user = {
        id: data.user.id,
        name: payload.name,
        email: String(payload.email).toLowerCase(),
        phone: payload.phone || "",
        role: role,
        createdAt: data.user.created_at || new Date().toISOString()
      };
      if (data.session) {
        /* email confirmation disabled — user is signed in right away */
        setLocalSession(user);
        pushUser(user);
        return { ok: true, user: user };
      }
      /* email confirmation required — user must click the link first */
      return { ok: true, needsConfirm: true, user: user };
    });
  }

  function signIn(email, pass) {
    if (!available()) return Promise.resolve({ ok: false, reason: "not-configured" });
    return guarded("auth.signIn", function () {
      return authClient().signInWithPassword({
        email: String(email).toLowerCase(),
        password: String(pass)
      });
    }).then(function (res) {
      if (!res.ok) return { ok: false, error: authError(res.error && res.error.message) };
      var sess = res.data;
      if (!sess || !sess.session) return { ok: false, error: "Sign-in failed — please try again." };
      /* fetch the profile row; create it on first sign-in */
      return getClient().from("brimco_users").select("*").eq("id", sess.user.id).maybeSingle()
        .then(function (pr) {
          var prof = pr && pr.data ? pr.data : null;
          var user = userFromSession(sess, prof);
          setLocalSession(user);
          if (!prof) {
            /* first sign-in — insert the profile (allowed by RLS: own row) */
            pushUser(user);
          }
          return { ok: true, user: user };
        });
    });
  }

  function signOut() {
    clearLocalSession();
    if (!available()) return Promise.resolve({ ok: true });
    return guarded("auth.signOut", function () {
      return authClient().signOut();
    }).then(function (res) {
      return { ok: !!res.ok };
    });
  }

  function requestResetEmail(email) {
    if (!available()) return Promise.resolve({ ok: false, reason: "not-configured" });
    return guarded("auth.reset", function () {
      return authClient().resetPasswordForEmail(String(email).toLowerCase(), {
        redirectTo: window.location.origin + window.location.pathname
      });
    }).then(function (res) {
      if (!res.ok) return { ok: false, error: authError(res.error && res.error.message) };
      return { ok: true, emailed: true };
    });
  }

  function verifyResetAndUpdate(email, code, newPass) {
    if (!available()) return Promise.resolve({ ok: false, reason: "not-configured" });
    return guarded("auth.verifyOtp", function () {
      return authClient().verifyOtp({
        email: String(email).toLowerCase(),
        token: String(code).trim(),
        type: "recovery"
      });
    }).then(function (res) {
      if (!res.ok) {
        var msg = String((res.error && res.error.message) || "");
        if (/expired|invalid/i.test(msg)) return { ok: false, error: "That code is invalid or has expired. Request a new one." };
        return { ok: false, error: authError(msg) };
      }
      return guarded("auth.updatePassword", function () {
        return authClient().updateUser({ password: String(newPass) });
      }).then(function (up) {
        if (!up.ok) return { ok: false, error: authError(up.error && up.error.message) };
        return { ok: true, message: "Password updated. You can sign in now." };
      });
    });
  }

  function updatePasswordCloud(newPass) {
    if (!available()) return Promise.resolve({ ok: false, reason: "not-configured" });
    return guarded("auth.updatePassword", function () {
      return authClient().updateUser({ password: String(newPass) });
    }).then(function (res) {
      if (!res.ok) return { ok: false, error: authError(res.error && res.error.message) };
      return { ok: true, message: "Password changed successfully." };
    });
  }

  /* Server-side atomic order via the place_order() RPC. */
  function placeOrderRPC(payload) {
    if (!available()) return Promise.resolve({ ok: false, reason: "not-configured" });
    return guarded("rpc.place_order", function (c) {
      return c.rpc("place_order", { payload: payload });
    }).then(function (res) {
      if (!res.ok) return { ok: false, error: authError(res.error && res.error.message) };
      var body = res.data;
      if (!body || body.ok === false) {
        return { ok: false, error: (body && body.error) || "The order could not be placed." };
      }
      return { ok: true, order: body.order };
    });
  }

  /* Boot sync: resolve the current auth session, then pull data. */
  function authSync() {
    if (!available()) return Promise.resolve({ ok: false, reason: "not-configured" });
    return guarded("auth.getSession", function () {
      return authClient().getSession();
    }).then(function (res) {
      var sess = res.ok && res.data ? res.data.session : null;
      if (!sess) {
        clearLocalSession();
        return { ok: true, signedIn: false };
      }
      return getClient().from("brimco_users").select("*").eq("id", sess.user.id).maybeSingle()
        .then(function (pr) {
          var user = userFromSession(sess, pr && pr.data ? pr.data : null);
          setLocalSession(user);
          return { ok: true, signedIn: true, user: user };
        });
    });
  }

  function bootSync() {
    if (!available()) return Promise.resolve({ ok: false });
    return authSync().then(function (r) {
      return pullAll().then(function (p) {
        return { ok: true, signedIn: !!(r && r.signedIn), changed: !!(p && p.changed) };
      });
    });
  }

  window.BRIMCO_SUPABASE = {
    available: available,
    pullAll: pullAll,
    bootSync: bootSync,
    authSync: authSync,
    signUpAccount: signUpAccount,
    signIn: signIn,
    signOut: signOut,
    requestResetEmail: requestResetEmail,
    verifyResetAndUpdate: verifyResetAndUpdate,
    updatePasswordCloud: updatePasswordCloud,
    placeOrderRPC: placeOrderRPC,
    pushUser: pushUser,
    pushOrder: pushOrder,
    pushStock: pushStock,
    pushAllStock: pushAllStock,
    pushPromo: pushPromo,
    pushReset: pushReset,
    clearReset: clearReset,
    deleteAllOrders: deleteAllOrders,
    status: status
  };
})();
