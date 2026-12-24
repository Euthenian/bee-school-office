-- Run only against a disposable local Supabase database after migrations:
-- psql <local DB URL> -v ON_ERROR_STOP=1 -f tests/school-calendar-weekly.integration.sql
-- All fixtures and changes are rolled back.
begin;

insert into public.organizations (id, name) values
  ('11111111-1111-4111-8111-111111111111', 'Weekly Calendar Test A'),
  ('22222222-2222-4222-8222-222222222222', 'Weekly Calendar Test B');
insert into public.schools (id, organization_id, name) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'Weekly School A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', 'Weekly School B');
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
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2027-01-03', 'group');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);

insert into public.school_weekly_closures (school_id, organization_id, closed_weekdays)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', array[1, 7]);

do $$
declare v_days integer[];
begin
  select closed_weekdays into v_days from public.school_weekly_closures
    where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_days <> array[1, 7] then raise exception 'Weekly settings were not saved'; end if;

  update public.school_weekly_closures set closed_weekdays = array[2, 6]
    where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  select closed_weekdays into v_days from public.school_weekly_closures
    where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_days <> array[2, 6] then raise exception 'Weekly settings were not updated'; end if;

  begin
    update public.school_weekly_closures set closed_weekdays = array[0]
      where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    raise exception 'Invalid weekday unexpectedly succeeded';
  exception when check_violation then null;
  end;
  begin
    update public.school_weekly_closures set organization_id = '22222222-2222-4222-8222-222222222222'
      where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    raise exception 'Mismatched organization unexpectedly succeeded';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.school_weekly_closures (school_id, organization_id, closed_weekdays)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', array[7]);
    raise exception 'Cross-school insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  if not exists (select 1 from public.school_closures where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    and closure_date = '2027-01-03' and scope = 'group') then
    raise exception 'Exceptional closure was changed';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', true);
do $$
begin
  if exists (select 1 from public.school_weekly_closures where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then
    raise exception 'Teacher could read weekly settings';
  end if;
  begin
    insert into public.school_weekly_closures (school_id, organization_id, closed_weekdays)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', array[7]);
    raise exception 'Teacher could insert weekly settings';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', true);
do $$
declare v_days integer[];
begin
  update public.school_weekly_closures set closed_weekdays = array[3, 5]
    where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  select closed_weekdays into v_days from public.school_weekly_closures
    where school_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_days <> array[3, 5] then raise exception 'Organization owner was denied'; end if;
end;
$$;

rollback;
