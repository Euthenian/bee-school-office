-- Run only against an isolated local Supabase database:
-- psql -v ON_ERROR_STOP=1 postgresql://postgres:postgres@127.0.0.1:57922/postgres -f tests/trial-lesson-conversion.sql
-- All fixtures and results are rolled back.
begin;

insert into auth.users (id) values
  ('30000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002');
insert into public.profiles (id, email, full_name)
values
  ('30000000-0000-0000-0000-000000000001', 'local-manager@example.test', 'Local Manager'),
  ('30000000-0000-0000-0000-000000000002', 'local-teacher@example.test', 'Local Teacher')
on conflict (id) do nothing;
insert into public.organizations (id, name)
values ('10000000-0000-0000-0000-000000000001', 'Conversion Test Organization');
insert into public.schools (id, organization_id, name)
values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Allowed School'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Other School');
insert into public.school_memberships (school_id, profile_id, role)
values
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'school_manager'),
  ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'teacher');

insert into public.prospects (id, organization_id, school_id, japanese_name)
values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Private Test'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Group Test'),
  ('40000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Prospect Test'),
  ('40000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'Other School Test'),
  ('40000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Retry Test');
insert into public.prospect_contacts (organization_id, school_id, prospect_id, contact_type, value, is_primary)
values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
        '40000000-0000-0000-0000-000000000001', 'email', 'private@example.test', true);
insert into public.prospect_contacts (organization_id, school_id, prospect_id, contact_type, value, is_primary)
values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
        '40000000-0000-0000-0000-000000000005', 'email', 'retry@example.test', true);

insert into public.trial_lessons
  (id, organization_id, school_id, prospect_id, trial_date, trial_time, lesson_type, level_id, status)
values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '2026-12-05', '13:00', 'private', 'adult', 'booked'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '2026-12-05', '13:00', 'group', 'adult', 'booked'),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003', '2026-12-05', '14:00', 'private', 'adult', 'booked'),
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000004', '2026-12-05', '13:00', 'private', 'adult', 'booked'),
  ('50000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000005', '2026-12-05', '15:00', 'private', 'adult', 'booked');
insert into public.trial_lesson_participants
  (id, organization_id, school_id, trial_lesson_id, japanese_name)
values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'Private Student'),
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'Group Student'),
  ('60000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000004', 'Other School Student'),
  ('60000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000005', 'Retry Student');

-- This is the exact slot that caused the original class unique-index error.
insert into public.classes
  (id, organization_id, school_id, lesson_type, level_id, lesson_day, lesson_time)
values ('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001', 'group', 'adult', 'saturday', '13:00');

create function public.test_conversion_contact_failure() returns trigger language plpgsql as $$
begin
  if new.value = 'retry@example.test' then
    raise exception 'Local injected contact failure';
  end if;
  return new;
end;
$$;
create trigger test_conversion_contact_failure before insert on public.student_contacts
for each row execute function public.test_conversion_contact_failure();

set local role authenticated;
set local request.jwt.claim.sub = '30000000-0000-0000-0000-000000000001';

do $$
declare
  v_private uuid;
  v_repaired uuid;
  v_group uuid;
  v_prospect uuid;
