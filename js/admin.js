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
  var STATUS_CLASS = {
    Pending: "st-pending",
    Confirmed: "st-confirmed",
    Shipped: "st-shipped",
    Delivered: "st-delivered",
    Cancelled: "st-cancelled"
  };

  var VALID_VIEWS = { overview: 1, orders: 1, customers: 1 };
  var VIEW_META = {
    overview: { title: "Overview", eyebrow: "Sales monitoring" },
    orders: { title: "Orders", eyebrow: "Sales records" },
    customers: { title: "Customers", eyebrow: "People" }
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
    filters: { query: "", status: "All", payment: "All" },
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
    var res = DB.login(email, pass);
    if (!res.ok) return setGateMessage(res.error);
    if (res.user.role !== "admin") {
      DB.logout();
      return setGateMessage("That account doesn't have admin access. Customer accounts should sign in from the storefront.");
    }
    $("#adminLoginForm").reset();
    syncGate();
    toast("Welcome back, " + String(res.user.name || "Admin").split(/\s+/)[0] + "!");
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
    ["overview", "orders", "customers"].forEach(function (v) {
      var el = document.getElementById("view" + v.charAt(0).toUpperCase() + v.slice(1));
      if (el) el.hidden = v !== name;
    });
    $$(".side-link").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.view === name);
    });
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
        '<td class="cell-muted">' + escapeHtml(order.payment) + "</td>" +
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
      if (!terms.length) return true;
      var hay = [
        o.id,
        o.customer.name,
        o.customer.email,
        o.customer.phone,
        o.customer.address,
        o.payment,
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
    var orders = DB.getOrders();
    $("#navOrdersCount").textContent = String(orders.length);
  }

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

  /* ============================================================
     CSV EXPORT
     ============================================================ */
  function csvCell(value) {
    return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
  }

  $("#exportCsvBtn").addEventListener("click", function () {
    var rows = filteredOrders();
    var header = ["Order ID", "Date", "Customer", "Email", "Phone", "Address", "Items", "Payment", "Subtotal", "Shipping", "Total", "Status"];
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
        o.subtotal,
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
          "<div><span>Shipping</span><span>" + (order.shipping === 0 ? "FREE" : escapeHtml(peso(order.shipping))) + "</span></div>" +
          '<div class="ot-grand"><span>Total</span><span>' + escapeHtml(peso(order.total)) + "</span></div>" +
        "</div>" +
      "</div>" +
      '<div class="order-block">' +
        "<h3>Payment &amp; timeline</h3>" +
        '<div class="order-customer-grid">' +
          "<span><strong>Payment method:</strong> " + escapeHtml(order.payment) + "</span>" +
          "<span><strong>Placed:</strong> " + escapeHtml(formatDateTime(order.createdAt)) + "</span>" +
          "<span><strong>Last update:</strong> " + escapeHtml(formatDateTime(order.updatedAt || order.createdAt)) + "</span>" +
          "<span><strong>Status:</strong> " + statusPill(order.status) + "</span>" +
        "</div>" +
      "</div>"
    );
  }

  function fillOrderModal(order) {
    $("#orderModalTitle").textContent = "#" + order.id;
    $("#orderModalBody").innerHTML = orderBodyHTML(order);
    $("#orderStatusSelect").innerHTML = STATUSES.map(function (s) {
      return '<option value="' + s + '"' + (s === order.status ? " selected" : "") + ">" + s + "</option>";
    }).join("");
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
     BOOT
     ============================================================ */
  populateOrderFilters();
  setView("overview");
  syncGate();
})();
