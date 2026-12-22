/* ============================================================
   BRIMCO. — payment-config.js
   E-wallet payment details shown at checkout when the customer
   picks GCash or Maya (manual payment + reference number).

   HOW TO UPDATE
   - Replace "number" with your real GCash / Maya mobile number.
   - Replace "name" with the account name shown on GCash / Maya.
   - "qr" is optional: paste a link to your QR screenshot (or a
     data: URI). When empty, the checkout shows a placeholder.

   You (the admin) verify every e-wallet payment in the dashboard:
   Orders → open the order → "Mark as Paid".
   ============================================================ */

window.BRIMCO_PAYMENT_CONFIG = {
  gcash: {
    label: "GCash",
    number: "0966 349 4590",
    name: "Nelvin Faustino",
    qr: ""
  },
  maya: {
    label: "Maya",
    number: "0966 349 4590",
    name: "Nelvin Faustino",
    qr: ""
  }
};
