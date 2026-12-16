-- La Escapada Local · esquema de la base de datos (Supabase, proyecto «la-escapada»)
-- YA ESTÁ APLICADO en tu proyecto. Este archivo es solo para tenerlo guardado:
-- no hace falta ejecutarlo de nuevo.

create extension if not exists pgcrypto;

-- Quién puede editar (correo del usuario de Supabase Auth)
create table public.admins (email text primary key);

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- Lugares: país > región > provincia > comarca > municipio > barrio / paraje
create table public.lugares (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  nivel text not null check (nivel in ('pais','region','provincia','comarca','municipio','barrio','paraje')),
  padre_id uuid references public.lugares(id) on delete restrict,
  lat double precision,
  lng double precision,
  creado_en timestamptz not null default now()
);
create unique index lugares_unico on public.lugares (coalesce(padre_id, '00000000-0000-0000-0000-000000000000'::uuid), nivel, lower(nombre));
create index lugares_padre on public.lugares (padre_id);

-- Sellos oficiales (insignias y filtro)
create table public.sellos (
  codigo text primary key,
  nombre text not null,
  corto text not null,
  ambito text not null check (ambito in ('fiesta','lugar','ambos')),
  orden int not null default 100
);

-- Fichas: lo que sucede (con fecha), lo de temporada y lo que siempre está
create table public.fichas (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('sucede','temporada','siempre')),
  nombre text not null,
  resumen text,
  descripcion text,
  lugar_id uuid not null references public.lugares(id) on delete restrict,
  donde text,
  temas text[] not null default '{}',
  sellos text[] not null default '{}',
  regla jsonb,            -- cómo se calcula la fecha cada año (ver abajo)
  cuando_texto text,      -- la regla en palabras, tal como se muestra
  practico jsonb not null default '{}'::jsonb,  -- inscripcion, cortes, alojamiento, consejo
  enlace text,
  instagram text,
  fuente text,
  estado text not null default 'publicada' check (estado in ('borrador','publicada')),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index fichas_lugar on public.fichas (lugar_id);

-- Formatos de «regla»:
--   {"t":"fija","m":3,"d":15,"dur":5}             del 15 al 19 de marzo
--   {"t":"nth","m":8,"dow":3,"n":-1}               último miércoles de agosto (dow: 0 domingo … 6 sábado)
--   {"t":"tras","m":8,"d":2,"dow":6}               primer sábado después del 2 de agosto
--   {"t":"pascua","off":-7,"dur":8}                Semana Santa (días desde el Domingo de Pascua)
--   {"t":"mes","m":8,"parte":"mediados"}           más o menos (principios / mediados / finales / "")
--   {"t":"periodo","m1":3,"m2":4}                  de marzo a abril
--   "aprox": true en cualquiera → sale en «Puede coincidir»

-- Ediciones: fechas concretas de un año (confirmadas o corregidas a mano)
create table public.ediciones (
  id uuid primary key default gen_random_uuid(),
  ficha_id uuid not null references public.fichas(id) on delete cascade,
  anio int not null,
  inicio date not null,
  fin date not null,
  estado text not null default 'confirmada' check (estado in ('provisional','confirmada','cancelada')),
  nota text,
  unique (ficha_id, anio),
  check (fin >= inicio)
);

-- Candidatos: lo que trae cada barrido, pendiente de revisión
create table public.candidatos (
  id uuid primary key default gen_random_uuid(),
  lote text not null,
  tipo text not null default 'sucede' check (tipo in ('sucede','temporada','siempre')),
  nombre text not null,
  resumen text,
  pais text not null default 'España',
  region text,
  provincia text,
  municipio text,
  temas text[] not null default '{}',
  sellos text[] not null default '{}',
  regla jsonb,
  regla_texto text,
  enlace text,
  fuente text,
  confianza int not null default 2 check (confianza between 1 and 3),
  nota text,
  estado text not null default 'pendiente' check (estado in ('pendiente','aprobado','descartado')),
  ficha_id uuid references public.fichas(id) on delete set null,
  creado_en timestamptz not null default now()
);

create or replace function public.tocar_actualizado() returns trigger language plpgsql set search_path = public as $$
begin new.actualizado_en := now(); return new; end; $$;
create trigger fichas_actualizado before update on public.fichas for each row execute function public.tocar_actualizado();

