-- =====================================================================
-- OmniDrop π — Esquema inicial de Supabase (Fase 5, bloque 1)
-- Copiar y pegar completo en Supabase > SQL Editor > Run.
-- Idempotente: se puede ejecutar más de una vez sin duplicar nada.
--
-- Seguridad (RLS):
--   * Todas las tablas tienen Row Level Security activado y NINGUNA
--     política para "anon" ni "authenticated": con la clave pública
--     no se puede leer ni escribir nada.
--   * Solo el servidor (Route Handlers con SUPABASE_SERVICE_ROLE_KEY)
--     accede a los datos; esa clave salta RLS por diseño de Supabase.
--   * Las políticas por actor (cliente, comercio, rider, admin) se
--     agregan cuando exista identidad verificada en servidor (Pi).
--   * Realtime queda habilitado para pedidos y ubicaciones, pero los
--     navegadores no reciben eventos hasta que existan esas políticas.
--
-- Aclaraciones:
--   * Montos en Pi y el tipo de cambio fijado (Rate Lock) se guardan
--     tal como los calcula la app. El reparto comercio/rider/plataforma
--     es informativo: NO es una liquidación ni un escrow.
--   * Bloque 2 (01/12/2026): los PIN de retiro/entrega y el token QR ya
--     NO viajan en "payload". Se guardan como hash SHA-256 en
--     omnidrop_order_secrets (sin realtime, solo servidor) y el retiro y
--     la entrega se validan en el servidor (/api/orders/custody).
--   * Bloque 4B (decisión del fundador): la misma tabla guarda también el
--     código en claro, para que el comercio recupere su código de retiro
--     y el cliente su PIN de entrega (/api/orders/codes). Nunca se envía
--     a un rider ni dentro de un pedido.
--   * De los documentos de identidad solo se guarda la versión
--     enmascarada; los archivos no se suben a esta base.
--   * "create table if not exists" no modifica tablas ya existentes:
--     los cambios de columnas futuros irán en migraciones aparte.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Función común: mantener updated_at
-- ---------------------------------------------------------------------
create or replace function public.omnidrop_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Pedidos y mandados
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_orders (
  id                          text primary key,
  store_id                    text,                          -- null en mandados
  customer_username           text not null,
  customer_phone              text,
  status                      text not null default 'new'
                              check (status in ('new', 'preparing', 'ready', 'delivered', 'cancelled')),
  is_courier                  boolean not null default false, -- mandado
  items                       jsonb not null default '[]'::jsonb,
  description                 text,
  address                     text not null,
  pickup_address              text,
  pickup_latitude             double precision check (pickup_latitude between -90 and 90),
  pickup_longitude            double precision check (pickup_longitude between -180 and 180),
  delivery_latitude           double precision check (delivery_latitude between -90 and 90),
  delivery_longitude          double precision check (delivery_longitude between -180 and 180),
  distance_km                 numeric(8, 3) check (distance_km >= 0),
  -- Montos en Pi y Rate Lock (moneda local fijada al crear el pedido)
  total_pi                    numeric(20, 7) not null check (total_pi >= 0),
  promo_discount_pi           numeric(20, 7) check (promo_discount_pi >= 0),
  promo_label                 text,
  free_delivery               boolean not null default false,
  rider_fee_pi                numeric(20, 7) check (rider_fee_pi >= 0),
  platform_commission_percent numeric(5, 2) check (platform_commission_percent between 0 and 100),
  platform_commission_pi      numeric(20, 7),
  local_currency              text,
  pi_rate_locked              numeric(20, 7) check (pi_rate_locked > 0),
  -- Reparto informativo (no es liquidación)
  split_merchant_pi           numeric(20, 7),
  split_rider_pi              numeric(20, 7),
  split_admin_pi              numeric(20, 7),
  -- Asignación y custodia
  claimed_by_rider_id         text,
  claimed_at                  timestamptz,
  picked_up                   boolean not null default false,
  delivered_at                timestamptz,
  previous_rider_assignments  jsonb not null default '[]'::jsonb,
  -- Preparación
  prep_time_minutes           integer check (prep_time_minutes >= 0),
  prep_delay_minutes          integer not null default 0 check (prep_delay_minutes >= 0),
  delayed                     boolean not null default false,
  -- Historial
  events                      jsonb not null default '[]'::jsonb,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

-- Fase 5, bloque 2: pedido completo tal como lo usa la app, para la prueba
-- entre dispositivos. Desde el Bloque 2 de la auditoría (01/12/2026) el
-- payload ya no lleva PINs ni token QR (ver omnidrop_order_secrets).
alter table public.omnidrop_orders add column if not exists payload jsonb;

create index if not exists omnidrop_orders_status_idx     on public.omnidrop_orders (status);
create index if not exists omnidrop_orders_store_idx      on public.omnidrop_orders (store_id);
create index if not exists omnidrop_orders_rider_idx      on public.omnidrop_orders (claimed_by_rider_id);
create index if not exists omnidrop_orders_created_at_idx on public.omnidrop_orders (created_at desc);

-- ---------------------------------------------------------------------
-- 1b. Secretos de custodia (Bloque 2, 01/12/2026)
-- Hash SHA-256 de "idPedido:campo:valor" (campo = pickupPin,
-- pickupQrToken o deliveryPin). Solo el servidor lee esta tabla: RLS sin
-- políticas y fuera de Realtime. pickup_code_id = últimos 8 caracteres
-- del token QR vigente (no es secreto: sirve para que cada dispositivo
-- sepa si su código de retiro sigue siendo el actual).
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_order_secrets (
  order_id           text primary key references public.omnidrop_orders (id) on delete cascade,
  pickup_pin_hash    text,
  pickup_qr_hash     text,
  delivery_pin_hash  text,
  pickup_code_id     text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Migración idempotente: PINs que quedaron dentro de payload antes del
-- Bloque 2 pasan a hash en omnidrop_order_secrets y se borran del payload.
insert into public.omnidrop_order_secrets
  (order_id, pickup_pin_hash, pickup_qr_hash, delivery_pin_hash, pickup_code_id)
select
  o.id,
  case when coalesce(o.payload ->> 'pickupPin', '') <> ''
    then encode(sha256(convert_to(o.id || ':pickupPin:' || (o.payload ->> 'pickupPin'), 'UTF8')), 'hex') end,
  case when coalesce(o.payload ->> 'pickupQrToken', '') <> ''
    then encode(sha256(convert_to(o.id || ':pickupQrToken:' || (o.payload ->> 'pickupQrToken'), 'UTF8')), 'hex') end,
  case when coalesce(o.payload ->> 'deliveryPin', '') <> ''
    then encode(sha256(convert_to(o.id || ':deliveryPin:' || (o.payload ->> 'deliveryPin'), 'UTF8')), 'hex') end,
  case when coalesce(o.payload ->> 'pickupQrToken', '') <> ''
    then right(o.payload ->> 'pickupQrToken', 8) end
from public.omnidrop_orders o
where o.payload ?| array['pickupPin', 'pickupQrToken', 'deliveryPin']
on conflict (order_id) do nothing;

update public.omnidrop_orders
set payload = payload - 'pickupPin' - 'pickupQrToken' - 'deliveryPin'
where payload ?| array['pickupPin', 'pickupQrToken', 'deliveryPin'];

-- ---------------------------------------------------------------------
-- 2. Última ubicación conocida de cada rider
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_rider_locations (
  rider_id    text primary key,
  order_id    text references public.omnidrop_orders (id) on delete set null,
  latitude    double precision not null check (latitude between -90 and 90),
  longitude   double precision not null check (longitude between -180 and 180),
  accuracy_m  numeric(8, 2) check (accuracy_m >= 0),
  heading_deg numeric(5, 2) check (heading_deg >= 0 and heading_deg < 360),
  speed_kmh   numeric(6, 2) check (speed_kmh >= 0),
  updated_at  timestamptz not null default now()
);

create index if not exists omnidrop_rider_locations_order_idx on public.omnidrop_rider_locations (order_id);

-- ---------------------------------------------------------------------
-- 3. Tickets de soporte
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_support_tickets (
  id                 text primary key,
  source             text not null check (source in ('customer', 'merchant', 'rider')),
  category           text not null,
  issue              text not null,
  details            text not null default '',
  order_id           text references public.omnidrop_orders (id) on delete set null,
  store_id           text,
  rider_id           text,
  priority           text check (priority is null or priority = 'urgent'),
  appeal             boolean not null default false,
  status             text not null default 'open' check (status in ('open', 'in_review', 'resolved')),
  replies            jsonb not null default '[]'::jsonb,
  review_started_at  timestamptz,
  resolved_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists omnidrop_support_tickets_status_idx on public.omnidrop_support_tickets (status);
create index if not exists omnidrop_support_tickets_order_idx  on public.omnidrop_support_tickets (order_id);
create index if not exists omnidrop_support_tickets_rider_idx  on public.omnidrop_support_tickets (rider_id);

-- ---------------------------------------------------------------------
-- 4. Solicitudes de alta de comercios
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_merchant_applications (
  id                  text primary key,
  store_name          text not null,
  category            text not null,
  address             text not null,
  city                text not null,
  owner_name          text not null,
  pi_username         text not null,
  contact             text not null,
  commission_percent  numeric(5, 2) not null check (commission_percent between 0 and 100),
  terms_accepted_at   timestamptz not null,
  contract_version    text,
  signature_name      text,
  signed_at           timestamptz,
  status              text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_at         timestamptz,
  reviewed_by         text,
  submitted_at        timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists omnidrop_merchant_applications_status_idx on public.omnidrop_merchant_applications (status);
create index if not exists omnidrop_merchant_applications_user_idx   on public.omnidrop_merchant_applications (pi_username);

-- ---------------------------------------------------------------------
-- 5. Altas contractuales de riders
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_rider_registrations (
  id                       text primary key,
  rider_id                 text not null unique,
  full_name                text not null,
  pi_username              text not null,
  vehicle                  text not null check (vehicle in ('bike', 'motorcycle', 'car')),
  document_type            text check (document_type in ('dni', 'nin', 'aadhaar', 'nric', 'rrn', 'passport', 'license')),
  document_masked          text not null,                  -- nunca el número completo
  license_confirmed        boolean not null default false,
  insurance_policy_number  text not null default '',
  emergency_contact_name   text not null,
  emergency_contact_phone  text not null,
  contract_version         text not null,
  safety_accepted_at       timestamptz not null,
  signature_name           text not null,
  signed_at                timestamptz not null,
  -- Documentación de moto/auto: solo metadatos (nombre, tipo, tamaño)
  documents                jsonb not null default '[]'::jsonb,
  documents_status         text not null default 'not_required'
                           check (documents_status in ('not_required', 'pending_review', 'verified')),
  documents_verified_at    timestamptz,
  documents_verified_by    text,
  status                   text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_at              timestamptz,
  reviewed_by              text,
  submitted_at             timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create index if not exists omnidrop_rider_registrations_status_idx on public.omnidrop_rider_registrations (status);
create index if not exists omnidrop_rider_registrations_user_idx   on public.omnidrop_rider_registrations (pi_username);

-- ---------------------------------------------------------------------
-- 1c. Bloque 3 (01/12/2026): límite de intentos de PIN/QR en custodia
-- 5 intentos fallidos por pedido y tipo (retiro / entrega) bloquean 15
-- minutos desde el último intento (la API responde 429). Un acierto
-- vuelve el contador a 0.
-- ---------------------------------------------------------------------
alter table public.omnidrop_order_secrets add column if not exists pickup_attempts     integer not null default 0;
alter table public.omnidrop_order_secrets add column if not exists pickup_attempt_at   timestamptz;
alter table public.omnidrop_order_secrets add column if not exists delivery_attempts   integer not null default 0;
alter table public.omnidrop_order_secrets add column if not exists delivery_attempt_at timestamptz;

-- Reserva un intento de forma atómica (fila bloqueada con FOR UPDATE, así
-- pedidos en paralelo no pueden saltarse el límite).
-- Devuelve: número de intento (1..5), 0 si está bloqueado, -1 si el
-- pedido no tiene secretos.
create or replace function public.omnidrop_custody_attempt(p_order_id text, p_kind text)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_attempts integer;
  v_at       timestamptz;
begin
  if p_kind not in ('pickup', 'delivery') then
    raise exception 'invalid custody kind: %', p_kind;
  end if;

  select case when p_kind = 'pickup' then s.pickup_attempts else s.delivery_attempts end,
         case when p_kind = 'pickup' then s.pickup_attempt_at else s.delivery_attempt_at end
    into v_attempts, v_at
    from public.omnidrop_order_secrets s
   where s.order_id = p_order_id
     for update;

  if not found then
    return -1;
  end if;

  if v_attempts >= 5 and v_at > now() - interval '15 minutes' then
    return 0;
  end if;
  if v_attempts >= 5 then
    v_attempts := 0;
  end if;
  v_attempts := v_attempts + 1;

  if p_kind = 'pickup' then
    update public.omnidrop_order_secrets
       set pickup_attempts = v_attempts, pickup_attempt_at = now()
     where order_id = p_order_id;
  else
    update public.omnidrop_order_secrets
       set delivery_attempts = v_attempts, delivery_attempt_at = now()
     where order_id = p_order_id;
  end if;
  return v_attempts;
end;
$$;

revoke all on function public.omnidrop_custody_attempt(text, text) from public, anon, authenticated;
grant execute on function public.omnidrop_custody_attempt(text, text) to service_role;

-- Quién hizo el último cambio: 'demo_sync' (clave compartida de prueba)
-- o 'pi:<uid>' (sesión Pi verificada en servidor).
alter table public.omnidrop_orders          add column if not exists updated_by text;
alter table public.omnidrop_rider_locations add column if not exists updated_by text;

-- ---------------------------------------------------------------------
-- 6. Usuarios Pi verificados y roles (Bloque 3)
-- Se crean con role = 'customer' al iniciar sesión (/api/session). Los
-- roles operativos los asigna la plataforma (hoy, en el SQL Editor);
-- un nuevo inicio de sesión nunca los sobrescribe.
-- actor_id vincula el rol con la app: id del comercio (merchant) o del
-- rider (rider). Sin actor_id, esos roles no pueden operar.
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_users (
  pi_uid               text primary key,
  username             text not null,
  role                 text not null default 'customer'
                       check (role in ('customer', 'merchant', 'rider', 'admin', 'moderator', 'support')),
  actor_id             text,
  verification_status  text not null default 'pi_verified'
                       check (verification_status in ('pi_verified', 'suspended')),
  pi_verified_at       timestamptz,
  last_login_at        timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists omnidrop_users_username_idx on public.omnidrop_users (username);
create index if not exists omnidrop_users_role_idx     on public.omnidrop_users (role);

-- Bloque 7C: celular vinculado del rider; vincular otro lo reemplaza y revoca el anterior.
alter table public.omnidrop_users add column if not exists rider_device_id text;
alter table public.omnidrop_users add column if not exists rider_device_linked_at timestamptz;
-- Bloque 7D: turno informado por Pi Browser (la app compañera manda GPS solo en turno)
-- y última señal de vida de la app compañera.
alter table public.omnidrop_users add column if not exists rider_shift jsonb;
alter table public.omnidrop_users add column if not exists rider_device_seen_at timestamptz;
-- R10: "Cerrar sesión en todos los dispositivos": las sesiones firmadas antes
-- de este momento quedan cerradas (cookie y copia Bearer, en todos los equipos).
alter table public.omnidrop_users add column if not exists session_valid_after timestamptz;

-- ---------------------------------------------------------------------
-- 1d. Bloque 4B (01/12/2026): códigos recuperables y dueño del pedido
-- Código en claro junto al hash (solo servidor: RLS sin políticas y fuera
-- de Realtime). Los pedidos anteriores solo tienen hash: sus códigos no se
-- pueden recuperar.
-- customer_uid: uid Pi del cliente que creó el pedido con sesión
-- verificada (null en la prueba con clave compartida).
-- ---------------------------------------------------------------------
alter table public.omnidrop_order_secrets add column if not exists pickup_pin      text;
alter table public.omnidrop_order_secrets add column if not exists pickup_qr_token text;
alter table public.omnidrop_order_secrets add column if not exists delivery_pin    text;

alter table public.omnidrop_orders add column if not exists customer_uid text;
create index if not exists omnidrop_orders_customer_uid_idx on public.omnidrop_orders (customer_uid);

-- ---------------------------------------------------------------------
-- 7. Bloque 4C (01/12/2026): estado operativo compartido y cotizaciones
-- omnidrop_shared_state: una fila por clave ('platform_config' y
-- 'merchant_operations'); /api/shared-state la lee y la mezcla por sección.
-- omnidrop_quotes: cotización del servidor (precios, promos vigentes por
-- reloj del servidor, envío por tramos, Rate Lock de 15 min). POST
-- /api/orders la valida y anota en used_order_ids qué pedido la usó.
-- Solo el servidor accede (RLS sin políticas, fuera de Realtime).
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_shared_state (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.omnidrop_quotes (
  id              text primary key,
  customer_uid    text,
  city_id         text not null,
  payload         jsonb not null,
  total_pi        numeric not null check (total_pi >= 0),
  expires_at      timestamptz not null,
  used_order_ids  jsonb not null default '[]'::jsonb,
  created_at      timestamptz not null default now()
);

create index if not exists omnidrop_quotes_expires_idx  on public.omnidrop_quotes (expires_at);
create index if not exists omnidrop_quotes_customer_idx on public.omnidrop_quotes (customer_uid);

-- ---------------------------------------------------------------------
-- 8. Bloque 5 (01/12/2026): registro idempotente de movimientos
-- Una fila por efecto, con id determinístico (refund:<pedido>,
-- omni_delivery_customer:<pedido>, obligation_rider:<pedido>…): un reintento
-- o dos dispositivos a la vez nunca duplican un reembolso ni un crédito.
-- currency: TEST_PI (saldo de prueba), OMNI (puntos) o PI_OBLIGATION
-- (lo que se le debe a comercio, rider y plataforma: informativo, NO es
-- una liquidación ni un escrow). amount > 0 crédito, < 0 débito.
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_ledger (
  id          text primary key,
  actor_uid   text,
  actor_role  text not null check (actor_role in ('customer', 'merchant', 'rider', 'platform')),
  currency    text not null check (currency in ('TEST_PI', 'OMNI', 'PI_OBLIGATION')),
  amount      numeric not null,
  reason      text not null,
  order_id    text,
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists omnidrop_ledger_actor_idx   on public.omnidrop_ledger (actor_role, actor_uid);
create index if not exists omnidrop_ledger_order_idx   on public.omnidrop_ledger (order_id);
create index if not exists omnidrop_ledger_created_idx on public.omnidrop_ledger (created_at);

-- ---------------------------------------------------------------------
-- 9. Bloque 6B (02/12/2026): pagos reales con Pi (Testnet, usuario → app)
-- Una fila por pago de Pi (Pi.createPayment). /api/pi/approve la crea al
-- aprobar, con los pedidos ya cotizados por el servidor y sus códigos de
-- custodia (drafts) hasta que existan; /api/pi/complete la completa con el
-- txid, crea los pedidos pagados y borra drafts. order_ids es text[] para
-- encontrar el pago de un pedido. order_status 'missing' = pago completado
-- sin pedido creado (reembolso manual). El cobro llega a la billetera de la
-- app: el reparto a comercio y rider sigue siendo informativo (no es
-- liquidación ni escrow). Solo el servidor accede (RLS sin políticas).
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_payments (
  payment_id    text primary key,
  customer_uid  text not null,
  quote_id      text not null,
  amount_pi     numeric not null check (amount_pi >= 0),
  order_ids     text[] not null default '{}',
  drafts        jsonb,
  status        text not null default 'approved' check (status in ('approved', 'completed', 'cancelled')),
  order_status  text not null default 'pending' check (order_status in ('pending', 'created', 'missing')),
  txid          text,
  network       text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  completed_at  timestamptz,
  updated_by    text
);

create index if not exists omnidrop_payments_customer_idx on public.omnidrop_payments (customer_uid, created_at desc);
create index if not exists omnidrop_payments_quote_idx    on public.omnidrop_payments (quote_id);
create index if not exists omnidrop_payments_orders_idx   on public.omnidrop_payments using gin (order_ids);

-- R3 (03/12/2026): una cotización solo puede tener un pago activo (aprobado o
-- completado). Si esta línea falla, hay pagos duplicados viejos: revisarlos con
--   select quote_id, count(*) from public.omnidrop_payments
--   where status in ('approved','completed') group by quote_id having count(*) > 1;
create unique index if not exists omnidrop_payments_live_quote_idx
  on public.omnidrop_payments (quote_id) where status in ('approved', 'completed');

-- R3: reservar de forma atómica el uso de una cotización para un local (un
-- pedido por local y cotización). true = reservado para este pedido (o ya lo
-- estaba); false = otro pedido ya tiene ese local. Solo el servidor la usa.
create or replace function public.omnidrop_quote_use(p_quote_id text, p_order_id text, p_store_id text)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.omnidrop_quotes
     set used_order_ids = coalesce(used_order_ids, '[]'::jsonb)
                          || jsonb_build_array(jsonb_build_object('orderId', p_order_id, 'storeId', p_store_id))
   where id = p_quote_id
     and not exists (
       select 1 from jsonb_array_elements(coalesce(used_order_ids, '[]'::jsonb)) as u
        where u ->> 'storeId' = p_store_id or u ->> 'orderId' = p_order_id
     );
  if found then
    return true;
  end if;
  return exists (
    select 1
      from public.omnidrop_quotes as q, jsonb_array_elements(q.used_order_ids) as u
     where q.id = p_quote_id and u ->> 'orderId' = p_order_id and u ->> 'storeId' = p_store_id
  );
end;
$$;

revoke all on function public.omnidrop_quote_use(text, text, text) from public, anon, authenticated;
grant execute on function public.omnidrop_quote_use(text, text, text) to service_role;

-- ---------------------------------------------------------------------
-- Triggers de updated_at
-- ---------------------------------------------------------------------
drop trigger if exists omnidrop_orders_updated_at on public.omnidrop_orders;
create trigger omnidrop_orders_updated_at
  before update on public.omnidrop_orders
  for each row execute function public.omnidrop_set_updated_at();

drop trigger if exists omnidrop_order_secrets_updated_at on public.omnidrop_order_secrets;
create trigger omnidrop_order_secrets_updated_at
  before update on public.omnidrop_order_secrets
  for each row execute function public.omnidrop_set_updated_at();

drop trigger if exists omnidrop_users_updated_at on public.omnidrop_users;
create trigger omnidrop_users_updated_at
  before update on public.omnidrop_users
  for each row execute function public.omnidrop_set_updated_at();

drop trigger if exists omnidrop_rider_locations_updated_at on public.omnidrop_rider_locations;
create trigger omnidrop_rider_locations_updated_at
  before update on public.omnidrop_rider_locations
  for each row execute function public.omnidrop_set_updated_at();

drop trigger if exists omnidrop_support_tickets_updated_at on public.omnidrop_support_tickets;
create trigger omnidrop_support_tickets_updated_at
  before update on public.omnidrop_support_tickets
  for each row execute function public.omnidrop_set_updated_at();

drop trigger if exists omnidrop_merchant_applications_updated_at on public.omnidrop_merchant_applications;
create trigger omnidrop_merchant_applications_updated_at
  before update on public.omnidrop_merchant_applications
  for each row execute function public.omnidrop_set_updated_at();

drop trigger if exists omnidrop_rider_registrations_updated_at on public.omnidrop_rider_registrations;
create trigger omnidrop_rider_registrations_updated_at
  before update on public.omnidrop_rider_registrations
  for each row execute function public.omnidrop_set_updated_at();

drop trigger if exists omnidrop_payments_updated_at on public.omnidrop_payments;
create trigger omnidrop_payments_updated_at
  before update on public.omnidrop_payments
  for each row execute function public.omnidrop_set_updated_at();

-- ---------------------------------------------------------------------
-- RLS limpio: activar en todas las tablas y borrar cualquier política
-- previa sobre ellas (punto de partida "denegar todo" para la clave
-- pública). El servidor usa la service role key, que salta RLS.
-- ---------------------------------------------------------------------
alter table public.omnidrop_orders                enable row level security;
alter table public.omnidrop_order_secrets         enable row level security;
alter table public.omnidrop_users                 enable row level security;
alter table public.omnidrop_shared_state          enable row level security;
alter table public.omnidrop_quotes                enable row level security;
alter table public.omnidrop_ledger                enable row level security;
alter table public.omnidrop_rider_locations       enable row level security;
alter table public.omnidrop_support_tickets       enable row level security;
alter table public.omnidrop_merchant_applications enable row level security;
alter table public.omnidrop_rider_registrations   enable row level security;
alter table public.omnidrop_payments              enable row level security;

do $$
declare
  existing record;
begin
  for existing in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'omnidrop_orders',
        'omnidrop_order_secrets',
        'omnidrop_users',
        'omnidrop_shared_state',
        'omnidrop_quotes',
        'omnidrop_ledger',
        'omnidrop_rider_locations',
        'omnidrop_support_tickets',
        'omnidrop_merchant_applications',
        'omnidrop_rider_registrations',
        'omnidrop_payments'
      )
  loop
    execute format('drop policy if exists %I on %I.%I',
                   existing.policyname, existing.schemaname, existing.tablename);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- Realtime para pedidos y ubicaciones de riders
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'omnidrop_orders'
  ) then
    alter publication supabase_realtime add table public.omnidrop_orders;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'omnidrop_rider_locations'
  ) then
    alter publication supabase_realtime add table public.omnidrop_rider_locations;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Permisos del servidor (service_role)
-- En proyectos nuevos de Supabase las tablas creadas por SQL pueden no
-- quedar habilitadas para los roles de la API (error 42501 "permission
-- denied"). Solo se habilita al servidor: anon y authenticated siguen
-- sin permisos, en línea con RLS "denegar todo". GRANT es idempotente.
-- ---------------------------------------------------------------------
grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.omnidrop_orders,
  public.omnidrop_order_secrets,
  public.omnidrop_users,
  public.omnidrop_shared_state,
  public.omnidrop_quotes,
  public.omnidrop_ledger,
  public.omnidrop_rider_locations,
  public.omnidrop_support_tickets,
  public.omnidrop_merchant_applications,
  public.omnidrop_rider_registrations,
  public.omnidrop_payments
to service_role;

-- ---------------------------------------------------------------------
-- Etapa 2B: compra armada en la app Android que se paga en Pi Browser
-- (/api/checkout-intents, solo Testnet). No guarda precios ni pagos.
-- Aplicado en Supabase el 25/12/2026.
-- ---------------------------------------------------------------------
create table if not exists public.omnidrop_checkout_intents (
  id                 uuid primary key default gen_random_uuid(),
  customer_uid       text not null,
  status             text not null default 'open'
                     check (status in ('open', 'claimed', 'done', 'cancelled', 'expired')),
  payload            jsonb,
  quote_id           text,
  quote_expires_at   timestamptz,
  previous_quote_ids text[] not null default '{}',
  app_version        text,
  expires_at         timestamptz not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- Los datos personales existen solo mientras la compra está viva.
  constraint omnidrop_checkout_intents_payload_check
    check ((status in ('open', 'claimed')) = (payload is not null)),
  constraint omnidrop_checkout_intents_size_check
    check (payload is null or (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 16384)),
  -- Una compra terminada siempre dice con qué cotización se pagó.
  constraint omnidrop_checkout_intents_done_check
    check (status <> 'done' or quote_id is not null)
);

-- Una sola compra viva por cliente.
create unique index if not exists omnidrop_checkout_intents_live_idx
  on public.omnidrop_checkout_intents (customer_uid)
  where status in ('open', 'claimed');

-- Una cotización pertenece a una sola compra.
create unique index if not exists omnidrop_checkout_intents_quote_idx
  on public.omnidrop_checkout_intents (quote_id)
  where quote_id is not null;

create index if not exists omnidrop_checkout_intents_customer_idx
  on public.omnidrop_checkout_intents (customer_uid, created_at desc);

create or replace trigger omnidrop_checkout_intents_updated_at
  before update on public.omnidrop_checkout_intents
  for each row execute function public.omnidrop_set_updated_at();

-- Solo el servidor puede leerla o escribirla.
alter table public.omnidrop_checkout_intents enable row level security;
revoke all on table public.omnidrop_checkout_intents from public, anon, authenticated;
grant select, insert, update, delete on table public.omnidrop_checkout_intents to service_role;

notify pgrst, 'reload schema';

-- Fin del esquema. Verificar desde la app: GET /api/health/supabase
