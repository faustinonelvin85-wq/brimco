/* ============================================================
   BRIMCO. — supabase-config.js
   Configuration for the Supabase backend (https://supabase.com).

   HOW TO SET UP
   1. Create a free project at supabase.com (free tier, no card).
   2. Open SQL Editor → paste supabase-schema.sql → Run.
      (This creates the brimco_* tables + policies.)
   3. Project Settings → API → copy:
        - Project URL
        - anon public key
   4. Fill both values below and flip "enabled" to true.

   The anon key is safe to commit — it only works together with
   the Row Level Security policies defined in the schema.

   Until configured, the shop keeps working exactly as before:
   all data stays in localStorage (demo mode).
   ============================================================ */

window.BRIMCO_SUPABASE_CONFIG = {
  /* Flip to true once the values below are filled in. */
  enabled: true,

  /* From Supabase dashboard → Project Settings → API. */
  url: "https://ciwejfcnmkbehknowwyw.supabase.co",

  /* From Supabase dashboard → Project Settings → API → publishable/anon key. */
  anonKey: "sb_publishable_w6XqGbfIE8lfno7rDMwK7A_ft6UfNuT",

  /* Emails that get the admin role automatically when their
     profile is first created (used for the demo admin account). */
  adminEmails: ["admin@brimco.ph"]
};
