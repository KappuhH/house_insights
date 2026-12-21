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

-- Als de plattegrond van een foto wordt verwijderd, vervalt ook de positie.
create or replace function public.photos_clear_position()
returns trigger language plpgsql as $$
begin
  if new.floor_id is null then
    new.x := null;
    new.y := null;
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

revoke all on public.projects, public.floors, public.details, public.detail_markers, public.photos from anon;
grant select, insert, update, delete
  on public.projects, public.floors, public.details, public.detail_markers, public.photos
  to authenticated;
-- De Edge Function "shared-project" leest als service_role (voor deellinks).
grant select
  on public.projects, public.floors, public.details, public.detail_markers, public.photos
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
    'project', jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description),
    'floors', (select coalesce(jsonb_agg(to_jsonb(f) - 'project_id'), '[]'::jsonb)
               from public.floors f where f.project_id = p.id),
    'details', (select coalesce(jsonb_agg(to_jsonb(d) - 'project_id'), '[]'::jsonb)
                from public.details d where d.project_id = p.id),
    'markers', (select coalesce(jsonb_agg(to_jsonb(m) - 'project_id'), '[]'::jsonb)
                from public.detail_markers m where m.project_id = p.id),
    'photos', (select coalesce(jsonb_agg(to_jsonb(ph) - 'project_id'), '[]'::jsonb)
               from public.photos ph where ph.project_id = p.id)
  )
  from public.projects p
  where p_token is not null and p.share_token = p_token;
$$;

revoke all on function public.get_shared_project(uuid) from public;
grant execute on function public.get_shared_project(uuid) to anon, authenticated, service_role;