begin
  v_private := public.convert_trial_lesson_participant_to_student(
    '50000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', null);
  if v_private is distinct from public.convert_trial_lesson_participant_to_student(
    '50000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', null) then
    raise exception 'Private retry created a different student';
  end if;

  -- Simulate legacy links that were only partially recorded, then retry.
  update public.trial_lessons
  set status = 'booked', converted_student_id = null
  where id = '50000000-0000-0000-0000-000000000001';
  v_repaired := public.convert_trial_lesson_participant_to_student(
    '50000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', null);
  if v_private is distinct from v_repaired
    or (select status from public.trial_lessons where id = '50000000-0000-0000-0000-000000000001') <> 'joined' then
    raise exception 'Retry did not repair the trial link';
  end if;
  update public.trial_lesson_participants
  set converted_student_id = null
  where id = '60000000-0000-0000-0000-000000000001';
  v_repaired := public.convert_trial_lesson_participant_to_student(
    '50000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', null);
  if v_private is distinct from v_repaired
    or (select converted_student_id from public.trial_lesson_participants
      where id = '60000000-0000-0000-0000-000000000001') is distinct from v_private then
    raise exception 'Retry did not repair the participant link';
  end if;

  v_group := public.convert_trial_lesson_participant_to_student(
    '50000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000002', null);
  v_prospect := public.convert_trial_lesson_prospect_to_student(
    '50000000-0000-0000-0000-000000000003', null);
  if v_prospect is distinct from public.convert_trial_lesson_prospect_to_student(
    '50000000-0000-0000-0000-000000000003', null) then
    raise exception 'Prospect retry created a different student';
  end if;

  if (select count(*) from public.students where school_id = '20000000-0000-0000-0000-000000000001') <> 3
    or (select count(*) from public.student_enrollments where school_id = '20000000-0000-0000-0000-000000000001') <> 0
    or (select count(*) from public.classes where school_id = '20000000-0000-0000-0000-000000000001') <> 1 then
    raise exception 'Conversion created duplicate students, classes, or enrollments';
  end if;

  if exists (select 1 from public.students where id in (v_private, v_group, v_prospect) and start_date is not null)
    or exists (select 1 from public.trial_lessons where id in (
      '50000000-0000-0000-0000-000000000001',
      '50000000-0000-0000-0000-000000000002',
      '50000000-0000-0000-0000-000000000003') and (status <> 'joined' or converted_student_id is null)) then
    raise exception 'Conversion did not retain the expected profile and trial links';
  end if;

  -- Staff can edit a profile while its permanent class is still undecided.
  perform public.update_student_with_class_assignment_mvp(
    p_student_id => v_private,
    p_school_id => '20000000-0000-0000-0000-000000000001',
    p_first_name => 'Edited', p_last_name => 'Private');
  if (select first_name from public.students where id = v_private) <> 'Edited'
    or exists (select 1 from public.student_enrollments where student_id = v_private) then
    raise exception 'Profile-only edit unexpectedly required or created a class';
  end if;

  -- Once the regular schedule is known, staff can reuse a compatible class.
  perform public.update_student_with_class_assignment_mvp(
    p_student_id => v_group,
    p_school_id => '20000000-0000-0000-0000-000000000001',
    p_first_name => 'Group', p_last_name => 'Student',
    p_existing_class_id => '70000000-0000-0000-0000-000000000001');
  perform public.update_student_with_class_assignment_mvp(
    p_student_id => v_group,
    p_school_id => '20000000-0000-0000-0000-000000000001',
    p_first_name => 'Group', p_last_name => 'Student',
    p_existing_class_id => '70000000-0000-0000-0000-000000000001');
  if (select count(*) from public.student_enrollments where student_id = v_group) <> 1
    or (select class_id from public.student_enrollments where student_id = v_group limit 1)
      <> '70000000-0000-0000-0000-000000000001'
    or (select count(*) from public.classes where school_id = '20000000-0000-0000-0000-000000000001') <> 1 then
    raise exception 'Compatible class was not reused';
  end if;

  begin
    perform public.convert_trial_lesson_participant_to_student(
      '50000000-0000-0000-0000-000000000004', '60000000-0000-0000-0000-000000000004', null);
    raise exception 'School isolation failed';
  exception when others then
    if sqlerrm = 'School isolation failed' then raise; end if;
  end;

  begin
    perform public.convert_trial_lesson_participant_to_student(
      '50000000-0000-0000-0000-000000000005', '60000000-0000-0000-0000-000000000005', null);
    raise exception 'Expected local contact failure';
  exception when others then
    if sqlerrm <> 'Local injected contact failure' then raise; end if;
  end;
  if exists (select 1 from public.students where preferred_name = 'Retry Student')
    or exists (select 1 from public.trial_lesson_participants
      where id = '60000000-0000-0000-0000-000000000005' and converted_student_id is not null)
    or exists (select 1 from public.trial_lessons
      where id = '50000000-0000-0000-0000-000000000005' and status <> 'booked') then
    raise exception 'Failed conversion left partial records';
  end if;
end;
$$;

reset role;
drop trigger test_conversion_contact_failure on public.student_contacts;
drop function public.test_conversion_contact_failure();
set local request.jwt.claim.sub = '30000000-0000-0000-0000-000000000002';
set local role authenticated;

do $$
begin
  begin
    perform public.convert_trial_lesson_participant_to_student(
      '50000000-0000-0000-0000-000000000005', '60000000-0000-0000-0000-000000000005', null);
    raise exception 'Teacher permission check failed';
  exception when others then
    if sqlerrm = 'Teacher permission check failed' then raise; end if;
  end;
end;
$$;

reset role;
set local request.jwt.claim.sub = '30000000-0000-0000-0000-000000000001';
set local role authenticated;

do $$
declare v_student uuid;
begin
  v_student := public.convert_trial_lesson_participant_to_student(
    '50000000-0000-0000-0000-000000000005', '60000000-0000-0000-0000-000000000005', null);
  if v_student is null or v_student is distinct from public.convert_trial_lesson_participant_to_student(
    '50000000-0000-0000-0000-000000000005', '60000000-0000-0000-0000-000000000005', null)
    or (select count(*) from public.students where preferred_name = 'Retry Student') <> 1 then
    raise exception 'Safe retry did not create exactly one student';
  end if;
end;
$$;

reset role;
rollback;
