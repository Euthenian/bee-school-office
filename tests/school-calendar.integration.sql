-- Run only against a disposable local Supabase database:
-- psql <local DB URL> -v ON_ERROR_STOP=1 -f tests/school-calendar.integration.sql
-- Every fixture and mutation is rolled back.
begin;

insert into public.organizations (id, name) values
  ('11111111-1111-4111-8111-111111111111', 'Calendar Test A'),
  ('22222222-2222-4222-8222-222222222222', 'Calendar Test B');
insert into public.schools (id, organization_id, name) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'Calendar School A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', 'Calendar School B');
insert into auth.users (id) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
insert into public.school_memberships (school_id, profile_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'school_manager'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'teacher');
insert into public.organization_memberships (organization_id, profile_id, role) values
  ('11111111-1111-4111-8111-111111111111', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'franchise_owner');
insert into public.school_closures (organization_id, school_id, closure_date, scope) values
  ('22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2028-01-01', 'all');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);

do $$
declare
  v_result jsonb;
  v_id uuid;
  v_count integer;
  v_scope text;
begin
  v_result := public.add_school_closures_bulk(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    array['2028-02-29', '2028-03-01', '2028-02-29']::date[], 'group', 'Spring break'
  );
  if v_result->>'selected' <> '2' or v_result->>'inserted' <> '2' then
    raise exception 'Bulk insertion or input deduplication failed: %', v_result;
  end if;
  v_result := public.add_school_closures_bulk(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', array['2028-02-29']::date[], 'private', 'Do not overwrite'
  );
  if v_result->>'inserted' <> '0' or v_result->>'already_present' <> '1' then
    raise exception 'Existing closure was not preserved: %', v_result;
  end if;
  select id, scope into v_id, v_scope from public.school_closures
    where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and closure_date = '2028-02-29';
  if v_scope <> 'group' then raise exception 'Duplicate save overwrote the closure'; end if;

  update public.school_closures set closure_date = '2028-03-02', scope = 'private', reason = 'Changed'
    where id = v_id;
  if not exists (select 1 from public.school_closures where id = v_id
    and closure_date = '2028-03-02' and scope = 'private' and reason = 'Changed'
    and created_at is not null and updated_at is not null) then
    raise exception 'Closure edit failed';
  end if;
  begin
    update public.school_closures set closure_date = '2028-03-01' where id = v_id;
    raise exception 'Duplicate edit unexpectedly succeeded';
  exception when unique_violation then null;
  end;

  select count(*) into v_count from public.school_closures
    where school_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  if v_count <> 0 then raise exception 'Cross-school closure was visible'; end if;
  begin
    perform public.add_school_closures_bulk('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      array['2028-01-02']::date[], 'all');
    raise exception 'Cross-school bulk save unexpectedly succeeded';
  exception when others then
    if sqlerrm <> 'School not found or permission denied.' then raise; end if;
  end;
  begin
    insert into public.school_closures (organization_id, school_id, closure_date, scope)
      values ('22222222-2222-4222-8222-222222222222',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2028-01-03', 'all');
    raise exception 'Mismatched organization unexpectedly succeeded';
  exception when foreign_key_violation then null;
  end;

  delete from public.school_closures where id = v_id;
  if exists (select 1 from public.school_closures where id = v_id) then
    raise exception 'Closure deletion failed';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', true);
do $$
declare v_count integer;
begin
  select count(*) into v_count from public.school_closures
    where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_count <> 0 then raise exception 'Teacher could read managed closures'; end if;
  begin
    perform public.add_school_closures_bulk('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      array['2028-04-01']::date[], 'all');
    raise exception 'Teacher bulk save unexpectedly succeeded';
  exception when others then
    if sqlerrm <> 'School not found or permission denied.' then raise; end if;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', true);
do $$
declare v_result jsonb;
begin
  v_result := public.add_school_closures_bulk('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    array['2028-05-01']::date[], 'all');
  if v_result->>'inserted' <> '1' then raise exception 'Organization owner was denied'; end if;
end;
$$;

rollback;
