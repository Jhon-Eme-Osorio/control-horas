-- ============================================================
-- CONTROL DE HORAS E INGRESOS — Esquema completo para Supabase
-- Ejecutar TODO el bloque en: Dashboard → SQL Editor → New query
-- (en orden; cada sección es independiente pero sucesiva)
--
-- NOTAS de adaptación respecto a la especificación original:
--   • start/end  → start_time/end_time  (nombres que usa app.js)
--   • Se añaden user_id (dueño del registro) y date (YYYY-MM-DD,
--     usado por el filtro de mes y el orden del historial) porque
--     app.js los inserta/ordena; sin ellos la app falla.
--   • Se incluye la tabla clients (app.js la usa para los selects).
-- ============================================================

-- ------------------------------------------------------------
-- 1) TABLA records — fichajes / registros de horas
-- ------------------------------------------------------------
create table if not exists public.records (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client      text not null,                        -- nombre del cliente
  mode        text not null check (mode in ('empresa', 'cuenta')),
  date        text not null,                        -- 'YYYY-MM-DD' (filtro de mes)
  start_time  timestamptz,                          -- fichaje de entrada (null si solo fin)
  end_time    timestamptz,                          -- fichaje de salida
  hours       numeric not null default 0,           -- horas calculadas
  earnings    numeric not null default 0,           -- importe generado
  paid        boolean not null default false,       -- pendiente de cobro
  locked      boolean not null default false,       -- bloqueado al marcar pagado
  created_at  timestamptz not null default now()
);

create index if not exists records_user_id_idx  on public.records (user_id);
create index if not exists records_date_idx     on public.records (date);

-- ------------------------------------------------------------
-- 2) TABLA profiles — roles de usuario (admin | viewer)
--    Nota: la clave se llama user_id (PK) según tu especificación.
-- ------------------------------------------------------------
create table if not exists public.profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'viewer' check (role in ('admin', 'viewer')),
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 3) TABLA clients — clientes del usuario
-- ------------------------------------------------------------
create table if not exists public.clients (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  created_at timestamptz not null default now(),
  unique (user_id, name)   -- evita clientes duplicados por usuario
);

-- ------------------------------------------------------------
-- 3.b) PERMISOS para los roles de la API
--    (necesario si "Grant API access to new tables" está
--     desactivado; PostgREST exige GRANT en tablas y funciones)
-- ------------------------------------------------------------
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on public.records  to authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.clients  to authenticated;

-- service_role (solo backend; nunca se usa en el frontend)
grant all on public.records, public.profiles, public.clients to service_role;

-- ------------------------------------------------------------
-- 4) FUNCIÓN auxiliar: ¿el usuario actual es admin?
--    (security definer para evitar recursión de RLS en profiles)
-- ------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where user_id = auth.uid() and role = 'admin'
  );
$$;

-- La función se evalúa dentro de las políticas RLS (como el usuario
-- que consulta), así que necesita permiso de ejecución:
grant execute on function public.is_admin() to authenticated, anon, service_role;

-- ------------------------------------------------------------
-- 5) TRIGGER — crear profile automáticamente al registrarse
--    Rol por defecto: 'viewer' (el DEFAULT de la tabla ya lo pone;
--    el trigger es a modo de garantía).
-- ------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, role)
  values (new.id, 'viewer')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------
-- 6) RLS en records
--    • SELECT: cualquier usuario autenticado
--    • INSERT/UPDATE/DELETE: SOLO admin (según profiles)
--    (viewer = solo lectura; la app ya refuerza esto en el cliente)
-- ------------------------------------------------------------
alter table public.records enable row level security;

create policy "records_select_authenticated"
  on public.records for select
  to authenticated
  using (true);

create policy "records_insert_admin"
  on public.records for insert
  to authenticated
  with check (public.is_admin());

create policy "records_update_admin"
  on public.records for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "records_delete_admin"
  on public.records for delete
  to authenticated
  using (public.is_admin());

-- ------------------------------------------------------------
-- 7) RLS en profiles — cada usuario ve su propio perfil
--    (loadUserRole en app.js lee el perfil propio para el rol)
-- ------------------------------------------------------------
alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (user_id = auth.uid());

-- Nadie edita su propio rol desde la app (solo el dueño del proyecto
-- vía SQL Editor / service role): sin policies de escritura.

-- ------------------------------------------------------------
-- 8) RLS en clients — cada usuario gestiona los suyos
--    (los inserts de app.js envían user_id; admin-only no aplica aquí
--    porque crear clientes es lectura/escritura normal del día a día)
-- ------------------------------------------------------------
alter table public.clients enable row level security;

create policy "clients_select_own"
  on public.clients for select
  to authenticated
  using (user_id = auth.uid());

create policy "clients_insert_own"
  on public.clients for insert
  to authenticated
  with check (user_id = auth.uid());

create policy "clients_delete_own"
  on public.clients for delete
  to authenticated
  using (user_id = auth.uid());

-- ------------------------------------------------------------
-- 9) REALTIME para records
--    • Replica identity full → los eventos llevan los valores old/new
--    • Añadir la tabla a la publicación de realtime
--    (En Supabase gestionado también puedes activarlo en:
--     Database → Replication → supabase_realtime → toggle records)
-- ------------------------------------------------------------
alter table public.records replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and tablename = 'records'
  ) then
    alter publication supabase_realtime add table public.records;
  end if;
end $$;

-- ============================================================
-- LISTO. A continuación, PASOS MANUALES en el Dashboard
-- (ver también el resumen en el chat):
--   a) Desactivar signups abiertos.
--   b) Crear los 2 usuarios a mano.
--   c) Asignar rol admin a uno de ellos.
-- ============================================================
