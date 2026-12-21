/* ============================================================
   BRIMCO. — email.js
   Thin wrapper around EmailJS (https://www.emailjs.com).

   Exposes window.BRIMCO_EMAIL:
     isConfigured()            → true when config is filled in
     sendResetCode(email, code)
     sendOrderConfirmation(order)
     sendStatusUpdate(order, newStatus)
     sendTest(toEmail)         → admin "send test email" button

   Every send is fire-and-forget and fully guarded: a failed or
   unconfigured email service must never break checkout, the
   password reset flow or the admin status update.
   ============================================================ */

(function () {
  "use strict";

  var CONFIG = window.BRIMCO_EMAIL_CONFIG || {};
  var DB = window.BRIMCO_DB;

  function peso(n) {
    return DB && DB.peso ? DB.peso(n) : "₱" + Number(n || 0).toLocaleString("en-PH");
  }

  function isConfigured() {
    return !!(CONFIG.enabled &&
      CONFIG.publicKey && CONFIG.publicKey.indexOf("YOUR_") !== 0 &&
      CONFIG.serviceId && CONFIG.serviceId.indexOf("YOUR_") !== 0 &&
      CONFIG.templates);
  }

  function templateId(key) {
    return (CONFIG.templates && CONFIG.templates[key]) || "";
  }

  function ready(key) {
    if (!isConfigured() || !templateId(key)) return false;
    if (!window.emailjs || typeof window.emailjs.send !== "function") {
      console.warn("BRIMCO_EMAIL: EmailJS SDK not loaded.");
      return false;
    }
    return true;
  }

  /* Low-level send. Returns a Promise that never rejects. */
  function send(templateKey, params) {
    if (!ready(templateKey)) {
      return Promise.resolve({ ok: false, reason: "not-configured" });
    }
    try {
      return window.emailjs
        .send(CONFIG.serviceId, templateId(templateKey), params, { publicKey: CONFIG.publicKey })
        .then(function () {
          console.info("BRIMCO_EMAIL: sent '" + templateKey + "' to " + (params.to_email || ""));
          return { ok: true };
        })
        .catch(function (err) {
          console.warn("BRIMCO_EMAIL: send failed for '" + templateKey + "'.", err);
          return { ok: false, reason: "send-failed", error: err };
        });
    } catch (err) {
      console.warn("BRIMCO_EMAIL: unexpected error.", err);
      return Promise.resolve({ ok: false, reason: "error", error: err });
    }
  }

  /* ---------- template builders ---------- */

  function itemsText(order) {
    return (order.items || []).map(function (item) {
      return item.name + " x" + item.qty + " — " + peso(item.price * item.qty);
    }).join("\n");
  }

  function orderParams(order) {
    return {
      to_email: order.customer.email || "",
      customer_name: order.customer.name || "Customer",
      order_id: order.id,
      order_status: order.status || "Pending",
      payment_method: order.payment || "Cash on Delivery",
      items_text: itemsText(order),
      subtotal: peso(order.subtotal),
      discount: order.discount ? "−" + peso(order.discount) + " (" + (order.promo || "") + ")" : "None",
      shipping: order.shipping === 0 ? "FREE" : peso(order.shipping),
      total: peso(order.total),
      delivery_address: order.customer.address || "",
      placed_at: new Date(order.createdAt).toLocaleString("en-PH")
    };
  }

  /* ---------- public API ---------- */

  function sendResetCode(email, code, name) {
    return send("reset", {
      to_email: email,
      customer_name: name || email,
      reset_code: String(code),
      expires_minutes: 10
    });
  }

  function sendOrderConfirmation(order) {
    if (!order || !order.customer || !order.customer.email) {
      return Promise.resolve({ ok: false, reason: "no-recipient" });
    }
    return send("order", orderParams(order));
  }

  function sendStatusUpdate(order, newStatus) {
    if (!order || !order.customer || !order.customer.email) {
      return Promise.resolve({ ok: false, reason: "no-recipient" });
    }
    var params = orderParams(order);
    params.new_status = newStatus;
    return send("status", params);
  }

  function sendTest(toEmail) {
    return send("order", {
      to_email: toEmail,
      customer_name: "BRIMCO Admin",
      order_id: "TEST-EMAIL",
      order_status: "Test",
      payment_method: "Cash on Delivery",
      items_text: "Midnight Classic Snapback x1 — ₱549\n(This is a test email from your BRIMCO admin dashboard.)",
      subtotal: peso(549),
      discount: "None",
      shipping: peso(79),
      total: peso(628),
      delivery_address: "12 Mabini St., Makati City",
      placed_at: new Date().toLocaleString("en-PH")
    });
  }

  window.BRIMCO_EMAIL = {
    isConfigured: isConfigured,
    sendResetCode: sendResetCode,
    sendOrderConfirmation: sendOrderConfirmation,
    sendStatusUpdate: sendStatusUpdate,
    sendTest: sendTest
  };
})();
