-- BuildStory: databaseschema voor Supabase.
-- Uitvoeren in Supabase: SQL Editor -> New query -> plak dit bestand -> Run.
-- Het script kan opnieuw worden uitgevoerd; bestaande tabellen en gegevens blijven staan.

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------

create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(btrim(name)) > 0),
  description text not null default '',
  share_token uuid unique,
  created_at  timestamptz not null default now()
);

create table if not exists public.floors (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  name        text not null check (length(btrim(name)) > 0),
  sort_order  integer not null default 0,
  image_path  text not null,
  width       integer,
  height      integer,
  created_at  timestamptz not null default now(),
  unique (id, project_id)
);

create table if not exists public.details (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  number      integer not null check (number > 0),
  title       text not null check (length(btrim(title)) > 0),
  description text not null default '',
  image_path  text,
  pdf_path    text,
  created_at  timestamptz not null default now(),
  unique (id, project_id)
);

-- Plek van een detail op een plattegrond. Eén detail kan op meerdere plattegronden staan.
create table if not exists public.detail_markers (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  detail_id   uuid not null,
  floor_id    uuid not null,
  x           real not null check (x between 0 and 100),
  y           real not null check (y between 0 and 100),
  unique (detail_id, floor_id),
  foreign key (detail_id, project_id) references public.details (id, project_id) on delete cascade,
  foreign key (floor_id, project_id) references public.floors (id, project_id) on delete cascade
);

create table if not exists public.photos (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  image_path  text not null,
  thumb_path  text,
  caption     text not null default '',
  phase       text not null default 'algemeen'
              check (phase in ('algemeen', 'sloopfase', 'ruwbouw', 'afbouw')),
  kind        text not null default 'overzicht'
              check (kind in ('detail', 'overzicht', 'impressie')),
  detail_id   uuid,
  floor_id    uuid,
  x           real check (x between 0 and 100),
  y           real check (y between 0 and 100),
  taken_at    date,
  created_at  timestamptz not null default now(),
  check ((x is null) = (y is null)),
  check (x is null or floor_id is not null),
  foreign key (detail_id, project_id) references public.details (id, project_id) on delete set null (detail_id),
  foreign key (floor_id, project_id) references public.floors (id, project_id) on delete set null (floor_id)
);

-- Schaal van een plattegrond: een referentielijn (2 punten, in % van breedte/hoogte) met de echte lengte in meters.
alter table public.floors add column if not exists scale_x1 real;
alter table public.floors add column if not exists scale_y1 real;
alter table public.floors add column if not exists scale_x2 real;
alter table public.floors add column if not exists scale_y2 real;
alter table public.floors add column if not exists scale_m  real;
alter table public.floors drop constraint if exists floors_scale_check;
alter table public.floors add constraint floors_scale_check check (
  (scale_m is null and scale_x1 is null and scale_y1 is null and scale_x2 is null and scale_y2 is null)
  or (scale_m is not null and scale_x1 is not null and scale_y1 is not null
      and scale_x2 is not null and scale_y2 is not null
      and scale_m > 0 and scale_m <= 10000
      and scale_x1 between 0 and 100 and scale_y1 between 0 and 100
      and scale_x2 between 0 and 100 and scale_y2 between 0 and 100));

-- Tijdlijn: een aparte deellink die alleen de gekozen foto's toont (geen plattegronden of details).
alter table public.projects add column if not exists timeline_token uuid;
do $$ begin
  alter table public.projects add constraint projects_timeline_token_key unique (timeline_token);
exception when duplicate_object or duplicate_table then null; end $$;
alter table public.photos add column if not exists on_timeline boolean not null default false;
create index if not exists photos_timeline_idx on public.photos (project_id) where on_timeline;

-- Mogen gasten met de deellink opmerkingen plaatsen?
alter table public.projects add column if not exists share_comments boolean not null default true;

