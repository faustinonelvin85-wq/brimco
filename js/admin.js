/* ============================================================
   BRIMCO. — admin.js
   Admin dashboard logic: login gate, sales monitoring,
   sales records (orders), customers, status management,
   CSV export and demo data controls.
   Uses BRIMCO_DB (js/store.js).
   ============================================================ */

(function () {
  "use strict";

  var DB = window.BRIMCO_DB;
  if (!DB) return;

  var STATUSES = DB.STATUSES;
  var PAYMENT_STATUSES = DB.PAYMENT_STATUSES || ["Unpaid", "Awaiting Verification", "Paid"];
  var STATUS_CLASS = {
    Pending: "st-pending",
    Confirmed: "st-confirmed",
    Shipped: "st-shipped",
    Delivered: "st-delivered",
    Cancelled: "st-cancelled"
  };
  var PAY_CLASS = {
    "Paid": "pay-paid",
    "Awaiting Verification": "pay-await",
    "Unpaid": "pay-unpaid"
  };

  var VALID_VIEWS = { overview: 1, orders: 1, customers: 1, products: 1 };
  var VIEW_META = {
    overview: { title: "Overview", eyebrow: "Sales monitoring" },
    orders: { title: "Orders", eyebrow: "Sales records" },
    customers: { title: "Customers", eyebrow: "People" },
    products: { title: "Products & stock", eyebrow: "Inventory" }
  };

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function peso(n) { return "₱" + Number(n || 0).toLocaleString("en-PH"); }

  function compactPeso(n) {
    if (n >= 1000000) return "₱" + (n / 1000000).toFixed(1) + "M";
    if (n >= 1000) return "₱" + (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k";
    return "₱" + Number(n || 0).toLocaleString("en-PH");
  }

  function formatDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "—";
    return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  }

  function formatDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "—";
    return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }) +
      " · " + d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
  }

  function statusPill(status) {
    return '<span class="status-pill ' + (STATUS_CLASS[status] || "st-pending") + '">' + escapeHtml(status) + "</span>";
  }

  function payStatusOf(order) {
    return order.paymentStatus || "Unpaid";
  }

  function payStatusPill(order) {
    var st = payStatusOf(order);
    return '<span class="status-pill pay-pill ' + (PAY_CLASS[st] || "pay-unpaid") + '">' + escapeHtml(st) + "</span>";
  }

  function itemsLabel(order, max) {
    var parts = order.items.map(function (i) { return i.name + " × " + i.qty; });
    if (!max || parts.length <= max) return parts.join(", ");
    return parts.slice(0, max).join(", ") + " +" + (parts.length - max) + " more";
  }

  function sum(list, fn) {
    return list.reduce(function (s, item) { return s + fn(item); }, 0);
  }

  function activeOrders() {
    return DB.getOrders().filter(function (o) { return o.status !== "Cancelled"; });
  }

  /* ---------- state ---------- */
  var state = {
    view: "overview",
    filters: { query: "", status: "All", payment: "All", payStatus: "All" },
    editingOrderId: null
  };

  /* ---------- elements ---------- */
  var gate = $("#adminGate");
  var shell = $("#adminShell");
  var gateLogin = $("#gateLogin");
  var gateDenied = $("#gateDenied");
  var gateMsg = $("#gateMsg");
  var orderModal = $("#orderModal");

  /* ============================================================
     TOASTS
     ============================================================ */
  function toast(message) {
    var wrap = $("#toasts");
    var el = document.createElement("div");
    el.className = "toast";
    el.innerHTML =
      '<span class="toast-icon" aria-hidden="true">' +
        '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' +
      "</span><span>" + escapeHtml(message) + "</span>";
    wrap.appendChild(el);
    while (wrap.children.length > 3) wrap.removeChild(wrap.firstElementChild);
    setTimeout(function () {
      el.classList.add("out");
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
    }, 2400);
  }

  /* ============================================================
     LOGIN GATE
     ============================================================ */
  function setGateMessage(msg) {
    gateMsg.textContent = msg || "";
    gateMsg.hidden = !msg;
  }

  function syncGate() {
    var user = DB.currentUser();
    if (user && user.role === "admin") {
      gate.hidden = true;
      shell.hidden = false;
      $("#adminUserName").textContent = user.name || "Admin";
      $("#adminUserEmail").textContent = user.email || "";
      $("#adminAvatar").textContent = String(user.name || "A").trim().charAt(0).toUpperCase() || "A";
      setGateMessage("");
      renderAll();
    } else {
      shell.hidden = true;
      gate.hidden = false;
      if (user) {
        gateLogin.hidden = true;
        gateDenied.hidden = false;
        setGateMessage("");
      } else {
        gateLogin.hidden = false;
        gateDenied.hidden = true;
      }
    }
  }

  $("#adminLoginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var email = $("#adEmail").value;
    var pass = $("#adPass").value;
    if (!DB.isEmail(email)) return setGateMessage("Please enter a valid admin email address.");
    if (!pass) return setGateMessage("Please enter your password.");
    var btn = $("#adminLoginForm").querySelector("button[type=submit], button");
    var original = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Signing in…"; }
    Promise.resolve(DB.login(email, pass)).then(function (res) {
      if (btn) { btn.disabled = false; btn.textContent = original; }
      if (!res.ok) return setGateMessage(res.error);
      if (res.user.role !== "admin") {
        DB.logout();
        return setGateMessage("That account doesn't have admin access. Customer accounts should sign in from the storefront.");
      }
      $("#adminLoginForm").reset();
      syncGate();
      toast("Welcome back, " + String(res.user.name || "Admin").split(/\s+/)[0] + "!");
    }).catch(function (err) {
      if (btn) { btn.disabled = false; btn.textContent = original; }
      setGateMessage((err && err.message) || "Something went wrong. Please try again.");
    });
  });

  $("#gateSwitchBtn").addEventListener("click", function () {
    DB.logout();
    syncGate();
    setGateMessage("");
    var emailInput = $("#adEmail");
    if (emailInput) emailInput.focus();
  });

  $("#adminSignOut").addEventListener("click", function () {
    DB.logout();
    syncGate();
    toast("Signed out of the dashboard.");
  });

  /* ============================================================
     VIEWS
     ============================================================ */
  function setView(name) {
    if (!VALID_VIEWS[name]) name = "overview";
    state.view = name;
    var meta = VIEW_META[name];
    $("#viewTitle").textContent = meta.title;
    $("#viewEyebrow").textContent = meta.eyebrow;
    ["overview", "orders", "customers", "products"].forEach(function (v) {
      var el = document.getElementById("view" + v.charAt(0).toUpperCase() + v.slice(1));
      if (el) el.hidden = v !== name;
    });
    $$(".side-link").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.view === name);
    });
    if (name === "products") renderProductsView();
  }

  $$(".side-link").forEach(function (btn) {
    btn.addEventListener("click", function () { setView(btn.dataset.view); });
  });

  $("#viewAllOrdersBtn").addEventListener("click", function () {
    setView("orders");
    var search = $("#orderSearch");
    if (search) search.focus();
  });

  /* ============================================================
     OVERVIEW: KPIs
     ============================================================ */
  function renderKPIs() {
    var orders = DB.getOrders();
    var active = orders.filter(function (o) { return o.status !== "Cancelled"; });
    var revenue = sum(active, function (o) { return o.total; });
    var delivered = orders.filter(function (o) { return o.status === "Delivered"; });
    var cancelled = orders.filter(function (o) { return o.status === "Cancelled"; });
    var needsAction = orders.filter(function (o) { return o.status === "Pending" || o.status === "Confirmed"; });
    var shipped = orders.filter(function (o) { return o.status === "Shipped"; });
    var toVerify = orders.filter(function (o) {
      return payStatusOf(o) === "Awaiting Verification" && o.status !== "Cancelled";
    });
    var customers = DB.getUsers().filter(function (u) { return u.role === "customer"; });
    var buyingCustomers = customers.filter(function (u) {
      return orders.some(function (o) { return o.userId === u.id; });
    });
    var avg = active.length ? Math.round(revenue / active.length) : 0;

    var cards = [
      {
        label: "Total revenue",
        value: peso(revenue),
        sub: "From " + active.length + (active.length === 1 ? " order" : " orders") + " · excludes cancelled",
        accent: true
      },
      {
        label: "Total orders",
        value: String(orders.length),
        sub: delivered.length + " delivered · " + cancelled.length + " cancelled"
      },
      {
        label: "Avg. order value",
        value: peso(avg),
        sub: "Across non-cancelled orders"
      },
      {
        label: "Needs action",
        value: String(needsAction.length),
        sub: needsAction.length
          ? "Pending / confirmed · " + shipped.length + " in transit"
          : "All caught up" + (shipped.length ? " · " + shipped.length + " in transit" : "")
      },
      {
        label: "Verify payments",
        value: String(toVerify.length),
        sub: toVerify.length ? "E-wallet refs waiting for review" : "No payments waiting for review",
        accent: toVerify.length > 0
      },
      {
        label: "Customers",
        value: String(customers.length),
        sub: buyingCustomers.length + " have placed orders"
      }
    ];

    $("#kpiGrid").innerHTML = cards.map(function (c) {
      return (
        '<article class="kpi">' +
          '<p class="kpi-label">' + escapeHtml(c.label) + "</p>" +
          '<p class="kpi-value' + (c.accent ? " accent" : "") + '">' + escapeHtml(c.value) + "</p>" +
          '<p class="kpi-sub">' + escapeHtml(c.sub) + "</p>" +
        "</article>"
      );
    }).join("");
  }

  /* ============================================================
     OVERVIEW: 7-day sales chart
     ============================================================ */
  function dayKey(d) {
    return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate();
  }

  function renderChart() {
    var active = activeOrders();
    var days = [];
    for (var i = 6; i >= 0; i -= 1) {
      var d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      days.push(d);
    }

    var buckets = days.map(function (day) {
      var key = dayKey(day);
      var total = sum(active.filter(function (o) {
        var od = new Date(o.createdAt);
        return dayKey(od) === key;
      }), function (o) { return o.total; });
      return { date: day, total: total };
    });

    var max = Math.max.apply(null, buckets.map(function (b) { return b.total; }).concat([1]));
    var weekTotal = sum(buckets, function (b) { return b.total; });

    $("#chartTotal").textContent = peso(weekTotal) + " in sales over the last 7 days";
    $("#salesChart").innerHTML = buckets.map(function (b, idx) {
      var px = b.total ? Math.max(8, Math.round((b.total / max) * 128)) : 4;
      var dayLabel = idx === 6 ? "Today" : b.date.toLocaleDateString("en-PH", { weekday: "short" });
      var valueLabel = b.total ? compactPeso(b.total) : "—";
      return (
        '<div class="chart-col" title="' + escapeHtml(dayLabel + ": " + peso(b.total)) + '">' +
          '<span class="chart-val">' + escapeHtml(valueLabel) + "</span>" +
          '<span class="chart-bar' + (b.total ? "" : " is-empty") + '" style="height:' + px + 'px"></span>' +
          '<span class="chart-day">' + escapeHtml(dayLabel) + "</span>" +
        "</div>"
      );
    }).join("");
  }

  /* ============================================================
     OVERVIEW: payment mix
     ============================================================ */
  function renderMix() {
    var active = activeOrders();
    var methods = ["Cash on Delivery", "GCash", "Maya"];
    active.forEach(function (o) {
      if (methods.indexOf(o.payment) === -1) methods.push(o.payment);
    });
    var totalCount = active.length || 1;

    $("#paymentMix").innerHTML = methods.map(function (method) {
      var list = active.filter(function (o) { return o.payment === method; });
      var count = list.length;
      var amount = sum(list, function (o) { return o.total; });
      var pct = Math.round((count / totalCount) * 100);
      var name = method === "Cash on Delivery" ? "COD" : method;
      return (
        '<div class="mix-row">' +
          '<span class="mix-name">' + escapeHtml(name) + "</span>" +
          '<span class="mix-track"><span class="mix-fill" style="width:' + pct + '%"></span></span>' +
          '<span class="mix-num">' + count + " <small>· " + escapeHtml(peso(amount)) + "</small></span>" +
        "</div>"
      );
    }).join("");
  }

  /* ============================================================
     ORDER ROWS
     ============================================================ */
  function emptyRow(colSpan, message) {
    return '<tr><td class="cell-empty" colspan="' + colSpan + '">' + escapeHtml(message) + "</td></tr>";
  }

  function recentRowHTML(order) {
    return (
      "<tr>" +
        '<td class="cell-id">#' + escapeHtml(order.id) + "</td>" +
        '<td class="customer-cell"><strong>' + escapeHtml(order.customer.name) + "</strong>" +
          "<small>" + escapeHtml(order.customer.email || order.customer.phone || "") + "</small></td>" +
        '<td class="items-cell">' + escapeHtml(itemsLabel(order, 2)) + "</td>" +
        '<td class="cell-money">' + escapeHtml(peso(order.total)) + "</td>" +
        "<td>" + statusPill(order.status) + "</td>" +
        '<td class="cell-muted">' + escapeHtml(formatDate(order.createdAt)) + "</td>" +
        '<td><button type="button" class="row-btn" data-order-id="' + escapeHtml(order.id) + '">Manage</button></td>' +
      "</tr>"
    );
  }

  function renderRecentOrders() {
    var orders = DB.getOrders().slice(0, 5);
    var body = $("#recentOrdersTable tbody");
    body.innerHTML = orders.length
      ? orders.map(recentRowHTML).join("")
      : emptyRow(7, "No orders yet. Orders placed from the storefront will show up here.");
  }

  function renderKPIsIfVisible() { /* helper kept for readability */ }

  function orderRowHTML(order) {
    return (
      "<tr>" +
        '<td class="cell-id">#' + escapeHtml(order.id) + "</td>" +
        '<td class="cell-muted">' + escapeHtml(formatDate(order.createdAt)) + "</td>" +
        '<td class="customer-cell"><strong>' + escapeHtml(order.customer.name) + "</strong>" +
          "<small>" + escapeHtml(order.customer.email || order.customer.phone || "") + "</small></td>" +
        '<td class="items-cell">' + escapeHtml(itemsLabel(order, 2)) + "</td>" +
        '<td class="cell-muted">' + escapeHtml(order.payment) + "<br>" + payStatusPill(order) + "</td>" +
        '<td class="cell-money">' + escapeHtml(peso(order.total)) + "</td>" +
        "<td>" + statusPill(order.status) + "</td>" +
        '<td><button type="button" class="row-btn" data-order-id="' + escapeHtml(order.id) + '">Manage</button></td>' +
      "</tr>"
    );
  }

  function filteredOrders() {
    var q = state.filters.query.trim().toLowerCase();
    var terms = q ? q.split(/\s+/) : [];
    return DB.getOrders().filter(function (o) {
      if (state.filters.status !== "All" && o.status !== state.filters.status) return false;
      if (state.filters.payment !== "All" && o.payment !== state.filters.payment) return false;
      if (state.filters.payStatus !== "All" && payStatusOf(o) !== state.filters.payStatus) return false;
      if (!terms.length) return true;
      var hay = [
        o.id,
        o.customer.name,
        o.customer.email,
        o.customer.phone,
        o.customer.address,
        o.payment,
        payStatusOf(o),
        o.paymentReference || "",
        o.status,
        o.items.map(function (i) { return i.name; }).join(" ")
      ].join(" ").toLowerCase();
      return terms.every(function (term) { return hay.indexOf(term) !== -1; });
    });
  }

  function renderOrders() {
    var list = filteredOrders();
    var all = DB.getOrders();
    var body = $("#ordersTable tbody");
    $("#ordersCountLabel").textContent = list.length === all.length
      ? all.length + (all.length === 1 ? " order on record" : " orders on record")
      : "Showing " + list.length + " of " + all.length + " orders";
    body.innerHTML = list.length
      ? list.map(orderRowHTML).join("")
      : emptyRow(8, all.length ? "No orders match your filters." : "No orders yet.");
  }

  /* ============================================================
     CUSTOMERS
     ============================================================ */
  function renderCustomers() {
    var orders = DB.getOrders();
    var customers = DB.getUsers().filter(function (u) { return u.role === "customer"; });
    var body = $("#customersTable tbody");

    $("#customersCountLabel").textContent = customers.length
      ? customers.length + (customers.length === 1 ? " registered account" : " registered accounts")
      : "No registered customer accounts yet";

    if (!customers.length) {
      body.innerHTML = emptyRow(6, "No customer accounts yet. Sign-ups from the storefront appear here.");
      return;
    }

    body.innerHTML = customers.map(function (u) {
      var mine = orders.filter(function (o) { return o.userId === u.id; });
      var spent = sum(mine.filter(function (o) { return o.status !== "Cancelled"; }), function (o) { return o.total; });
      return (
        "<tr>" +
          '<td class="customer-cell"><strong>' + escapeHtml(u.name) + "</strong></td>" +
          '<td class="cell-muted">' + escapeHtml(u.email) + "</td>" +
          '<td class="cell-muted">' + escapeHtml(u.phone || "—") + "</td>" +
          '<td class="cell-strong">' + mine.length + "</td>" +
          '<td class="cell-money">' + escapeHtml(peso(spent)) + "</td>" +
          '<td class="cell-muted">' + escapeHtml(formatDate(u.createdAt)) + "</td>" +
        "</tr>"
      );
    }).join("");
  }

  /* ============================================================
     RENDER ALL
     ============================================================ */
  function renderAll() {
    renderKPIs();
    renderChart();
    renderMix();
    renderRecentOrders();
    renderOrders();
    renderCustomers();
    if (state.view === "products") renderProductsView();
    var orders = DB.getOrders();
    $("#navOrdersCount").textContent = String(orders.length);
  }

  /* ============================================================
     PRODUCTS + STOCK
     ============================================================ */
  var CATALOGUE = window.CAP_PRODUCTS || [];

  function renderStockKPIs() {
    var grid = $("#stockKpiGrid");
    if (!grid) return;
    var stock = DB.getStock ? DB.getStock() : {};
    var total = 0, low = 0, out = 0;
    CATALOGUE.forEach(function (p) {
      var s = stock[p.id] !== undefined ? Number(stock[p.id]) : (Number(p.stock) || 0);
      total += s;
      if (s === 0) out += 1;
      else if (s <= 5) low += 1;
    });
    var cards = [
      { label: "Units in stock", value: String(total), sub: "Across " + CATALOGUE.length + " products" },
      { label: "Low stock (≤5)", value: String(low), sub: low ? "Restock soon" : "Nothing running low" },
      { label: "Sold out", value: String(out), sub: out ? "Hiding sales opportunities" : "All products available" }
    ];
    grid.innerHTML = cards.map(function (c) {
      return (
        '<article class="kpi">' +
          '<p class="kpi-label">' + escapeHtml(c.label) + "</p>" +
          '<p class="kpi-value' + (c.label === "Sold out" && out ? " accent" : "") + '">' + escapeHtml(c.value) + "</p>" +
          '<p class="kpi-sub">' + escapeHtml(c.sub) + "</p>" +
        "</article>"
      );
    }).join("");
  }

  function stockBadge(s) {
    if (s === 0) return '<span class="stock-chip stock-out">Sold out</span>';
    if (s <= 5) return '<span class="stock-chip stock-low">Low · ' + s + " left</span>";
    return '<span class="stock-chip stock-ok">In stock</span>';
  }

  function renderProductsTable() {
    var body = $("#productsTable tbody");
    if (!body) return;
    body.innerHTML = CATALOGUE.map(function (p) {
      var s = DB.getStockFor(p.id);
      return (
        "<tr>" +
          '<td class="customer-cell"><strong>' + escapeHtml(p.name) + "</strong></td>" +
          '<td class="cell-muted">' + escapeHtml(p.category) + "</td>" +
          '<td class="cell-money">' + escapeHtml(peso(p.price)) + "</td>" +
          '<td class="stock-cell">' +
            '<div class="stock-stepper" data-id="' + escapeHtml(p.id) + '">' +
              '<button type="button" class="row-btn stock-btn" data-stock-action="dec" aria-label="Decrease stock of ' + escapeHtml(p.name) + '">−</button>' +
              '<span class="stock-num" aria-live="polite">' + s + "</span>" +
              '<button type="button" class="row-btn stock-btn" data-stock-action="inc" aria-label="Increase stock of ' + escapeHtml(p.name) + '">+</button>' +
            "</div>" +
          "</td>" +
          "<td>" + stockBadge(s) + "</td>" +
        "</tr>"
      );
    }).join("");
  }

  function renderPromosTable() {
    var body = $("#promosTable tbody");
    if (!body) return;
    var promos = DB.listPromos();
    body.innerHTML = promos.map(function (p) {
      var benefit = p.freeShip
        ? "Free shipping"
        : p.type === "percent" ? p.value + "% off" : peso(p.value) + " off";
      return (
        "<tr>" +
          '<td class="cell-id">' + escapeHtml(p.code) + "</td>" +
          "<td>" + escapeHtml(benefit) + (p.minSubtotal ? '<small class="cell-hint">min. ' + escapeHtml(peso(p.minSubtotal)) + "</small>" : "") + "</td>" +
          '<td class="cell-muted">' + (p.minSubtotal ? escapeHtml(peso(p.minSubtotal)) : "None") + "</td>" +
          '<td><span class="status-pill ' + (p.active === false ? "st-cancelled" : "st-delivered") + '">' + (p.active === false ? "Inactive" : "Active") + "</span></td>" +
        "</tr>"
      );
    }).join("");
  }

  function renderProductsView() {
    renderStockKPIs();
    renderProductsTable();
    renderPromosTable();
  }

  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-stock-action]");
    if (!btn) return;
    var wrap = btn.closest(".stock-stepper");
    if (!wrap) return;
    var id = wrap.dataset.id;
    var delta = btn.dataset.stockAction === "inc" ? 1 : -1;
    var next = DB.adjustStock(id, delta);
    wrap.querySelector(".stock-num").textContent = String(next);
    var row = btn.closest("tr");
    if (row) {
      var badgeCell = row.querySelector("td:last-child");
      if (badgeCell) badgeCell.innerHTML = stockBadge(next);
    }
    renderStockKPIs();
    toast("Stock updated: " + id + " → " + next);
  });

  /* ============================================================
     FILTER CONTROLS
     ============================================================ */
  function optionsHTML(list, selected, allLabel) {
    return '<option value="All">' + escapeHtml(allLabel) + "</option>" +
      list.map(function (v) {
        return '<option value="' + escapeHtml(v) + '"' + (v === selected ? " selected" : "") + ">" + escapeHtml(v) + "</option>";
      }).join("");
  }

  function populateOrderFilters() {
    var orders = DB.getOrders();
    var payments = ["Cash on Delivery", "GCash", "Maya"];
    orders.forEach(function (o) {
      if (payments.indexOf(o.payment) === -1) payments.push(o.payment);
    });
    var statusSel = $("#orderStatusFilter");
    var paySel = $("#orderPaymentFilter");
    statusSel.innerHTML = optionsHTML(STATUSES, state.filters.status, "All statuses");
    paySel.innerHTML = optionsHTML(payments, state.filters.payment, "All payments");
    var payStatusSel = $("#orderPayStatusFilter");
    if (payStatusSel) {
      payStatusSel.innerHTML = optionsHTML(PAYMENT_STATUSES, state.filters.payStatus, "All payment statuses");
    }
  }

  $("#orderSearch").addEventListener("input", function () {
    state.filters.query = this.value;
    renderOrders();
  });

  $("#orderStatusFilter").addEventListener("change", function () {
    state.filters.status = this.value;
    renderOrders();
  });

  $("#orderPaymentFilter").addEventListener("change", function () {
    state.filters.payment = this.value;
    renderOrders();
  });

  var orderPayStatusFilter = $("#orderPayStatusFilter");
  if (orderPayStatusFilter) {
    orderPayStatusFilter.addEventListener("change", function () {
      state.filters.payStatus = this.value;
      renderOrders();
    });
  }

  /* ============================================================
     CSV EXPORT
     ============================================================ */
  function csvCell(value) {
    return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
  }

  $("#exportCsvBtn").addEventListener("click", function () {
    var rows = filteredOrders();
    var header = ["Order ID", "Date", "Customer", "Email", "Phone", "Address", "Items", "Payment", "Payment status", "Payment reference", "Promo", "Subtotal", "Discount", "Shipping", "Total", "Status"];
    var lines = [header.map(csvCell).join(",")];
    rows.forEach(function (o) {
      lines.push([
        o.id,
        formatDateTime(o.createdAt),
        o.customer.name,
        o.customer.email,
        o.customer.phone,
        o.customer.address,
        o.items.map(function (i) { return i.name + " x" + i.qty; }).join("; "),
        o.payment,
        payStatusOf(o),
        o.paymentReference || "",
        o.promo || "",
        o.subtotal,
        o.discount || 0,
        o.shipping,
        o.total,
        o.status
      ].map(csvCell).join(","));
    });

    try {
      var blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "brimco-sales-records.csv";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      toast("Exported " + rows.length + (rows.length === 1 ? " order" : " orders") + " to CSV");
    } catch (err) {
      toast("Couldn't export CSV in this browser.");
    }
  });

  /* ============================================================
     ORDER DETAIL MODAL
     ============================================================ */
  function orderBodyHTML(order) {
    var itemsHtml = order.items.map(function (i) {
      return (
        "<li>" +
          "<span><span class=\"oi-name\">" + escapeHtml(i.name) + "</span><br>" +
            '<span class="oi-meta">' + i.qty + " × " + escapeHtml(peso(i.price)) + "</span></span>" +
          "<strong>" + escapeHtml(peso(i.price * i.qty)) + "</strong>" +
        "</li>"
      );
    }).join("");

    return (
      '<div class="order-block">' +
        "<h3>Customer</h3>" +
        '<div class="order-customer-grid">' +
          "<span><strong>Name:</strong> " + escapeHtml(order.customer.name) + "</span>" +
          "<span><strong>Email:</strong> " + escapeHtml(order.customer.email || "—") + "</span>" +
          "<span><strong>Mobile:</strong> " + escapeHtml(order.customer.phone || "—") + "</span>" +
          "<span><strong>Address:</strong> " + escapeHtml(order.customer.address || "—") + "</span>" +
        "</div>" +
      "</div>" +
      '<div class="order-block">' +
        "<h3>Items</h3>" +
        '<ul class="order-items">' + itemsHtml + "</ul>" +
        '<div class="order-totals">' +
          "<div><span>Subtotal</span><span>" + escapeHtml(peso(order.subtotal)) + "</span></div>" +
          (order.discount
            ? '<div class="ot-discount"><span>Discount' + (order.promo ? " (" + escapeHtml(order.promo) + ")" : "") + '</span><span>−' + escapeHtml(peso(order.discount)) + "</span></div>"
            : "") +
          "<div><span>Shipping</span><span>" + (order.shipping === 0 ? "FREE" : escapeHtml(peso(order.shipping))) + "</span></div>" +
          '<div class="ot-grand"><span>Total</span><span>' + escapeHtml(peso(order.total)) + "</span></div>" +
        "</div>" +
      "</div>" +
      '<div class="order-block">' +
        "<h3>Payment &amp; timeline</h3>" +
        '<div class="order-customer-grid">' +
          "<span><strong>Payment method:</strong> " + escapeHtml(order.payment) + "</span>" +
          "<span><strong>Payment status:</strong> " + payStatusPill(order) + "</span>" +
          "<span><strong>Reference no.:</strong> " + escapeHtml(order.paymentReference || "—") + "</span>" +
          "<span><strong>Placed:</strong> " + escapeHtml(formatDateTime(order.createdAt)) + "</span>" +
          "<span><strong>Last update:</strong> " + escapeHtml(formatDateTime(order.updatedAt || order.createdAt)) + "</span>" +
          "<span><strong>Status:</strong> " + statusPill(order.status) + "</span>" +
        "</div>" +
        payVerifyHTML(order) +
      "</div>"
    );
  }

  function payVerifyHTML(order) {
    var paid = payStatusOf(order) === "Paid";
    return (
      '<div class="pay-verify-row">' +
        '<button type="button" class="btn ' + (paid ? "btn-dark" : "btn-primary") + '" id="admTogglePaid">' +
          (paid ? "↩ Mark as Unpaid" : "✓ Mark as Paid") +
        "</button>" +
        '<span class="pay-verify-hint">' +
          (paid
            ? "Payment confirmed — e-wallet reference verified."
            : "Confirm once you see the payment in your GCash / Maya account.") +
        "</span>" +
      "</div>"
    );
  }

  function fillOrderModal(order) {
    $("#orderModalTitle").textContent = "#" + order.id;
    $("#orderModalBody").innerHTML = orderBodyHTML(order) +
      '<div class="order-block">' +
        "<h3>Receipt</h3>" +
        '<div class="order-receipt-actions">' +
          '<button type="button" class="btn btn-primary" id="admViewReceipt">View receipt</button>' +
          '<button type="button" class="btn btn-dark" id="admDownloadReceipt">Download receipt</button>' +
        "</div>" +
      "</div>";
    $("#orderStatusSelect").innerHTML = STATUSES.map(function (s) {
      return '<option value="' + s + '"' + (s === order.status ? " selected" : "") + ">" + s + "</option>";
    }).join("");
    var viewBtn = $("#admViewReceipt");
    var dlBtn = $("#admDownloadReceipt");
    if (viewBtn) viewBtn.addEventListener("click", function () {
      if (window.BRIMCO_RECEIPT) window.BRIMCO_RECEIPT.open(order);
    });
    if (dlBtn) dlBtn.addEventListener("click", function () {
      if (window.BRIMCO_RECEIPT) window.BRIMCO_RECEIPT.download(order);
    });
    var paidBtn = $("#admTogglePaid");
    if (paidBtn) paidBtn.addEventListener("click", function () {
      var next = payStatusOf(order) === "Paid" ? "Unpaid" : "Paid";
      if (!DB.updateOrderPayment(order.id, next)) {
        toast("Could not update payment status.");
        return;
      }
      var updated = DB.getOrders().filter(function (o) { return o.id === order.id; })[0];
      if (updated) fillOrderModal(updated);
      populateOrderFilters();
      renderAll();
      toast("Order #" + order.id + " payment marked " + next);
    });
  }

  function openOrder(orderId) {
    var order = DB.getOrders().filter(function (o) { return o.id === orderId; })[0];
    if (!order) return;
    state.editingOrderId = orderId;
    fillOrderModal(order);
    var note = $("#orderStatusNote");
    note.textContent = "Change the status and save to update this order.";
    note.className = "status-note";
    orderModal.classList.add("open");
    orderModal.removeAttribute("inert");
    orderModal.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
    var select = $("#orderStatusSelect");
    if (select) setTimeout(function () { select.focus(); }, 80);
  }

  function closeOrder() {
    orderModal.classList.remove("open");
    orderModal.setAttribute("inert", "");
    orderModal.setAttribute("aria-hidden", "true");
    if (!document.querySelector(".amodal.open")) document.body.classList.remove("no-scroll");
    state.editingOrderId = null;
  }

  document.addEventListener("click", function (e) {
    var trigger = e.target.closest("[data-order-id]");
    if (trigger) {
      openOrder(trigger.dataset.orderId);
      return;
    }
    if (e.target.closest("[data-close-order]")) {
      closeOrder();
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && orderModal.classList.contains("open")) {
      e.preventDefault();
      closeOrder();
    }
  });

  $("#saveOrderStatus").addEventListener("click", function () {
    var id = state.editingOrderId;
    if (!id) return;
    var value = $("#orderStatusSelect").value;
    if (STATUSES.indexOf(value) === -1) return;
    var order = DB.getOrders().filter(function (o) { return o.id === id; })[0];
    if (!order) return;
    if (order.status === value) {
      var sameNote = $("#orderStatusNote");
      sameNote.textContent = "This order is already marked " + value + ".";
      sameNote.className = "status-note";
      return;
    }
    if (!DB.updateOrderStatus(id, value)) {
      toast("Could not update that order.");
      return;
    }
    var updated = DB.getOrders().filter(function (o) { return o.id === id; })[0];
    if (updated) fillOrderModal(updated);
    var note = $("#orderStatusNote");
    note.textContent = "Status updated to " + value + " · " + formatDateTime(new Date().toISOString());
    note.className = "status-note ok";
    populateOrderFilters();
    renderAll();
    toast("Order #" + id + " marked " + value);

    /* Notify the customer by email — fire-and-forget. */
    if (window.BRIMCO_EMAIL && updated && updated.customer.email) {
      window.BRIMCO_EMAIL.sendStatusUpdate(updated, value).then(function (res) {
        if (res && res.ok) toast("Email sent to " + updated.customer.email);
      });
    }
  });

  /* ============================================================
     TOP ACTIONS
     ============================================================ */
  $("#refreshBtn").addEventListener("click", function () {
    populateOrderFilters();
    renderAll();
    toast("Dashboard refreshed");
  });

  $("#resetDemoBtn").addEventListener("click", function () {
    var ok = window.confirm("Reset demo data?\n\nThis clears all orders and restores the sample sales records. Customer accounts stay as they are.");
    if (!ok) return;
    DB.resetDemo();
    populateOrderFilters();
    renderAll();
    toast("Demo data restored");
  });

  /* ============================================================
     EMAIL NOTIFICATIONS
     ============================================================ */
  function renderEmailStatus() {
    var el = $("#emailStatusText");
    if (!el) return;
    var email = window.BRIMCO_EMAIL;
    if (!email) {
      el.textContent = "Email module failed to load.";
      return;
    }
    if (!email.isConfigured()) {
      el.textContent = "Not configured yet — fill in js/email-config.js (EmailJS public key, service and template IDs), then refresh.";
      return;
    }
    el.textContent = "Connected to EmailJS. Customers receive order confirmations and status updates; reset codes are emailed too.";
  }

  function renderCloudStatus() {
    var el = $("#cloudStatusText");
    if (!el) return;
    var sb = window.BRIMCO_SUPABASE;
    if (!sb) {
      el.textContent = "Cloud module failed to load — running on local demo data.";
      return;
    }
    var st = sb.status();
    if (!st.configured) {
      el.textContent = "Demo mode (localStorage). Create a free Supabase project, run supabase-schema.sql, fill in js/supabase-config.js and set enabled: true.";
      return;
    }
    if (!st.sdkLoaded) {
      el.textContent = "Supabase SDK failed to load — check your internet connection.";
      return;
    }
    el.textContent = st.lastError
      ? "Supabase configured but the last sync failed: " + st.lastError
      : "Connected to Supabase. Atomic stock + Row Level Security are active; orders, users, stock and promos sync automatically.";
  }

  var emailTestBtn = $("#emailTestBtn");
  if (emailTestBtn) {
    emailTestBtn.addEventListener("click", function () {
      var email = window.BRIMCO_EMAIL;
      if (!email) return;
      var to = ($("#emailTestTo") && $("#emailTestTo").value || "").trim();
      if (!to || !DB.isEmail(to)) {
        toast("Enter a valid email address first.");
        return;
      }
      if (!email.isConfigured()) {
        toast("Email not configured yet — see js/email-config.js.");
        return;
      }
      emailTestBtn.disabled = true;
      emailTestBtn.textContent = "Sending…";
      email.sendTest(to).then(function (res) {
        emailTestBtn.disabled = false;
        emailTestBtn.textContent = "Send test email";
        if (res && res.ok) {
          toast("Test email sent to " + to + " 📬");
        } else {
          toast("Send failed — check the browser console and your EmailJS dashboard.");
        }
      });
    });
  }
  renderEmailStatus();
  renderCloudStatus();

  /* ============================================================
     BOOT
     ============================================================ */
  populateOrderFilters();
  setView("overview");
  syncGate();

  /* Cloud data just arrived (Supabase pull at boot) — re-render. */
  window.addEventListener("brimco:cloudsync", function () {
    if (window.BRIMCO_DB && window.BRIMCO_DB.currentUser && !window.BRIMCO_DB.currentUser()) return;
    populateOrderFilters();
    renderAll();
  });
})();
