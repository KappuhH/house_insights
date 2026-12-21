-- Test van schema.sql: twee gebruikers, eigendom, RLS en opslagbeleid.
\set ON_ERROR_STOP on
insert into auth.users values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid, ''), false);
  if uid is null then execute 'set role anon'; else execute 'set role authenticated'; end if;
end $$;

-- Gebruiker A maakt een project met inhoud
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into projects (id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Huis A');
insert into floors (id, project_id, name, image_path) values
  ('f0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'BG', 'x');
insert into details (id, project_id, number, title) values
  ('d0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 1, 'Vloer');
insert into detail_markers (project_id, detail_id, floor_id, x, y) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 10, 20);
insert into photos (id, project_id, image_path, phase, kind, detail_id, floor_id, x, y) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'p', 'ruwbouw', 'detail',
   'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 5, 5);
insert into storage.objects (bucket_id, name) values ('project-files', 'aaaaaaaa-0000-0000-0000-000000000001/photos/p.jpg');
select 'A ziet eigen projecten: ' || count(*) from projects;
select 'A ziet eigen bestanden: ' || count(*) from storage.objects;

-- Gebruiker B ziet niets van A en kan niets toevoegen aan A's project
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select 'B ziet projecten: ' || (select count(*) from projects) || ', foto''s: ' || (select count(*) from photos)
  || ', bestanden: ' || (select count(*) from storage.objects);
do $$ begin
  begin
    insert into floors (project_id, name, image_path) values ('aaaaaaaa-0000-0000-0000-000000000001', 'hack', 'x');
    raise exception 'FOUT: B kon plattegrond toevoegen';
  exception when insufficient_privilege then raise notice 'OK: B kan geen plattegrond toevoegen';
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('project-files', 'aaaaaaaa-0000-0000-0000-000000000001/x.jpg');
    raise exception 'FOUT: B kon bestand uploaden';
  exception when insufficient_privilege then raise notice 'OK: B kan niet uploaden in project van A';
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('project-files', 'geen-uuid/x.jpg');
    raise exception 'FOUT: ongeldig pad geaccepteerd';
  exception when insufficient_privilege then raise notice 'OK: ongeldig pad geweigerd';
  end;
  begin
    insert into projects (name, owner_id) values ('vals', '11111111-1111-1111-1111-111111111111');
    raise exception 'FOUT: B kon project op naam van A maken';
  exception when insufficient_privilege then raise notice 'OK: B kan geen project op naam van A maken';
  end;
end $$;
update photos set caption = 'hack';
delete from details;
select 'B: update/delete raakt niets (details nog bij A)';

-- Anoniem: geen toegang
select pg_temp.as_user(null);
do $$ begin
  begin
    perform count(*) from projects;
    raise exception 'FOUT: anoniem kan projecten lezen';
  exception when insufficient_privilege then raise notice 'OK: anoniem heeft geen toegang';
  end;
end $$;

-- Terug naar A: integriteit
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select 'A details na B-delete: ' || count(*) from details;
do $$ begin
  begin
    insert into projects (id, name) values ('aaaaaaaa-0000-0000-0000-000000000002', 'Huis A2');
    insert into floors (id, project_id, name, image_path) values
      ('f0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000002', 'BG2', 'x');
    -- marker die een detail uit project 1 op een plattegrond van project 2 zet, moet falen
    insert into detail_markers (project_id, detail_id, floor_id, x, y) values
      ('aaaaaaaa-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', 1, 1);
    raise exception 'FOUT: marker over projecten heen';
  exception when foreign_key_violation then raise notice 'OK: koppeling tussen projecten geweigerd';
  end;
end $$;
delete from floors where id = 'f0000000-0000-0000-0000-000000000001';
select 'Na verwijderen plattegrond: markers ' || (select count(*) from detail_markers)
  || ', foto floor/x: ' || coalesce((select floor_id::text from photos), 'null') || '/' || coalesce((select x::text from photos), 'null')
  || ', foto project_id behouden: ' || (select (project_id is not null)::text from photos);
delete from details;
select 'Na verwijderen detail: foto detail_id ' || coalesce((select detail_id::text from photos), 'null');
delete from projects where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select 'Na verwijderen project: foto''s ' || count(*) from photos;

-- Deellink via get_shared_project
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into projects (id, name, share_token) values
  ('aaaaaaaa-0000-0000-0000-000000000003', 'Gedeeld', 'bbbbbbbb-0000-4000-8000-000000000001');
insert into floors (project_id, name, image_path) values ('aaaaaaaa-0000-0000-0000-000000000003', 'BG', 'aaaaaaaa-0000-0000-0000-000000000003/floors/x.png');
reset role;
select pg_temp.as_user(null);
select 'Anoniem, juist token: ' || (get_shared_project('bbbbbbbb-0000-4000-8000-000000000001')->'project'->>'name')
  || ', plattegronden ' || jsonb_array_length(get_shared_project('bbbbbbbb-0000-4000-8000-000000000001')->'floors')
  || ', owner_id zichtbaar: ' || (get_shared_project('bbbbbbbb-0000-4000-8000-000000000001')::text like '%owner_id%')::text
  || ', project_id zichtbaar: ' || (get_shared_project('bbbbbbbb-0000-4000-8000-000000000001')->'floors'->0 ? 'project_id')::text;
select 'Anoniem, fout token: ' || coalesce(get_shared_project('bbbbbbbb-0000-4000-8000-000000000002')::text, 'null');
select 'Anoniem, leeg token: ' || coalesce(get_shared_project(null)::text, 'null');
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
update projects set share_token = null where id = 'aaaaaaaa-0000-0000-0000-000000000003';
reset role;
select pg_temp.as_user(null);
select 'Na intrekken: ' || coalesce(get_shared_project('bbbbbbbb-0000-4000-8000-000000000001')::text, 'null');

-- Opmerkingen via de deellink
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
update projects set share_token = 'bbbbbbbb-0000-4000-8000-000000000003' where id = 'aaaaaaaa-0000-0000-0000-000000000003';
reset role;
select pg_temp.as_user(null);
select 'Gast plaatst opmerking: ' || (add_shared_comment('bbbbbbbb-0000-4000-8000-000000000003',
  (select (get_shared_project('bbbbbbbb-0000-4000-8000-000000000003')->'floors'->0->>'id')::uuid), 120, 40, '  Klopt deze maat?  ', 'Aannemer')->>'body');
select 'Gast ziet open opmerkingen: ' || jsonb_array_length(get_shared_project('bbbbbbbb-0000-4000-8000-000000000003')->'comments');
do $$ begin
  begin
    perform add_shared_comment('bbbbbbbb-0000-4000-8000-000000000009', gen_random_uuid(), 1, 1, 'x', 'y');
    raise exception 'FOUT: fout token geaccepteerd';
  exception when no_data_found then raise notice 'OK: opmerking met fout token geweigerd';
  end;
  begin
    perform add_shared_comment('bbbbbbbb-0000-4000-8000-000000000003', 'f0000000-0000-0000-0000-000000000002', 1, 1, 'x', 'y');
    raise exception 'FOUT: plattegrond van ander project geaccepteerd';
  exception when no_data_found then raise notice 'OK: plattegrond van ander project geweigerd';
  end;
  begin
    perform add_shared_comment('bbbbbbbb-0000-4000-8000-000000000003',
      (select (get_shared_project('bbbbbbbb-0000-4000-8000-000000000003')->'floors'->0->>'id')::uuid), 1, 1, '   ', 'y');
    raise exception 'FOUT: lege opmerking geaccepteerd';
  exception when invalid_parameter_value then raise notice 'OK: lege opmerking geweigerd';
  end;
  begin
    perform count(*) from comments;
    raise exception 'FOUT: anoniem leest comments-tabel';
  exception when insufficient_privilege then raise notice 'OK: anoniem kan comments-tabel niet lezen';
  end;
end $$;
reset role;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select 'Andere gebruiker ziet opmerkingen: ' || count(*) from comments;
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select 'Eigenaar ziet: ' || count(*) || ', x afgekapt op ' || max(x) || ', auteur ' || max(author_name) from comments;
update comments set resolved_at = now();
reset role;
select pg_temp.as_user(null);
select 'Gast na afhandelen: ' || jsonb_array_length(get_shared_project('bbbbbbbb-0000-4000-8000-000000000003')->'comments') || ' open';
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
update projects set share_comments = false where id = 'aaaaaaaa-0000-0000-0000-000000000003';
reset role;
select pg_temp.as_user(null);
do $$ begin
  begin
    perform add_shared_comment('bbbbbbbb-0000-4000-8000-000000000003',
      (select (get_shared_project('bbbbbbbb-0000-4000-8000-000000000003')->'floors'->0->>'id')::uuid), 1, 1, 'x', 'y');
    raise exception 'FOUT: opmerking geaccepteerd terwijl het uit staat';
  exception when insufficient_privilege then raise notice 'OK: opmerkingen uitgezet door eigenaar';
  end;
end $$;
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
delete from comments;
select 'Eigenaar verwijdert: ' || count(*) || ' over' from comments;

-- Schaal van een plattegrond
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
update floors set scale_x1 = 10, scale_y1 = 50, scale_x2 = 60, scale_y2 = 50, scale_m = 5
  where project_id = 'aaaaaaaa-0000-0000-0000-000000000003';
do $$ begin
  begin
    update floors set scale_m = 5, scale_x1 = null where project_id = 'aaaaaaaa-0000-0000-0000-000000000003';
    raise exception 'FOUT: halve schaal geaccepteerd';
  exception when check_violation then raise notice 'OK: onvolledige schaal geweigerd';
  end;
  begin
    update floors set scale_m = 0 where project_id = 'aaaaaaaa-0000-0000-0000-000000000003';
    raise exception 'FOUT: schaal 0 geaccepteerd';
  exception when check_violation then raise notice 'OK: schaal 0 geweigerd';
  end;
end $$;
update projects set share_token = 'bbbbbbbb-0000-4000-8000-000000000004' where id = 'aaaaaaaa-0000-0000-0000-000000000003';
reset role;
select pg_temp.as_user(null);
select 'Gast ziet schaal: ' || (get_shared_project('bbbbbbbb-0000-4000-8000-000000000004')->'floors'->0->>'scale_m') || ' m';