-- Opmerkingen op een plattegrond, van gasten (via de deellink) of van de eigenaar.
create table if not exists public.comments (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  floor_id     uuid not null,
  x            real not null check (x between 0 and 100),
  y            real not null check (y between 0 and 100),
  body         text not null check (length(btrim(body)) between 1 and 2000),
  author_name  text not null default 'Gast' check (length(btrim(author_name)) between 1 and 80),
  is_guest     boolean not null default true,
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  foreign key (floor_id, project_id) references public.floors (id, project_id) on delete cascade
);
create index if not exists comments_project_idx on public.comments (project_id, created_at);

-- Ruimtes: een veelhoek op een plattegrond (punten in % van breedte/hoogte), bijvoorbeeld "Keuken".
create table if not exists public.rooms (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  floor_id    uuid not null,
  name        text not null check (length(btrim(name)) between 1 and 80),
  points      jsonb not null,
  created_at  timestamptz not null default now(),
  unique (id, floor_id),
  check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) between 3 and 200),
  foreign key (floor_id, project_id) references public.floors (id, project_id) on delete cascade
);
create index if not exists rooms_project_idx on public.rooms (project_id);

-- Lagen per plattegrond, bijvoorbeeld "Technische details" of "Ideeën". Bolletjes en foto's kunnen in een laag.
create table if not exists public.layers (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  floor_id    uuid not null,
  name        text not null check (length(btrim(name)) between 1 and 60),
  color       text not null default '#2f5a41' check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (id, floor_id),
  foreign key (floor_id, project_id) references public.floors (id, project_id) on delete cascade
);
create index if not exists layers_project_idx on public.layers (project_id);

-- Koppelingen aan een laag of ruimte; die moet op dezelfde plattegrond liggen.
alter table public.detail_markers add column if not exists layer_id uuid;
alter table public.photos add column if not exists layer_id uuid;
alter table public.photos add column if not exists room_id uuid;
do $$ begin
  alter table public.detail_markers add constraint detail_markers_layer_fk
    foreign key (layer_id, floor_id) references public.layers (id, floor_id) on delete set null (layer_id);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.photos add constraint photos_layer_fk
    foreign key (layer_id, floor_id) references public.layers (id, floor_id) on delete set null (layer_id);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.photos add constraint photos_room_fk
    foreign key (room_id, floor_id) references public.rooms (id, floor_id) on delete set null (room_id);
exception when duplicate_object then null; end $$;

-- Als de plattegrond van een foto wordt verwijderd, vervalt ook de positie.
create or replace function public.photos_clear_position()
returns trigger language plpgsql as $$
begin
  if new.floor_id is null then
    new.x := null;
    new.y := null;
    new.room_id := null;
    new.layer_id := null;
  elsif tg_op = 'UPDATE' and new.floor_id is distinct from old.floor_id then
    -- Naar een andere plattegrond verplaatst: ruimte en laag van de oude plattegrond vervallen.
    if new.room_id is not distinct from old.room_id then new.room_id := null; end if;
    if new.layer_id is not distinct from old.layer_id then new.layer_id := null; end if;
  end if;
  return new;
end $$;

drop trigger if exists photos_clear_position on public.photos;
create trigger photos_clear_position before insert or update on public.photos
  for each row execute function public.photos_clear_position();

create index if not exists floors_project_idx  on public.floors (project_id);
create index if not exists details_project_idx on public.details (project_id);
create index if not exists markers_project_idx on public.detail_markers (project_id);
create index if not exists photos_project_idx  on public.photos (project_id);

-- ---------------------------------------------------------------------------
-- Beveiliging (Row Level Security): alleen de eigenaar ziet en wijzigt een project.
-- Meekijken via een deellink loopt via de Edge Function "shared-project".
-- ---------------------------------------------------------------------------

create or replace function public.is_project_owner(pid uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects p
    where p.id = pid and p.owner_id = (select auth.uid())
  );
$$;