-- Busca o crea la cadena de lugares y devuelve el más concreto
create or replace function public.asegurar_lugar(p_pais text, p_region text, p_provincia text, p_municipio text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_padre uuid := null;
  v_id uuid;
  v_niveles text[] := array['pais','region','provincia','municipio'];
  v_nombres text[] := array[nullif(trim(p_pais),''), nullif(trim(p_region),''), nullif(trim(p_provincia),''), nullif(trim(p_municipio),'')];
  i int;
begin
  if not public.es_admin() and current_user not in ('postgres','supabase_admin') then
    raise exception 'Solo para administración';
  end if;
  if v_nombres[1] is null then v_nombres[1] := 'España'; end if;
  for i in 1..4 loop
    continue when v_nombres[i] is null;
    select id into v_id from public.lugares
      where nivel = v_niveles[i]
        and lower(nombre) = lower(v_nombres[i])
        and coalesce(padre_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(v_padre, '00000000-0000-0000-0000-000000000000'::uuid);
    if v_id is null then
      insert into public.lugares (nombre, nivel, padre_id) values (v_nombres[i], v_niveles[i], v_padre) returning id into v_id;
    end if;
    v_padre := v_id;
    v_id := null;
  end loop;
  return v_padre;
end; $$;

-- Aprueba un candidato: crea la ficha (publicada) y lo marca como aprobado
create or replace function public.aprobar_candidato(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.candidatos%rowtype;
  v_lugar uuid;
  v_ficha uuid;
begin
  if not public.es_admin() then raise exception 'Solo para administración'; end if;
  select * into c from public.candidatos where id = p_id for update;
  if not found then raise exception 'Candidato no encontrado'; end if;
  if c.estado = 'aprobado' and c.ficha_id is not null then return c.ficha_id; end if;
  v_lugar := public.asegurar_lugar(c.pais, c.region, c.provincia, c.municipio);
  insert into public.fichas (tipo, nombre, resumen, lugar_id, temas, sellos, regla, cuando_texto, enlace, fuente, estado)
    values (c.tipo, c.nombre, c.resumen, v_lugar, c.temas, c.sellos, c.regla, c.regla_texto, c.enlace, c.fuente, 'publicada')
    returning id into v_ficha;
  update public.candidatos set estado = 'aprobado', ficha_id = v_ficha where id = p_id;
  return v_ficha;
end; $$;

-- Seguridad: todo el mundo lee lo publicado; solo los admins escriben y ven candidatos
alter table public.admins enable row level security;
alter table public.lugares enable row level security;
alter table public.sellos enable row level security;
alter table public.fichas enable row level security;
alter table public.ediciones enable row level security;
alter table public.candidatos enable row level security;

create policy "admins: solo admin ve" on public.admins for select using (public.es_admin());
-- (ver más abajo: la lectura pública de lugares, fichas y ediciones se limita a España)
create policy "lugares: admin escribe" on public.lugares for all using (public.es_admin()) with check (public.es_admin());
create policy "sellos: lectura pública" on public.sellos for select using (true);
create policy "sellos: admin escribe" on public.sellos for all using (public.es_admin()) with check (public.es_admin());

create policy "fichas: admin escribe" on public.fichas for insert with check (public.es_admin());
create policy "fichas: admin edita" on public.fichas for update using (public.es_admin()) with check (public.es_admin());
create policy "fichas: admin borra" on public.fichas for delete using (public.es_admin());

create policy "ediciones: admin escribe" on public.ediciones for all using (public.es_admin()) with check (public.es_admin());
create policy "candidatos: solo admin" on public.candidatos for all using (public.es_admin()) with check (public.es_admin());

revoke execute on function public.asegurar_lugar(text,text,text,text) from public, anon;
revoke execute on function public.aprobar_candidato(uuid) from public, anon;
grant execute on function public.asegurar_lugar(text,text,text,text) to authenticated;
grant execute on function public.aprobar_candidato(uuid) to authenticated;

insert into public.sellos (codigo, nombre, corto, ambito, orden) values
 ('fiti','Fiesta de Interés Turístico Internacional','Int. Internacional','fiesta',10),
 ('fitn','Fiesta de Interés Turístico Nacional','Int. Nacional','fiesta',20),
 ('fita','Fiesta de Interés Turístico Autonómico o regional','Int. Regional','fiesta',30),
 ('unesco_inmaterial','Patrimonio Cultural Inmaterial (UNESCO)','UNESCO Inmaterial','fiesta',40),
 ('unesco_mundial','Patrimonio Mundial (UNESCO)','Patrimonio Mundial','lugar',50),
 ('parque_nacional','Parque Nacional','Parque Nacional','lugar',60),
 ('biosfera','Reserva de la Biosfera (UNESCO)','Reserva Biosfera','lugar',70),
 ('geoparque','Geoparque Mundial (UNESCO)','Geoparque','lugar',80),
 ('parque_natural','Parque Natural','Parque Natural','lugar',90),
 ('bic','Bien de Interés Cultural','BIC','ambos',100),
 ('pueblo_bonito','Los Pueblos más Bonitos de España','Pueblo Bonito','lugar',110);

-- ===== Solo España en la web pública (migración «solo_espana_publico», 4 dic 2026) =====
-- Lo de otros países solo lo ve un admin (panel → Internacional, o index.html?internacional=1 con sesión).
alter table public.lugares add column if not exists en_espana boolean not null default true;
create or replace function public.lugar_en_espana() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.padre_id is null then
    new.en_espana := lower(trim(new.nombre)) in ('españa','espana');
  else
    select l.en_espana into new.en_espana from public.lugares l where l.id = new.padre_id;
    new.en_espana := coalesce(new.en_espana, false);
  end if;
  return new;
end; $$;
revoke execute on function public.lugar_en_espana() from anon, authenticated, public;
create trigger lugares_en_espana before insert or update of padre_id, nombre on public.lugares
  for each row execute function public.lugar_en_espana();
create policy "lugares: España pública" on public.lugares for select using (en_espana or public.es_admin());
create policy "fichas: públicas visibles" on public.fichas for select using (
  (estado = 'publicada' and exists (select 1 from public.lugares l where l.id = lugar_id and l.en_espana))
  or public.es_admin());
create policy "ediciones: de fichas visibles" on public.ediciones for select using (
  exists (select 1 from public.fichas f where f.id = ficha_id));

-- =====================================================================
-- Coordenadas y mapa (diciembre 2026)
-- Ya aplicado en el proyecto la-escapada; aquí queda para instalaciones nuevas.
-- =====================================================================
create extension if not exists http with schema extensions;
alter table public.lugares add column if not exists lat double precision, add column if not exists lng double precision;
alter table public.fichas add column if not exists lat double precision, add column if not exists lng double precision;
alter table public.candidatos add column if not exists lat double precision, add column if not exists lng double precision;

create table if not exists public.geocache (q text primary key, lat double precision, lng double precision, nombre text, creado timestamptz default now());
alter table public.geocache enable row level security;
drop policy if exists geocache_admin on public.geocache;
create policy geocache_admin on public.geocache for all using (public.es_admin()) with check (public.es_admin());

-- Nominatim (OpenStreetMap) con caché; un fallo suelto devuelve null y se reintenta luego
create or replace function public.geo_buscar(p_q text) returns public.geocache
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare r public.geocache; resp extensions.http_response; j jsonb;
begin
  select * into r from public.geocache where q = p_q; if found then return r; end if;
  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '12000');
    select * into resp from extensions.http(('GET',
      'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=es&accept-language=es&q=' || extensions.urlencode(p_q),
      array[extensions.http_header('User-Agent', 'LaEscapadaLocal/1.0 (directorio de fiestas; geocodificacion puntual)')], null, null)::extensions.http_request);
  exception when others then return null; end;
  if resp.status = 200 then
    j := resp.content::jsonb;
    if jsonb_array_length(j) > 0 then
      insert into public.geocache (q, lat, lng, nombre) values (p_q, (j->0->>'lat')::float8, (j->0->>'lon')::float8, j->0->>'display_name') on conflict (q) do nothing returning * into r; return r;
    end if;
    insert into public.geocache (q) values (p_q) on conflict (q) do nothing returning * into r; return r;
  end if;
  return null;
end; $$;
revoke all on function public.geo_buscar(text) from public, anon, authenticated;

create or replace function public.geo_q_lugar(p_id uuid) returns text language sql stable set search_path to 'public' as $$
  select case l.nivel when 'region' then l.nombre || ', España' when 'provincia' then 'provincia de ' || l.nombre || ', España'
    when 'municipio' then concat_ws(', ', l.nombre, p.nombre, 'España') when 'barrio' then concat_ws(', ', l.nombre, p.nombre, pp.nombre, 'España') end
  from public.lugares l left join public.lugares p on p.id = l.padre_id left join public.lugares pp on pp.id = p.padre_id where l.id = p_id;
$$;

create or replace function public.geo_pendientes() returns setof text language sql stable set search_path to 'public' as $$
  select distinct q from (
    select public.geo_q_lugar(id) q from public.lugares where en_espana and nivel <> 'pais' and lat is null
    union select concat_ws(', ', municipio, provincia, 'España') from public.candidatos where estado = 'pendiente' and municipio is not null and coalesce(pais,'España') = 'España'
    union select concat_ws(', ', c.nombre, c.municipio, c.provincia, 'España') from public.candidatos c left join public.fichas f on f.id = c.ficha_id
      where c.lote = 'pueblos-bonitos' and c.nombre <> c.municipio and c.lat is null and (f.id is null or f.lat is null)
  ) x where q is not null and not exists (select 1 from public.geocache g where g.q = x.q);
$$;

create or replace function public.geo_repartir() returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update public.lugares l set lat = g.lat, lng = g.lng from public.geocache g where l.lat is null and l.en_espana and g.lat is not null and g.q = public.geo_q_lugar(l.id);
  update public.candidatos c set lat = g.lat, lng = g.lng from public.geocache g where c.lat is null and c.estado = 'pendiente' and g.lat is not null
    and g.q = case when c.lote = 'pueblos-bonitos' and c.nombre <> c.municipio then concat_ws(', ', c.nombre, c.municipio, c.provincia, 'España') else concat_ws(', ', c.municipio, c.provincia, 'España') end;
  update public.fichas f set lat = g.lat, lng = g.lng from public.candidatos c, public.geocache g
    where c.ficha_id = f.id and f.lat is null and c.lote = 'pueblos-bonitos' and c.nombre <> c.municipio and g.lat is not null and g.q = concat_ws(', ', c.nombre, c.municipio, c.provincia, 'España');
end; $$;

create or replace function public.geo_lote(n int default 25) returns int language plpgsql security definer set search_path to 'public' as $$
declare q text; k int := 0;
begin
  if not (public.es_admin() or current_user in ('postgres', 'supabase_admin')) then raise exception 'Solo para administración'; end if;
  n := least(greatest(n, 1), 25);
  for q in select * from public.geo_pendientes() limit n loop perform public.geo_buscar(q); k := k + 1; perform pg_sleep(1.05); end loop;
  perform public.geo_repartir(); return k;
end; $$;
create or replace function public.geo_quedan() returns int language sql stable security definer set search_path to 'public' as $$
  select case when public.es_admin() or current_user in ('postgres','supabase_admin') then (select count(*)::int from public.geo_pendientes()) else 0 end;
$$;
revoke all on function public.geo_repartir() from public, anon, authenticated;
grant execute on function public.geo_lote(int), public.geo_quedan() to authenticated;
revoke execute on function public.geo_lote(int), public.geo_quedan() from anon;

-- Al aprobar, las coordenadas del candidato pasan a la ficha (y al lugar, si no las tenía)
create or replace function public.aprobar_candidato(p_id uuid) returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare c public.candidatos%rowtype; v_lugar uuid; v_ficha uuid;
begin
  if not public.es_admin() then raise exception 'Solo para administración'; end if;
  select * into c from public.candidatos where id = p_id for update;
  if not found then raise exception 'Candidato no encontrado'; end if;
  if c.estado = 'aprobado' and c.ficha_id is not null then return c.ficha_id; end if;
  v_lugar := public.asegurar_lugar(c.pais, c.region, c.provincia, c.municipio);
  insert into public.fichas (tipo, nombre, resumen, lugar_id, temas, sellos, regla, cuando_texto, enlace, fuente, estado, lat, lng)
    values (c.tipo, c.nombre, c.resumen, v_lugar, c.temas, c.sellos, c.regla, c.regla_texto, c.enlace, c.fuente, 'publicada', c.lat, c.lng) returning id into v_ficha;
  update public.lugares l set lat = gc.lat, lng = gc.lng from public.geocache gc
    where l.id = v_lugar and l.lat is null and gc.lat is not null and gc.q = concat_ws(', ', c.municipio, c.provincia, 'España');
  update public.candidatos set estado = 'aprobado', ficha_id = v_ficha where id = p_id;
  return v_ficha;
end; $function$;
