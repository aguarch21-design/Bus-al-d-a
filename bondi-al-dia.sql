-- ============================================================
-- BONDI AL DÍA: avisos de la gente
-- Va en el proyecto Supabase "desvíos". Solo AGREGA tablas pub_*;
-- no toca desvios, registro_desvios ni editores (usa es_editor()).
-- Se puede correr más de una vez.
-- ============================================================

create table if not exists public.pub_avisos_calle (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('corte','desvio','siniestro','obra','evento','agua')),
  lat double precision not null check (lat between -35.1 and -34.4),
  lng double precision not null check (lng between -56.6 and -55.6),
  lugar text check (char_length(lugar) <= 120),
  lineas text[] not null default '{}',
  detalle text check (char_length(detalle) <= 280),   -- solo lo ve el panel
  confirma int not null default 0,
  niega int not null default 0,
  oculto boolean not null default false,
  foto text,
  creado timestamptz not null default now(),
  vence timestamptz not null
);
create index if not exists pub_avisos_vence_idx on public.pub_avisos_calle (vence);

create table if not exists public.pub_votos (
  aviso_id uuid not null references public.pub_avisos_calle(id) on delete cascade,
  quien text not null,
  sigue boolean not null,
  primary key (aviso_id, quien)
);

create table if not exists public.pub_reportes_bus (
  id uuid primary key default gen_random_uuid(),
  coche int not null check (coche between 1 and 99999),
  linea text check (char_length(linea) <= 10),
  empresa int,
  problemas text[] not null check (cardinality(problemas) between 1 and 9),
  detalle text check (char_length(detalle) <= 280),
  lat double precision, lng double precision,
  estado text not null default 'nuevo' check (estado in ('nuevo','en_curso','resuelto','descartado')),
  atendido_por text,
  foto text,
  creado timestamptz not null default now()
);
create index if not exists pub_bus_creado_idx on public.pub_reportes_bus (creado desc);
create index if not exists pub_bus_coche_idx on public.pub_reportes_bus (coche);

-- Freno a los abusos. No se guarda la IP: solo una huella irreversible que cambia cada día.
create table if not exists public.pub_limites (
  clave text not null, hora timestamptz not null, n int not null default 0,
  primary key (clave, hora)
);
create table if not exists public.pub_sal (uno boolean primary key default true check (uno), sal text not null);
insert into public.pub_sal (sal) values (gen_random_uuid()::text || gen_random_uuid()::text) on conflict do nothing;

create or replace function public.pub_huella(p text) returns text
language sql stable security definer set search_path = public as $$
  select md5(coalesce(p,'') || current_date::text || (select sal from pub_sal));
$$;

create or replace function public.pub_frenar(p_disp text) returns void
language plpgsql security definer set search_path = public as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  ip text := coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), 'sin-ip');
  t timestamptz := date_trunc('hour', now());
  c int;
begin
  if p_disp is null or char_length(p_disp) not between 16 and 64 then
    raise exception 'No pudimos identificar el dispositivo. Recargá la página.' using errcode = 'P0001';
  end if;
  delete from pub_limites where hora < now() - interval '1 day';
  insert into pub_limites values (pub_huella('d'||p_disp), t, 1)
    on conflict (clave, hora) do update set n = pub_limites.n + 1 returning n into c;
  if c > 8 then raise exception 'Mandaste muchos avisos seguidos. Probá de nuevo en un rato.' using errcode = 'P0001'; end if;
  -- el tope por IP es alto porque en datos móviles muchas personas comparten la misma
  insert into pub_limites values (pub_huella('i'||ip), t, 1)
    on conflict (clave, hora) do update set n = pub_limites.n + 1 returning n into c;
  if c > 80 then raise exception 'Hay demasiados avisos desde esta red. Probá más tarde.' using errcode = 'P0001'; end if;
end $$;

