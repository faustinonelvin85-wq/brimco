-- ============================================================
-- BRIMCO — e-wallet payment tracking migration
-- GCash / Maya manual payment: payment_status + payment_reference
-- Run once in Supabase → SQL Editor → Run. Safe to re-run.
-- ============================================================

alter table brimco_orders add column if not exists payment_status text not null default 'Unpaid';
alter table brimco_orders add column if not exists payment_reference text not null default '';

-- Updated atomic order RPC (derives payment_status server-side)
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

-- Backfill: existing fulfilled e-wallet orders are already paid.
update brimco_orders
  set payment_status = 'Paid'
  where payment in ('GCash', 'Maya')
    and status in ('Confirmed', 'Shipped', 'Delivered')
    and payment_status = 'Unpaid';