-- Eerste map in een opslagpad is het project-id: <project_id>/<soort>/<bestand>
create or replace function public.owns_storage_path(path text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  pid uuid;
begin
  pid := split_part(path, '/', 1)::uuid;
  return public.is_project_owner(pid);
exception when invalid_text_representation then
  return false;
end $$;

revoke all on function public.is_project_owner(uuid) from public, anon;
revoke all on function public.owns_storage_path(text) from public, anon;
grant execute on function public.is_project_owner(uuid) to authenticated;
grant execute on function public.owns_storage_path(text) to authenticated;

alter table public.projects       enable row level security;
alter table public.floors         enable row level security;
alter table public.details        enable row level security;
alter table public.detail_markers enable row level security;
alter table public.photos         enable row level security;
alter table public.comments       enable row level security;
alter table public.rooms          enable row level security;
alter table public.layers         enable row level security;

revoke all on public.projects, public.floors, public.details, public.detail_markers, public.photos, public.comments, public.rooms, public.layers from anon;
grant select, insert, update, delete
  on public.projects, public.floors, public.details, public.detail_markers, public.photos, public.comments, public.rooms, public.layers
  to authenticated;
-- De Edge Function "shared-project" leest als service_role (voor deellinks).
grant select
  on public.projects, public.floors, public.details, public.detail_markers, public.photos, public.comments, public.rooms, public.layers
  to service_role;

drop policy if exists "eigenaar" on public.projects;
create policy "eigenaar" on public.projects for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "eigenaar" on public.floors;
create policy "eigenaar" on public.floors for all to authenticated
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

drop policy if exists "eigenaar" on public.details;
create policy "eigenaar" on public.details for all to authenticated
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

drop policy if exists "eigenaar" on public.detail_markers;
create policy "eigenaar" on public.detail_markers for all to authenticated
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

drop policy if exists "eigenaar" on public.photos;
create policy "eigenaar" on public.photos for all to authenticated
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

drop policy if exists "eigenaar" on public.rooms;
create policy "eigenaar" on public.rooms for all to authenticated
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

drop policy if exists "eigenaar" on public.layers;
create policy "eigenaar" on public.layers for all to authenticated
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

drop policy if exists "eigenaar" on public.comments;
create policy "eigenaar" on public.comments for all to authenticated
  using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id));

-- ---------------------------------------------------------------------------
-- Bestandsopslag: privé bucket, max. 50 MB per bestand.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-files', 'project-files', false, 52428800,
        array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "project-files: eigenaar leest" on storage.objects;
create policy "project-files: eigenaar leest" on storage.objects for select to authenticated
  using (bucket_id = 'project-files' and public.owns_storage_path(name));

drop policy if exists "project-files: eigenaar uploadt" on storage.objects;
create policy "project-files: eigenaar uploadt" on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and public.owns_storage_path(name));

drop policy if exists "project-files: eigenaar wijzigt" on storage.objects;
create policy "project-files: eigenaar wijzigt" on storage.objects for update to authenticated
  using (bucket_id = 'project-files' and public.owns_storage_path(name))
  with check (bucket_id = 'project-files' and public.owns_storage_path(name));

drop policy if exists "project-files: eigenaar verwijdert" on storage.objects;
create policy "project-files: eigenaar verwijdert" on storage.objects for delete to authenticated
  using (bucket_id = 'project-files' and public.owns_storage_path(name));

-- ---------------------------------------------------------------------------
-- Deellink: project ophalen op basis van het deeltoken (alleen lezen).
-- Draait met de rechten van de eigenaar van de functie; geeft alleen iets terug
-- als het token klopt. Wordt gebruikt door de Edge Function en door de app.
-- ---------------------------------------------------------------------------

