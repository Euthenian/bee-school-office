-- A trial booking is not a permanent timetable. Conversion creates the student
-- profile and keeps the trial link; class enrollment is configured separately.
-- This also avoids colliding with classes_school_day_time_teacher_uidx.
create or replace function public.convert_trial_lesson_participant_to_student(
  p_trial_lesson_id uuid,
  p_participant_id uuid,
  p_start_date date default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_first_name text;
  v_name text;
  v_participant public.trial_lesson_participants%rowtype;
  v_prospect public.prospects%rowtype;
  v_student_id uuid;
  v_trial public.trial_lessons%rowtype;
begin
  -- Serialize retries for the same lesson. All writes below share this RPC's
  -- transaction, so a failure cannot leave a half-converted student behind.
  select * into v_trial
  from public.trial_lessons tl
  where tl.id = p_trial_lesson_id
  for update;

  if not found then
    raise exception 'Trial lesson was not found or is not accessible.';
  end if;

  if not public.can_manage_school(v_trial.school_id) then
    raise exception 'You do not have permission to convert this trial lesson.';
  end if;

  select * into v_participant
  from public.trial_lesson_participants tlp
  where tlp.id = p_participant_id
    and tlp.trial_lesson_id = v_trial.id
    and tlp.organization_id = v_trial.organization_id
    and tlp.school_id = v_trial.school_id
  for update;

  if not found then
    raise exception 'Trial participant was not found or is not accessible.';
  end if;

  if v_participant.converted_student_id is not null then
    if v_trial.status <> 'joined' or v_trial.converted_student_id is null then
      update public.trial_lessons
      set status = 'joined',
          converted_student_id = coalesce(converted_student_id, v_participant.converted_student_id),
          updated_at = now()
      where id = v_trial.id;
    end if;
    return v_participant.converted_student_id;
  end if;

  if v_trial.status = 'joined' and v_trial.converted_student_id is null
    and not exists (
      select 1 from public.trial_lesson_participants tlp
      where tlp.trial_lesson_id = v_trial.id
        and tlp.converted_student_id is not null
    ) then
    raise exception 'This trial lesson is marked Joined but has no student link. Review its history before retrying.';
  end if;

  -- Repair a pre-existing lesson link only when this is unambiguously its
  -- sole participant. Do not create another student for a partially linked row.
  if v_trial.converted_student_id is not null
    and (select count(*) from public.trial_lesson_participants
         where trial_lesson_id = v_trial.id) = 1 then
    update public.trial_lesson_participants
    set converted_student_id = v_trial.converted_student_id,
        updated_at = now()
    where id = v_participant.id;
    update public.trial_lessons
    set status = 'joined', updated_at = now()
    where id = v_trial.id;
    return v_trial.converted_student_id;
  end if;

  select * into v_prospect
  from public.prospects pr
  where pr.id = v_trial.prospect_id
    and pr.organization_id = v_trial.organization_id
    and pr.school_id = v_trial.school_id;

  if not found then
    raise exception 'The trial lesson prospect is not in the same organization and school.';
  end if;

  v_name = coalesce(nullif(trim(v_participant.alphabet_name), ''),
                    nullif(trim(v_participant.japanese_name), ''));
  if v_name is null then
    raise exception 'A participant name is required before conversion.';
  end if;
  v_first_name = split_part(v_name, ' ', 1);
  v_student_id = gen_random_uuid();

  insert into public.students (
    id, organization_id, school_id, first_name, last_name, preferred_name,
    status, date_of_birth, age_override, start_date
  ) values (
    v_student_id, v_trial.organization_id, v_trial.school_id, v_first_name,
    coalesce(nullif(trim(substr(v_name, length(v_first_name) + 1)), ''), ''),
    v_participant.japanese_name, 'active', v_participant.date_of_birth,
    case when v_participant.date_of_birth is null then v_participant.age_override else null end,
    p_start_date
  );

  insert into public.student_contacts (student_id, contact_type, label, value, is_primary)
  select v_student_id, pc.contact_type, pc.label, pc.value, pc.is_primary
  from public.prospect_contacts pc
  where pc.prospect_id = v_prospect.id;

  update public.trial_lesson_participants
  set converted_student_id = v_student_id, updated_at = now()
  where id = v_participant.id;

  update public.trial_lessons
  set status = 'joined',
      converted_student_id = coalesce(converted_student_id, v_student_id),
      updated_at = now()
  where id = v_trial.id;

  return v_student_id;
end;
$$;

-- The prospect wrapper calls the participant RPC, so it inherits the atomic
-- profile-only conversion and the existing school permission checks.
revoke all on function public.convert_trial_lesson_participant_to_student(uuid, uuid, date) from public, anon;
grant execute on function public.convert_trial_lesson_participant_to_student(uuid, uuid, date) to authenticated;

-- A newly converted student has no regular class yet. Let staff edit that
-- profile and billing details before assigning a class. Existing enrollments
-- still follow the normal class assignment path and its teacher checks.
create or replace function public.update_student_with_class_assignment_mvp(
  p_student_id uuid,
  p_school_id uuid,
  p_first_name text,
  p_last_name text,
  p_preferred_name text default null,
  p_status public.student_status default 'active',
  p_start_date date default null,
  p_last_lesson_date date default null,
  p_legacy_customer_id text default null,
  p_date_of_birth date default null,
  p_age_override smallint default null,
  p_contacts jsonb default '[]'::jsonb,
  p_billing_plan_id uuid default null,
  p_monthly_fee_yen integer default null,
  p_assigned_teacher_profile_id uuid default null,
  p_lesson_type public.class_lesson_type default null,
  p_class_level_id text default null,
  p_create_new_class boolean default false,
  p_existing_class_id uuid default null,
  p_lesson_day public.class_lesson_day default null,
  p_lesson_time time default null,
  p_guardians jsonb default '[]'::jsonb,
  p_notes jsonb default '[]'::jsonb,
  p_assigned_teacher_staff_id uuid default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_organization_id uuid;
  v_student_id uuid;
  v_student_school_id uuid;
begin
  v_student_id = public.update_student_mvp(
    p_student_id, p_school_id, p_first_name, p_last_name, p_preferred_name,
    p_status, p_start_date, p_date_of_birth, p_age_override, p_contacts,
    null, null, null, null, null, p_guardians, p_notes
  );

  update public.students st
  set last_lesson_date = p_last_lesson_date,
      legacy_customer_id = nullif(trim(coalesce(p_legacy_customer_id, '')), '')
  where st.id = p_student_id
  returning st.organization_id, st.school_id into v_organization_id, v_student_school_id;

  if p_existing_class_id is not null or p_create_new_class or exists (
    select 1 from public.student_enrollments se where se.student_id = p_student_id
  ) then
    perform public.assign_student_to_class_mvp(
      p_student_id, p_school_id, p_status, p_start_date, p_existing_class_id,
      p_create_new_class, p_assigned_teacher_profile_id, p_lesson_type,
      p_class_level_id, p_lesson_day, p_lesson_time, p_billing_plan_id,
      p_assigned_teacher_staff_id
    );
  elsif p_assigned_teacher_staff_id is not null or p_assigned_teacher_profile_id is not null then
    raise exception 'Select a class before assigning a teacher.';
  end if;

  perform public.update_student_class_assignment_billing_mvp(
    p_student_id, p_billing_plan_id, p_monthly_fee_yen
  );

  if not exists (
    select 1 from public.student_departure_confirmations dc
    where dc.student_id = p_student_id and dc.voided_at is null
  ) then
    update public.student_billing_profiles sbp
    set billing_end_date = p_last_lesson_date
    where sbp.student_id = p_student_id
      and sbp.organization_id = v_organization_id
      and sbp.school_id = v_student_school_id;
  end if;

  return v_student_id;
end;
$$;

notify pgrst, 'reload schema';
