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
  enabled: false,

  /* From Supabase dashboard → Project Settings → API. */
  url: "YOUR_PROJECT_URL",

  /* From Supabase dashboard → Project Settings → API → anon public. */
  anonKey: "YOUR_ANON_KEY",

  /* Emails that get the admin role automatically when their
     profile is first created (used for the demo admin account). */
  adminEmails: ["admin@brimco.ph"]
};
