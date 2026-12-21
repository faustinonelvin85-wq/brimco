/* ============================================================
   BRIMCO. — email-config.js
   Configuration for EmailJS (https://www.emailjs.com).

   HOW TO SET UP
   1. Create a free account at emailjs.com (200 emails/month).
   2. Email Services → Add New Service → Gmail → Connect Account.
      Copy the Service ID below.
   3. Email Templates → create three templates (password reset,
      order confirmation, status update). Copy each Template ID.
      Exact HTML to paste is in README.md / setup notes.
   4. Account → General → copy your Public Key.
   5. Fill in the values below and flip "enabled" to true.

   The public key is safe to commit — EmailJS keys are designed
   to be used client-side.
   ============================================================ */

window.BRIMCO_EMAIL_CONFIG = {
  /* Flip to true once the IDs below are filled in. */
  enabled: false,

  /* From EmailJS dashboard → Account → General. */
  publicKey: "YOUR_PUBLIC_KEY",

  /* From EmailJS dashboard → Email Services. */
  serviceId: "YOUR_SERVICE_ID",

  /* From EmailJS dashboard → Email Templates. */
  templates: {
    reset: "YOUR_RESET_TEMPLATE_ID",
    order: "YOUR_ORDER_TEMPLATE_ID",
    status: "YOUR_STATUS_TEMPLATE_ID"
  }
};