create or replace function public.get_shared_project(p_token uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'project', jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description,
                                  'share_comments', p.share_comments),
    'floors', (select coalesce(jsonb_agg(to_jsonb(f) - 'project_id'), '[]'::jsonb)
               from public.floors f where f.project_id = p.id),
    'details', (select coalesce(jsonb_agg(to_jsonb(d) - 'project_id'), '[]'::jsonb)
                from public.details d where d.project_id = p.id),
    'markers', (select coalesce(jsonb_agg(to_jsonb(m) - 'project_id'), '[]'::jsonb)
                from public.detail_markers m where m.project_id = p.id),
    'photos', (select coalesce(jsonb_agg(to_jsonb(ph) - 'project_id'), '[]'::jsonb)
               from public.photos ph where ph.project_id = p.id),
    'rooms', (select coalesce(jsonb_agg(to_jsonb(r) - 'project_id'), '[]'::jsonb)
              from public.rooms r where r.project_id = p.id),
    'layers', (select coalesce(jsonb_agg(to_jsonb(l) - 'project_id'), '[]'::jsonb)
               from public.layers l where l.project_id = p.id),
    -- Gasten zien alleen open opmerkingen.
    'comments', (select coalesce(jsonb_agg(to_jsonb(c) - 'project_id' order by c.created_at), '[]'::jsonb)
                 from public.comments c where c.project_id = p.id and c.resolved_at is null)
  )
  from public.projects p
  where p_token is not null and p.share_token = p_token;
$$;

revoke all on function public.get_shared_project(uuid) from public;

-- Tijdlijn via de tijdlijnlink: alleen projectnaam, omschrijving en de foto's die op de tijdlijn staan.
create or replace function public.get_shared_timeline(p_token uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'project', jsonb_build_object('name', p.name, 'description', p.description),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', ph.id, 'image_path', ph.image_path, 'thumb_path', ph.thumb_path, 'caption', ph.caption,
                 'phase', ph.phase, 'taken_at', ph.taken_at, 'created_at', ph.created_at)
                 order by coalesce(ph.taken_at, ph.created_at::date) desc, ph.created_at desc), '[]'::jsonb)
               from public.photos ph where ph.project_id = p.id and ph.on_timeline)
  )
  from public.projects p
  where p_token is not null and p.timeline_token = p_token;
$$;
revoke all on function public.get_shared_timeline(uuid) from public;
grant execute on function public.get_shared_timeline(uuid) to anon, authenticated, service_role;
grant execute on function public.get_shared_project(uuid) to anon, authenticated, service_role;

-- Opmerking plaatsen via de deellink (zonder account).
create or replace function public.add_shared_comment(
  p_token uuid, p_floor_id uuid, p_x real, p_y real, p_body text, p_author text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pid uuid;
  allowed boolean;
  recent integer;
  row public.comments;
begin
  select p.id, p.share_comments into pid, allowed
  from public.projects p where p_token is not null and p.share_token = p_token;
  if pid is null then
    raise exception 'Link niet gevonden of ingetrokken' using errcode = 'P0002';
  end if;
  if not allowed then
    raise exception 'Opmerkingen plaatsen staat uit voor dit project' using errcode = '42501';
  end if;
  if not exists (select 1 from public.floors f where f.id = p_floor_id and f.project_id = pid) then
    raise exception 'Plattegrond niet gevonden' using errcode = 'P0002';
  end if;
  if length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then
    raise exception 'Een opmerking moet 1 tot 2000 tekens hebben' using errcode = '22023';
  end if;
  -- Eenvoudige rem op misbruik: max. 30 opmerkingen per kwartier per project.
  select count(*) into recent from public.comments c
  where c.project_id = pid and c.is_guest and c.created_at > now() - interval '15 minutes';
  if recent >= 30 then
    raise exception 'Te veel opmerkingen in korte tijd. Probeer het later opnieuw.' using errcode = '54000';
  end if;

  insert into public.comments (project_id, floor_id, x, y, body, author_name, is_guest)
  values (pid, p_floor_id, least(100, greatest(0, p_x)), least(100, greatest(0, p_y)), btrim(p_body),
          coalesce(nullif(left(btrim(coalesce(p_author, '')), 80), ''), 'Gast'), true)
  returning * into row;
  return to_jsonb(row) - 'project_id';
end $$;

revoke all on function public.add_shared_comment(uuid, uuid, real, real, text, text) from public;
grant execute on function public.add_shared_comment(uuid, uuid, real, real, text, text) to anon, authenticated;
