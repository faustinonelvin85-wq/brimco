/* ============================================================
   BRIMCO. — receipt.js
   Standalone branded order receipt. Exposes window.BRIMCO_RECEIPT
   with open(), download() and html() helpers.

   Works for any order object stored by store.js — used by the
   checkout success view, My Orders (account.js) and the admin
   dashboard (admin.js).
   ============================================================ */

(function () {
  "use strict";

  var DB = window.BRIMCO_DB;

  function peso(n) {
    return DB && DB.peso ? DB.peso(n) : "₱" + Number(n || 0).toLocaleString("en-PH");
  }

  function esc(str) {
    return String(str === null || str === undefined ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtDate(iso) {
    try {
      return new Date(iso).toLocaleString("en-PH", {
        year: "numeric", month: "short", day: "numeric",
        hour: "numeric", minute: "2-digit"
      });
    } catch (err) {
      return String(iso || "");
    }
  }

  function linesOf(order) {
    var items = (order && order.items) || [];
    return items.map(function (item) {
      return "<tr>" +
        "<td>" + esc(item.name) + (item.category ? '<span class="rc-cat">' + esc(item.category) + "</span>" : "") + "</td>" +
        '<td class="rc-qty">×' + item.qty + "</td>" +
        '<td class="rc-amt">' + peso(item.price * item.qty) + "</td>" +
        "</tr>";
    }).join("");
  }

  function rowsOf(order) {
    var rows = "";
    rows += '<tr><td>Subtotal</td><td class="rc-amt">' + peso(order.subtotal) + "</td></tr>";
    if (order.discount) {
      rows += '<tr><td>Discount' + (order.promo ? ' <span class="rc-promo-tag">' + esc(order.promo) + "</span>" : "") +
        '</td><td class="rc-amt rc-green">−' + peso(order.discount) + "</td></tr>";
    }
    rows += '<tr><td>Shipping</td><td class="rc-amt">' + (order.shipping ? peso(order.shipping) : "Free") + "</td></tr>";
    rows += '<tr class="rc-grand"><td>Total</td><td class="rc-amt">' + peso(order.total) + "</td></tr>";
    return rows;
  }

  /* Build the full standalone HTML document for one order. */
  function html(order) {
    if (!order) return "";
    var customer = order.customer || {};
    return "<!DOCTYPE html>" +
      '<html lang="en"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
      "<title>Receipt " + esc(order.id) + " — BRIMCO.</title>" +
      "<style>" +
      "* { margin: 0; padding: 0; box-sizing: border-box; }" +
      "body { font-family: 'Segoe UI', Arial, sans-serif; background: #f3efe8; color: #1c1a17; padding: 32px 16px; }" +
      ".rc { max-width: 520px; margin: 0 auto; background: #fffdf9; border: 1px solid #e2dbcf; border-radius: 20px; overflow: hidden; box-shadow: 0 18px 44px rgba(28,26,23,.14); }" +
      ".rc-head { background: #1c1a17; color: #f6f1e7; padding: 26px 28px 22px; }" +
      ".rc-brand { font-size: 26px; letter-spacing: 2px; font-weight: 800; }" +
      ".rc-brand span { color: #d9a441; }" +
      ".rc-tag { font-size: 11px; letter-spacing: 2.4px; text-transform: uppercase; color: #b7ac97; margin-top: 4px; }" +
      ".rc-id { margin-top: 14px; font-size: 13px; color: #d9d2c2; }" +
      ".rc-id b { color: #fff; font-size: 15px; letter-spacing: .5px; }" +
      ".rc-status { display: inline-block; margin-top: 10px; padding: 4px 12px; border-radius: 999px; font-size: 11px; letter-spacing: 1.4px; text-transform: uppercase; background: rgba(217,164,65,.18); color: #ecd9a8; border: 1px solid rgba(217,164,65,.4); }" +
      ".rc-body { padding: 24px 28px 28px; }" +
      "h3.rc-sec { font-size: 11px; letter-spacing: 2.2px; text-transform: uppercase; color: #8f8672; margin: 18px 0 8px; }" +
      "h3.rc-sec:first-child { margin-top: 0; }" +
      ".rc-meta { font-size: 13px; line-height: 1.7; color: #4c463c; }" +
      ".rc-meta b { color: #1c1a17; }" +
      "table { width: 100%; border-collapse: collapse; font-size: 13px; }" +
      "td { padding: 7px 0; border-bottom: 1px dashed #e6dfd1; vertical-align: top; }" +
      ".rc-cat { display: block; font-size: 11px; color: #8f8672; }" +
      ".rc-qty { white-space: nowrap; color: #8f8672; text-align: right; width: 44px; }" +
      ".rc-amt { text-align: right; white-space: nowrap; }" +
      ".rc-green { color: #2e7d43; font-weight: 600; }" +
      ".rc-promo-tag { display: inline-block; background: #f2ead8; color: #7a5c17; border-radius: 6px; padding: 1px 7px; font-size: 10px; letter-spacing: 1px; }" +
      "tr.rc-grand td { border-bottom: none; border-top: 2px solid #1c1a17; padding-top: 12px; font-weight: 700; font-size: 15px; }" +
      "tr.rc-grand td.rc-amt { font-size: 19px; }" +
      ".rc-foot { text-align: center; padding: 0 28px 26px; font-size: 12px; color: #8f8672; }" +
      ".rc-foot .rc-heart { color: #c0392b; }" +
      ".rc-actions { max-width: 520px; margin: 16px auto 0; text-align: center; }" +
      ".rc-print { background: #1c1a17; color: #f6f1e7; border: none; border-radius: 999px; padding: 12px 34px; font-size: 13px; letter-spacing: 1.6px; text-transform: uppercase; cursor: pointer; }" +
      ".rc-print:hover { background: #2e2a24; }" +
      "@media print { body { background: #fff; padding: 0; } .rc { box-shadow: none; border: none; max-width: none; border-radius: 0; } .rc-actions { display: none; } }" +
      "</style></head><body>" +
      '<div class="rc">' +
      '<div class="rc-head">' +
      '<div class="rc-brand">BRIMCO<span>.</span></div>' +
      '<div class="rc-tag">Official Order Receipt</div>' +
      '<div class="rc-id">Order <b>' + esc(order.id) + "</b></div>" +
      '<div class="rc-status">' + esc(order.status || "Pending") + "</div>" +
      "</div>" +
      '<div class="rc-body">' +
      '<h3 class="rc-sec">Customer</h3>' +
      '<div class="rc-meta">' +
      "<b>" + esc(customer.name || "Guest") + "</b><br>" +
      (customer.email ? esc(customer.email) + "<br>" : "") +
      (customer.phone ? esc(customer.phone) + "<br>" : "") +
      (customer.address ? esc(customer.address) : "") +
      "</div>" +
      '<h3 class="rc-sec">Order details</h3>' +
      '<div class="rc-meta">Placed ' + esc(fmtDate(order.createdAt)) + "<br>Payment: <b>" + esc(order.payment || "Cash on Delivery") + "</b>" +
        (order.paymentStatus ? " · " + esc(order.paymentStatus) : "") +
        (order.paymentReference ? "<br>Reference no.: <b>" + esc(order.paymentReference) + "</b>" : "") +
        "</div>" +
      '<h3 class="rc-sec">Items</h3>' +
      "<table>" + linesOf(order) + rowsOf(order) + "</table>" +
      "</div>" +
      '<div class="rc-foot">Salamat sa pagtangkilik ng BRIMCO<span class="rc-heart"> ♥</span><br>This receipt was generated by the BRIMCO demo shop.</div>' +
      "</div>" +
      '<div class="rc-actions"><button class="rc-print" onclick="window.print()">Print / Save PDF</button></div>' +
      "</body></html>";
  }

  function filename(order) {
    return "brimco-receipt-" + String((order && order.id) || "order") + ".html";
  }

  /* Open the receipt in a new tab (falls back to a window when popups are blocked). */
  function open(order) {
    var doc = html(order);
    if (!doc) return;
    var win = window.open("", "_blank");
    if (!win) {
      alert("Please allow pop-ups to view the receipt.");
      return;
    }
    win.document.write(doc);
    win.document.close();
  }

  /* Download the receipt as a standalone .html file. */
  function download(order) {
    var doc = html(order);
    if (!doc) return;
    var blob = new Blob([doc], { type: "text/html" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename(order);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  window.BRIMCO_RECEIPT = {
    open: open,
    download: download,
    html: html,
    filename: filename
  };
})();
