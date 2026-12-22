-- ============================================================
-- BRIMCO. — Supabase schema
-- Paste this whole file in Supabase → SQL Editor → Run.
--
-- Creates the tables the shop syncs with:
--   brimco_users    — customer + admin accounts
--   brimco_orders   — one row per order (items stored as JSONB)
--   brimco_stock    — per-product stock counts
--   brimco_promos   — promo codes
--   brimco_resets   — short-lived password reset codes
--
-- Row Level Security is enabled with demo-grade policies: the
-- anon key (public, used by the storefront) has full access to
-- these tables. Good enough for the demo shop; tighten the
-- policies before taking real payments.
-- ============================================================

-- ---------- USERS ----------
create table if not exists brimco_users (
  id         text primary key,
  name       text not null,
  email      text not null unique,
  phone      text default '',
  role       text not null default 'customer',
  pass       text not null,
  created_at timestamptz default now()
);

-- ---------- ORDERS ----------
create table if not exists brimco_orders (
  id               text primary key,
  user_id          text,
  customer_name    text not null default 'Guest',
  customer_email   text default '',
  customer_phone   text default '',
  customer_address text default '',
  payment          text not null default 'Cash on Delivery',
  items            jsonb not null default '[]'::jsonb,
  subtotal         numeric not null default 0,
  discount         numeric not null default 0,
  promo            text not null default '',
  shipping         numeric not null default 0,
  total            numeric not null default 0,
  status           text not null default 'Pending',
  stock_restored   boolean not null default false,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);

create index if not exists brimco_orders_user_idx on brimco_orders (user_id);

-- ---------- STOCK ----------
create table if not exists brimco_stock (
  product_id text primary key,
  qty        integer not null default 0,
  updated_at timestamptz default now()
);

-- ---------- PROMOS ----------
create table if not exists brimco_promos (
  code         text primary key,
  label        text not null default '',
  type         text not null default 'percent',
  value        numeric not null default 0,
  min_subtotal numeric not null default 0,
  free_ship    boolean not null default false,
  active       boolean not null default true
);

-- ---------- PASSWORD RESETS ----------
create table if not exists brimco_resets (
  email      text primary key,
  code       text not null,
  expires_at timestamptz not null,
  created_at timestamptz default now()
);

-- ============================================================
-- ROW LEVEL SECURITY (demo-grade: anon key has full access)
-- ============================================================
alter table brimco_users  enable row level security;
alter table brimco_orders enable row level security;
alter table brimco_stock  enable row level security;
alter table brimco_promos enable row level security;
alter table brimco_resets enable row level security;

create policy "anon full access users"  on brimco_users  for all using (true) with check (true);
create policy "anon full access orders" on brimco_orders for all using (true) with check (true);
create policy "anon full access stock"  on brimco_stock  for all using (true) with check (true);
create policy "anon full access promos" on brimco_promos for all using (true) with check (true);
create policy "anon full access resets" on brimco_resets for all using (true) with check (true);
