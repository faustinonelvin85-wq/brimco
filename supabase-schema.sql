-- ============================================================
-- BRIMCO. — Supabase schema v2 (secure)
-- Paste this whole file in Supabase → SQL Editor → Run.
--
-- v2 improvements over v1:
--   1. place_order()  — atomic order transaction: stock check +
--      decrement + order insert in one server-side operation.
--      Server also re-validates promos and recomputes totals.
--   2. True Row Level Security — customers see only their own
--      orders/profile; writes are admin-only where appropriate.
--   3. Works with Supabase Auth — admin check reads the
--      brimco_users.role column for auth.uid().
--
-- Idempotent: safe to re-run.
-- ============================================================

-- ---------- TABLES ----------
create table if not exists brimco_users (
  id         text primary key,
  name       text not null,
  email      text not null unique,
  phone      text default '',
  role       text not null default 'customer',
  pass       text not null default '',
  created_at timestamptz default now()
);

create table if not exists brimco_orders (
  id               text primary key,
  user_id          text,
  customer_name    text not null default 'Guest',
  customer_email   text default '',
  customer_phone   text default '',
  customer_address text default '',
  payment          text not null default 'Cash on Delivery',
  payment_status   text not null default 'Unpaid',
  payment_reference text not null default '',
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

-- v2.1 migration: add e-wallet payment tracking columns to
-- existing databases (safe to re-run).
alter table brimco_orders add column if not exists payment_status text not null default 'Unpaid';
alter table brimco_orders add column if not exists payment_reference text not null default '';

create index if not exists brimco_orders_user_idx on brimco_orders (user_id);

create table if not exists brimco_stock (
  product_id text primary key,
  qty        integer not null default 0,
  updated_at timestamptz default now()
);

create table if not exists brimco_promos (
  code         text primary key,
  label        text not null default '',
  type         text not null default 'percent',
  value        numeric not null default 0,
  min_subtotal numeric not null default 0,
  free_ship    boolean not null default false,
  active       boolean not null default true
);

create table if not exists brimco_resets (
  email      text primary key,
  code       text not null,
  expires_at timestamptz not null,
  created_at timestamptz default now()
);

-- ============================================================
-- 1) ATOMIC ORDER — place_order(jsonb)
-- One transaction does: validate + lock stock rows → revalidate
-- promo → recompute totals → decrement stock → insert order.
-- Stock race conditions are impossible: the database itself
-- rejects the order when inventory is short.
-- ============================================================
create or replace function public.place_order(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items_sorted jsonb;
  v_item         jsonb;
  v_product_id   text;
  v_qty          int;
  v_price        numeric;
  v_name         text;
  v_available    int;
  v_subtotal     numeric := 0;
  v_discount     numeric := 0;
  v_free_ship    boolean := false;
  v_promo_code   text := '';
  v_promo        brimco_promos%rowtype;
  v_shipping     numeric;
  v_user_id      text;
  v_order_id     text;
  v_status       text;
  v_payment      text;
  v_pay_status   text;
  v_pay_ref      text;
  v_order_items  jsonb := '[]'::jsonb;
  v_customer     jsonb;
  v_email        text;
begin
  -- items must be a non-empty array
  if payload->'items' is null or jsonb_typeof(payload->'items') <> 'array'
     or jsonb_array_length(payload->'items') = 0 then
    return jsonb_build_object('ok', false, 'error', 'Your bag is empty.');
  end if;

  -- customer name required
  v_customer := coalesce(payload->'customer', '{}'::jsonb);
  if coalesce(v_customer->>'name', '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Customer name is required.');
  end if;
  v_email := lower(coalesce(v_customer->>'email', ''));

  -- resolve the signed-in user (Auth) or fall back to the payload (guest)
  v_user_id := coalesce(nullif(payload->>'userId', ''), auth.uid()::text);

  -- sort by product id so row locks are always taken in the same
  -- order (prevents deadlocks between concurrent checkouts)
  select coalesce(jsonb_agg(x order by x->>'id'), '[]'::jsonb)
    into v_items_sorted
    from jsonb_array_elements(payload->'items') x;

  -- ---------- pass 1: lock + validate stock, compute subtotal ----------
  for v_item in select * from jsonb_array_elements(v_items_sorted) loop
    v_product_id := v_item->>'id';
    v_qty  := least(greatest(coalesce((v_item->>'qty')::int, 1), 1), 99);
    v_price := greatest(coalesce((v_item->>'price')::numeric, 0), 0);
    v_name := coalesce(v_item->>'name', 'Cap');

    if v_product_id is null or v_product_id = '' then
      return jsonb_build_object('ok', false, 'error', 'An item in your bag is missing a product.');
    end if;

    select qty into v_available
      from brimco_stock
      where product_id = v_product_id
      for update;

    if not found or v_available < v_qty then
      return jsonb_build_object(
        'ok', false,
        'error', 'Sorry, only ' || coalesce(v_available, 0) || ' left of ' || v_name || '. Please update your cart.'
      );
    end if;

    v_subtotal := v_subtotal + v_price * v_qty;
  end loop;

  -- ---------- promo revalidation (server-side, cannot be faked) ----------
  if coalesce(payload->>'promoCode', '') <> '' then
    select * into v_promo
      from brimco_promos
      where code = upper(btrim(payload->>'promoCode'))
        and active;

    if found and v_subtotal >= v_promo.min_subtotal then
      if v_promo.type = 'percent' then
        v_discount := round(v_subtotal * v_promo.value) / 100;
      elsif v_promo.type = 'flat' then
        v_discount := least(v_promo.value, v_subtotal);
      end if;
      v_free_ship  := v_promo.free_ship;
      v_promo_code := v_promo.code;
    end if;
  end if;

  v_shipping := case
    when v_free_ship or v_subtotal >= 1500 or v_subtotal = 0 then 0
    else 79
  end;

  -- ---------- pass 2: decrement stock + build item list ----------
  for v_item in select * from jsonb_array_elements(v_items_sorted) loop
    v_product_id := v_item->>'id';
    v_qty  := least(greatest(coalesce((v_item->>'qty')::int, 1), 1), 99);
    v_price := greatest(coalesce((v_item->>'price')::numeric, 0), 0);

    update brimco_stock
      set qty = qty - v_qty, updated_at = now()
      where product_id = v_product_id;

    v_order_items := v_order_items || jsonb_build_object(
      'id', v_product_id,
      'name', coalesce(v_item->>'name', 'Cap'),
      'category', coalesce(v_item->>'category', ''),
      'price', v_price,
      'qty', v_qty,
      'image', coalesce(v_item->>'image', '')
    );
  end loop;

  -- ---------- unique order id ----------
  loop
    v_order_id := 'BR-' || ((random() * 900000)::int + 100000)::text;
    exit when not exists (select 1 from brimco_orders where id = v_order_id);
  end loop;

  v_status := coalesce(payload->>'status', 'Pending');
  if v_status not in ('Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled') then
    v_status := 'Pending';
  end if;

  -- payment method + e-wallet reference (GCash / Maya).
  -- payment_status is derived here, never trusted from the client.
  v_payment := coalesce(nullif(btrim(payload->>'payment'), ''), 'Cash on Delivery');
  v_pay_ref := upper(left(btrim(coalesce(payload->>'payment_reference', '')), 40));
  if v_payment in ('GCash', 'Maya') and v_pay_ref <> '' then
    v_pay_status := 'Awaiting Verification';
  else
    v_pay_status := 'Unpaid';
  end if;

  -- ---------- insert the order ----------
  insert into brimco_orders (
    id, user_id, customer_name, customer_email, customer_phone,
    customer_address, payment, payment_status, payment_reference,
    items, subtotal, discount, promo,
    shipping, total, status, stock_restored, created_at, updated_at
  ) values (
    v_order_id, v_user_id,
    coalesce(v_customer->>'name', 'Guest'), v_email,
    coalesce(v_customer->>'phone', ''), coalesce(v_customer->>'address', ''),
    v_payment, v_pay_status, v_pay_ref,
    v_order_items, v_subtotal, v_discount, v_promo_code,
    v_shipping, v_subtotal - v_discount + v_shipping,
    v_status, false, now(), now()
  );

  return jsonb_build_object('ok', true, 'order', jsonb_build_object(
    'id', v_order_id,
    'userId', v_user_id,
    'customer', jsonb_build_object(
      'name', coalesce(v_customer->>'name', 'Guest'),
      'email', v_email,
      'phone', coalesce(v_customer->>'phone', ''),
      'address', coalesce(v_customer->>'address', '')
    ),
    'payment', v_payment,
    'paymentStatus', v_pay_status,
    'paymentReference', v_pay_ref,
    'items', v_order_items,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'promo', v_promo_code,
    'shipping', v_shipping,
    'total', v_subtotal - v_discount + v_shipping,
    'status', v_status,
    'stockRestored', false,
    'createdAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ));
end;
$$;

grant execute on function public.place_order(jsonb) to anon, authenticated;

-- ============================================================
-- 2) ROW LEVEL SECURITY — true policies (replaces v1 open access)
--    - customers read only their own orders / profile
--    - admin checks are done IN the database via is_admin()
--    - guest checkouts go through place_order() (security
--      definer, bypasses RLS) so anon inserts stay locked
-- ============================================================
alter table brimco_users  enable row level security;
alter table brimco_orders enable row level security;
alter table brimco_stock  enable row level security;
alter table brimco_promos enable row level security;
alter table brimco_resets enable row level security;

-- remove v1 demo policies if they exist
drop policy if exists "anon full access users"  on brimco_users;
drop policy if exists "anon full access orders" on brimco_orders;
drop policy if exists "anon full access stock"  on brimco_stock;
drop policy if exists "anon full access promos" on brimco_promos;
drop policy if exists "anon full access resets" on brimco_resets;

-- ---------- admin helper (checks the profile table itself) ----------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from brimco_users u
    where u.id = auth.uid()::text and u.role = 'admin'
  );
$$;

-- ---------- USERS: own profile only (or admin) ----------
drop policy if exists "users select own or admin" on brimco_users;
create policy "users select own or admin" on brimco_users for select
  using (id = auth.uid()::text or public.is_admin());

drop policy if exists "users insert own" on brimco_users;
create policy "users insert own" on brimco_users for insert
  with check (id = auth.uid()::text);

drop policy if exists "users update own or admin" on brimco_users;
create policy "users update own or admin" on brimco_users for update
  using (id = auth.uid()::text or public.is_admin())
  with check (id = auth.uid()::text or public.is_admin());

-- ---------- ORDERS: read own / admin; writes admin or via RPC ----------
drop policy if exists "orders select own or admin" on brimco_orders;
create policy "orders select own or admin" on brimco_orders for select
  using (user_id = auth.uid()::text or public.is_admin());

drop policy if exists "orders insert own or admin" on brimco_orders;
create policy "orders insert own or admin" on brimco_orders for insert
  with check (user_id = auth.uid()::text or public.is_admin());

drop policy if exists "orders update admin" on brimco_orders;
create policy "orders update admin" on brimco_orders for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "orders delete admin" on brimco_orders;
create policy "orders delete admin" on brimco_orders for delete
  using (public.is_admin());

-- ---------- STOCK: public read; writes admin only ----------
-- (place_order() bypasses RLS as security definer)
drop policy if exists "stock public read" on brimco_stock;
create policy "stock public read" on brimco_stock for select
  using (true);

drop policy if exists "stock admin write" on brimco_stock;
create policy "stock admin write" on brimco_stock for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "stock admin insert" on brimco_stock;
create policy "stock admin insert" on brimco_stock for insert
  with check (public.is_admin());

-- ---------- PROMOS: active codes public read; writes admin only ----------
drop policy if exists "promos public read" on brimco_promos;
create policy "promos public read" on brimco_promos for select
  using (true);

drop policy if exists "promos admin write" on brimco_promos;
create policy "promos admin write" on brimco_promos for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "promos admin insert" on brimco_promos;
create policy "promos admin insert" on brimco_promos for insert
  with check (public.is_admin());

-- ---------- RESETS: no client policies at all ----------
-- With Supabase Auth enabled, password resets go through Auth
-- (resetPasswordForEmail), so this table stays locked. It is only
-- used by the local demo mode, which never touches the cloud.

-- ============================================================
-- 3) BASE TABLE GRANTS
-- Supabase does not grant table privileges to anon / authenticated
-- by default. RLS policies above decide which ROWS each role can
-- touch; these grants only allow the roles to reach the tables.
-- ============================================================
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table
  brimco_users, brimco_orders, brimco_stock, brimco_promos, brimco_resets
  to authenticated;
-- Guests (anon): storefront reads + place_order() RPC only.
-- RLS still limits anon to public stock/promo reads.
grant select, insert, update on table
  brimco_users, brimco_orders, brimco_stock, brimco_promos, brimco_resets
  to anon;




