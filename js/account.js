/* ============================================================
   BRIMCO. — account.js
   Customer account modal for the storefront:
   sign in, create account, view order history, sign out.
   Works with BRIMCO_DB (js/store.js).
   ============================================================ */

(function () {
  "use strict";

  var DB = window.BRIMCO_DB;
  var modal = document.getElementById("accountModal");
  if (!DB || !modal) return;

  var authView = document.getElementById("accountAuthView");
  var userView = document.getElementById("accountUserView");
  var authTitle = document.getElementById("accountAuthTitle");
  var authEyebrow = document.getElementById("accountAuthEyebrow");
  var authMsg = document.getElementById("accountMsg");
  var signinForm = document.getElementById("signinForm");
  var signupForm = document.getElementById("signupForm");
  var tabs = Array.prototype.slice.call(modal.querySelectorAll("[data-auth-tab]"));
  var accountBtn = document.getElementById("accountBtn");
  var accountLabel = document.getElementById("accountLabel");

  var activeTab = "signin";

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }

  function peso(n) { return "₱" + Number(n || 0).toLocaleString("en-PH"); }

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function formatDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  }

  var STATUS_CLASS = {
    Pending: "st-pending",
    Confirmed: "st-confirmed",
    Shipped: "st-shipped",
    Delivered: "st-delivered",
    Cancelled: "st-cancelled"
  };

  /* ---------- open / close ---------- */
  function isOpen() {
    return modal.classList.contains("open");
  }

  function openModal(opts) {
    opts = opts || {};
    clearMessage();
    if (DB.currentUser()) {
      showUserView();
    } else {
      setTab(opts.mode === "signup" ? "signup" : "signin");
      showAuthView();
    }
    if (opts.message) setMessage(opts.message, "info");
    modal.classList.add("open");
    modal.removeAttribute("inert");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
    var focusEl = userView.hidden ? (activeTab === "signup" ? $("#suName") : $("#siEmail")) : $("#accountSignOut");
    if (focusEl) setTimeout(function () { focusEl.focus(); }, 60);
  }

  function closeModal() {
    if (!isOpen()) return;
    modal.classList.remove("open");
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");
    if (!document.querySelector(".modal.open, .cart-layer.open")) {
      document.body.classList.remove("no-scroll");
    }
    if (accountBtn) accountBtn.focus();
  }

  /* ---------- views ---------- */
  function showAuthView() {
    authView.hidden = false;
    userView.hidden = true;
  }

  function showUserView() {
    var user = DB.currentUser();
    if (!user) {
      showAuthView();
      return;
    }
    authView.hidden = true;
    userView.hidden = false;
    renderUserView(user);
  }

  function setTab(tab) {
    activeTab = tab === "signup" ? "signup" : "signin";
    tabs.forEach(function (btn) {
      var on = btn.dataset.authTab === activeTab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
    });
    signinForm.hidden = activeTab !== "signin";
    signupForm.hidden = activeTab !== "signup";
    if (authEyebrow) authEyebrow.textContent = activeTab === "signup" ? "Join BRIMCO" : "Your BRIMCO";
    if (authTitle) authTitle.textContent = activeTab === "signup" ? "Create your account" : "Welcome back";
    clearMessage();
  }

  function setMessage(text, type) {
    authMsg.textContent = text || "";
    authMsg.hidden = !text;
    authMsg.className = "account-msg" + (type ? " " + type : "");
  }

  function clearMessage() {
    setMessage("");
  }

  function renderUserView(user) {
    var greeting = $("#accountGreeting");
    var meta = $("#accountMeta");
    var adminLink = $("#accountAdminLink");
    var ordersEl = $("#accountOrders");
    var ordersSummary = $("#accountOrdersSummary");

    if (greeting) greeting.textContent = "Hi, " + String(user.name || "there").split(/\s+/)[0] + "!";
    var nameEl = $("#accountName");
    if (nameEl) nameEl.textContent = user.name || "BRIMCO customer";
    var avatarEl = $("#accountAvatar");
    if (avatarEl) avatarEl.textContent = String(user.name || "B").trim().charAt(0).toUpperCase() || "B";
    if (meta) {
      meta.innerHTML = "<span>" + escapeHtml(user.email) + "</span>" +
        (user.phone ? "<span>" + escapeHtml(user.phone) + "</span>" : "") +
        '<span class="role-chip ' + (user.role === "admin" ? "role-admin" : "") + '">' + (user.role === "admin" ? "Admin" : "Customer") + "</span>";
    }
    if (adminLink) adminLink.hidden = user.role !== "admin";

    var orders = DB.getOrdersForUser(user.id);
    if (ordersSummary) {
      ordersSummary.textContent = orders.length
        ? orders.length + (orders.length === 1 ? " order placed" : " orders placed")
        : "No orders yet — your next cap is waiting.";
    }

    if (!orders.length) {
      ordersEl.innerHTML =
        '<li class="acct-order-empty">' +
          '<p>Your orders will show up here once you check out.</p>' +
          '<a class="btn btn-primary" href="#shop" data-close-account-link>Browse caps</a>' +
        "</li>";
      return;
    }

    ordersEl.innerHTML = orders.map(function (order) {
      var items = order.items.map(function (i) {
        return escapeHtml(i.name) + " × " + i.qty;
      }).join(", ");
      var statusCls = STATUS_CLASS[order.status] || "st-pending";
      return (
        '<li class="acct-order">' +
          '<div class="acct-order-top">' +
            "<strong>#" + escapeHtml(order.id) + "</strong>" +
            '<span class="status-pill ' + statusCls + '">' + escapeHtml(order.status) + "</span>" +
          "</div>" +
          '<p class="acct-order-items">' + items + "</p>" +
          '<div class="acct-order-foot">' +
            "<span>" + formatDate(order.createdAt) + " · " + escapeHtml(order.payment) + "</span>" +
            "<strong>" + peso(order.total) + "</strong>" +
          "</div>" +
        "</li>"
      );
    }).join("");
  }

  /* ---------- header sync ---------- */
  function syncHeader() {
    var user = DB.currentUser();
    if (!accountBtn) return;
    if (user) {
      accountBtn.classList.add("is-user");
      accountBtn.setAttribute("aria-label", "Account: " + user.name);
      if (accountLabel) accountLabel.textContent = String(user.name || "Account").split(/\s+/)[0];
    } else {
      accountBtn.classList.remove("is-user");
      accountBtn.setAttribute("aria-label", "Sign in or create an account");
      if (accountLabel) accountLabel.textContent = "Sign in";
    }
  }

  /* ---------- events ---------- */
  if (accountBtn) {
    accountBtn.addEventListener("click", function () { openModal(); });
  }

  modal.addEventListener("click", function (e) {
    if (e.target.closest("[data-close-account]")) {
      closeModal();
      return;
    }
    if (e.target.closest("[data-close-account-link]")) {
      closeModal();
      return;
    }
    var tabBtn = e.target.closest("[data-auth-tab]");
    if (tabBtn) setTab(tabBtn.dataset.authTab);
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && isOpen()) {
      e.preventDefault();
      closeModal();
    }
  });

  signinForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var email = $("#siEmail").value;
    var pass = $("#siPass").value;
    if (!DB.isEmail(email)) return setMessage("Please enter a valid email address.", "error");
    if (!pass) return setMessage("Please enter your password.", "error");
    var res = DB.login(email, pass);
    if (!res.ok) return setMessage(res.error, "error");
    clearMessage();
    signinForm.reset();
    syncHeader();
    showUserView();
    document.dispatchEvent(new CustomEvent("brimco:login", { detail: { user: res.user } }));
  });

  signupForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("#suName").value;
    var email = $("#suEmail").value;
    var phone = $("#suPhone").value;
    var pass = $("#suPass").value;
    var res = DB.signup({ name: name, email: email, phone: phone, password: pass });
    if (!res.ok) return setMessage(res.error, "error");
    clearMessage();
    signupForm.reset();
    syncHeader();
    showUserView();
    document.dispatchEvent(new CustomEvent("brimco:login", { detail: { user: res.user } }));
  });

  var signOutBtn = $("#accountSignOut");
  if (signOutBtn) {
    signOutBtn.addEventListener("click", function () {
      DB.logout();
      syncHeader();
      setTab("signin");
      showAuthView();
      setMessage("You have been signed out. See you again soon!", "info");
      document.dispatchEvent(new CustomEvent("brimco:logout"));
    });
  }

  /* ---------- boot ---------- */
  showAuthView();
  syncHeader();

  window.BRIMCO_ACCOUNT = {
    open: openModal,
    close: closeModal,
    getUser: function () { return DB.currentUser(); },
    sync: syncHeader
  };
})();
