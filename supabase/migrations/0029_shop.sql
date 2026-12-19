-- Magazin: products managed by staff, orders placed by members (card via Stripe or pay at the club).
-- Safe to run more than once.

create table if not exists public.shop_products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text check (char_length(description) <= 2000),
  price_cents integer not null check (price_cents >= 0),
  image_paths text[] not null default '{}',
  sizes text[] not null default '{}',
  stock integer check (stock is null or stock >= 0),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'confirmed', 'ready', 'delivered', 'cancelled')),
  payment_method text not null check (payment_method in ('club', 'card')),
  paid boolean not null default false,
  paid_at timestamptz,
  total_cents integer not null check (total_cents >= 0),
  note text check (char_length(note) <= 500),
  admin_note text check (char_length(admin_note) <= 500),
  stripe_session_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shop_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders (id) on delete cascade,
  product_id uuid references public.shop_products (id) on delete set null,
  name text not null,
  size text,
  price_cents integer not null,
  qty integer not null check (qty between 1 and 20)
);

create index if not exists shop_products_sort_idx on public.shop_products (sort_order, created_at desc);
create index if not exists shop_orders_user_idx on public.shop_orders (user_id, created_at desc);
create index if not exists shop_orders_status_idx on public.shop_orders (status, created_at desc);
create index if not exists shop_order_items_order_idx on public.shop_order_items (order_id);

alter table public.shop_products enable row level security;
alter table public.shop_orders enable row level security;
alter table public.shop_order_items enable row level security;

revoke all on public.shop_products, public.shop_orders, public.shop_order_items from anon, authenticated;
grant select, insert, update, delete on public.shop_products to authenticated;
grant select on public.shop_orders, public.shop_order_items to authenticated;
grant update (paid, paid_at, admin_note, updated_at) on public.shop_orders to authenticated;

drop policy if exists shop_products_select on public.shop_products;
create policy shop_products_select on public.shop_products
  for select to authenticated using (active or (select public.is_staff()));
drop policy if exists shop_products_staff_insert on public.shop_products;
create policy shop_products_staff_insert on public.shop_products
  for insert to authenticated with check ((select public.is_staff()));
drop policy if exists shop_products_staff_update on public.shop_products;
create policy shop_products_staff_update on public.shop_products
  for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
drop policy if exists shop_products_staff_delete on public.shop_products;
create policy shop_products_staff_delete on public.shop_products
  for delete to authenticated using ((select public.is_staff()));

drop policy if exists shop_orders_select on public.shop_orders;
create policy shop_orders_select on public.shop_orders
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_staff()));
drop policy if exists shop_orders_staff_update on public.shop_orders;
create policy shop_orders_staff_update on public.shop_orders
  for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

drop policy if exists shop_order_items_select on public.shop_order_items;
create policy shop_order_items_select on public.shop_order_items
  for select to authenticated using (
    exists (select 1 from public.shop_orders o where o.id = order_id and (o.user_id = (select auth.uid()) or (select public.is_staff())))
  );

-- Places an order with server-side prices and stock; p_items = [{"product_id": uuid, "qty": int, "size": text|null}].
create or replace function public.shop_place_order(p_items jsonb, p_method text, p_note text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_order uuid;
  v_total integer := 0;
  v_item jsonb;
  v_qty integer;
  v_size text;
  p public.shop_products%rowtype;
begin
  if v_uid is null then
    raise exception 'Autentifică-te ca să comanzi.' using errcode = '42501';
  end if;
  if p_method not in ('club', 'card') then
    raise exception 'Metodă de plată invalidă.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 30 then
    raise exception 'Coșul este gol.';
  end if;

  insert into public.shop_orders (user_id, payment_method, total_cents, note)
  values (v_uid, p_method, 0, nullif(left(trim(coalesce(p_note, '')), 500), ''))
  returning id into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item ->> 'qty')::integer, 0);
    v_size := nullif(trim(coalesce(v_item ->> 'size', '')), '');
    if v_qty < 1 or v_qty > 20 then
      raise exception 'Cantitate invalidă.';
    end if;
    select * into p from public.shop_products where id = (v_item ->> 'product_id')::uuid and active for update;
    if not found then
      raise exception 'Un produs din coș nu mai este disponibil.';
    end if;
    if cardinality(p.sizes) > 0 and (v_size is null or not v_size = any(p.sizes)) then
      raise exception 'Alege mărimea pentru „%”.', p.name;
    end if;
    if cardinality(p.sizes) = 0 then
      v_size := null;
    end if;
    if p.stock is not null then
      if p.stock < v_qty then
        raise exception 'Stoc insuficient pentru „%” (mai sunt %).', p.name, p.stock;
      end if;
      update public.shop_products set stock = stock - v_qty, updated_at = now() where id = p.id;
    end if;
    insert into public.shop_order_items (order_id, product_id, name, size, price_cents, qty)
    values (v_order, p.id, p.name, v_size, p.price_cents, v_qty);
    v_total := v_total + p.price_cents * v_qty;
  end loop;

  update public.shop_orders set total_cents = v_total where id = v_order;
  return v_order;
end $$;

-- Staff move an order through its statuses; a member may only cancel their own new, unpaid order.
-- Cancelling puts the items back in stock.
create or replace function public.shop_set_order_status(p_order uuid, p_status text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.shop_orders%rowtype;
  v_staff boolean := public.is_staff();
begin
  if p_status not in ('new', 'confirmed', 'ready', 'delivered', 'cancelled') then
    raise exception 'Status invalid.';
  end if;
  select * into o from public.shop_orders where id = p_order for update;
  if not found then
    raise exception 'Comanda nu există.';
  end if;
  if not v_staff and not (o.user_id = auth.uid() and o.status = 'new' and not o.paid and p_status = 'cancelled') then
    raise exception 'Nu poți modifica această comandă.' using errcode = '42501';
  end if;
  if o.status = p_status then
    return;
  end if;
  if o.status = 'cancelled' then
    raise exception 'Comanda a fost anulată și nu mai poate fi redeschisă.';
  end if;
  if p_status = 'cancelled' then
    update public.shop_products sp
    set stock = sp.stock + i.qty, updated_at = now()
    from public.shop_order_items i
    where i.order_id = o.id and i.product_id = sp.id and sp.stock is not null;
  end if;
  update public.shop_orders set status = p_status, updated_at = now() where id = o.id;
end $$;

revoke execute on function public.shop_place_order(jsonb, text, text) from public, anon;
revoke execute on function public.shop_set_order_status(uuid, text) from public, anon;
grant execute on function public.shop_place_order(jsonb, text, text) to authenticated;
grant execute on function public.shop_set_order_status(uuid, text) to authenticated;