-- ---------- Lo único que puede hacer el público ----------
create or replace function public.pub_avisar_calle(p_disp text, p_tipo text, p_lat float8, p_lng float8,
  p_lugar text, p_lineas text[], p_detalle text, p_foto boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare nuevo uuid := gen_random_uuid();
begin
  perform pub_frenar(p_disp);
  if cardinality(coalesce(p_lineas,'{}')) > 80
     or exists (select 1 from unnest(p_lineas) l where l is null or l !~ '^[A-Z0-9 -]{1,9}$') then
    raise exception 'Hay una línea que no es válida.' using errcode = 'P0001';
  end if;
  insert into pub_avisos_calle (id, foto, tipo, lat, lng, lugar, lineas, detalle, vence)
  values (nuevo, case when p_foto then nuevo || '.jpg' end, p_tipo, p_lat, p_lng, left(p_lugar,120), coalesce(p_lineas,'{}'), nullif(left(trim(p_detalle),280),''),
    now() + case when p_tipo in ('corte','obra') then interval '6 hours' else interval '3 hours' end);
  return nuevo;
end $$;

create or replace function public.pub_votar(p_disp text, p_aviso uuid, p_sigue boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_disp is null or char_length(p_disp) not between 16 and 64 then
    raise exception 'No pudimos identificar el dispositivo. Recargá la página.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from pub_avisos_calle where id = p_aviso and vence > now() and not oculto) then
    raise exception 'Ese aviso ya no está vigente.' using errcode = 'P0001';
  end if;
  insert into pub_votos values (p_aviso, md5(p_disp || p_aviso::text), p_sigue)
    on conflict (aviso_id, quien) do nothing;
  if not found then raise exception 'Ya habías opinado sobre este aviso.' using errcode = 'P0001'; end if;
  perform pub_frenar(p_disp);
  update pub_avisos_calle set
    confirma = confirma + p_sigue::int,
    niega = niega + (not p_sigue)::int,
    vence = case when p_sigue then least(greatest(vence, now() + interval '2 hours'), creado + interval '24 hours') else vence end
  where id = p_aviso;
end $$;

create or replace function public.pub_reportar_bus(p_disp text, p_coche int, p_linea text, p_empresa int,
  p_problemas text[], p_detalle text, p_lat float8, p_lng float8, p_foto boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare nuevo uuid := gen_random_uuid();
begin
  perform pub_frenar(p_disp);
  if not (p_problemas <@ array['suciedad','asientos','vidrios','puertas','rampa','aire','luces','maquina','otro']) then
    raise exception 'Hay un problema que no es válido.' using errcode = 'P0001';
  end if;
  insert into pub_reportes_bus (id, foto, coche, linea, empresa, problemas, detalle, lat, lng)
  values (nuevo, case when p_foto then nuevo || '.jpg' end, p_coche, left(p_linea,10), p_empresa, p_problemas, nullif(left(trim(p_detalle),280),''), p_lat, p_lng);
  return nuevo;
end $$;

-- El detalle escrito NO se devuelve: es texto libre y sin moderar.
create or replace function public.pub_avisos_vigentes()
returns table (id uuid, tipo text, lat float8, lng float8, lugar text, lineas text[], confirma int, niega int, creado timestamptz)
language sql stable security definer set search_path = public as $$
  select id, tipo, lat, lng, null::text, lineas, confirma, niega, creado from pub_avisos_calle
  where not oculto and vence > now() and niega < confirma + 2
  order by creado desc limit 200;
$$;

-- ---------- Fotos: carpeta privada, solo JPG de hasta 1 MB ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pub-fotos', 'pub-fotos', false, 1048576, array['image/jpeg']) on conflict (id) do nothing;

-- Solo se acepta la foto de un aviso recién enviado que dijo traer una.
create or replace function public.pub_foto_esperada(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from pub_reportes_bus where foto = p and creado > now() - interval '15 minutes')
      or exists (select 1 from pub_avisos_calle where foto = p and creado > now() - interval '15 minutes');
$$;
drop policy if exists "pub fotos subir" on storage.objects;
create policy "pub fotos subir" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'pub-fotos' and public.pub_foto_esperada(name));
drop policy if exists "pub fotos ver" on storage.objects;
create policy "pub fotos ver" on storage.objects for select to authenticated using (bucket_id = 'pub-fotos' and public.es_editor());
drop policy if exists "pub fotos borrar" on storage.objects;
create policy "pub fotos borrar" on storage.objects for delete to authenticated using (bucket_id = 'pub-fotos' and public.es_editor());

-- ---------- Permisos ----------
alter table public.pub_avisos_calle enable row level security;
alter table public.pub_votos        enable row level security;
alter table public.pub_reportes_bus enable row level security;
alter table public.pub_limites      enable row level security;
alter table public.pub_sal          enable row level security;
revoke all on public.pub_avisos_calle, public.pub_votos, public.pub_reportes_bus, public.pub_limites, public.pub_sal from anon, authenticated;
grant select, update on public.pub_avisos_calle, public.pub_reportes_bus to authenticated;

drop policy if exists "panel lee calle" on public.pub_avisos_calle;
create policy "panel lee calle" on public.pub_avisos_calle for select to authenticated using (public.es_editor());
drop policy if exists "panel modera calle" on public.pub_avisos_calle;
create policy "panel modera calle" on public.pub_avisos_calle for update to authenticated using (public.es_editor()) with check (public.es_editor());
drop policy if exists "panel lee bus" on public.pub_reportes_bus;
create policy "panel lee bus" on public.pub_reportes_bus for select to authenticated using (public.es_editor());
drop policy if exists "panel atiende bus" on public.pub_reportes_bus;
create policy "panel atiende bus" on public.pub_reportes_bus for update to authenticated using (public.es_editor()) with check (public.es_editor());

revoke execute on function public.pub_huella(text), public.pub_frenar(text) from public, anon, authenticated;
revoke execute on function public.pub_avisar_calle(text,text,float8,float8,text,text[],text,boolean),
  public.pub_votar(text,uuid,boolean), public.pub_reportar_bus(text,int,text,int,text[],text,float8,float8,boolean),
  public.pub_avisos_vigentes() from public;
grant execute on function public.pub_avisar_calle(text,text,float8,float8,text,text[],text,boolean),
  public.pub_votar(text,uuid,boolean), public.pub_reportar_bus(text,int,text,int,text[],text,float8,float8,boolean),
  public.pub_avisos_vigentes() to anon, authenticated;
notify pgrst, 'reload schema';
