-- Category is organizational metadata; eligibility and email content are unchanged.
alter table public.communication_templates add column if not exists category text;

-- Only fill previously uncategorized rows. Re-running this migration must not
-- overwrite a category subsequently chosen in the Template Manager.
update public.communication_templates
set category = case
  when template_key in ('no_lessons_this_week', 'no_lessons_today',
    'private_lesson_today', 'private_lesson_this_week', 'spring_break_notice')
    or name like '%休校%' then 'school_closures_holidays'
  when template_key = 'payment_information' then 'payments_billing'
  when template_key in ('trial_lesson_confirmation', 'trial_reminder',
    'taiken_follow_up_general', 'no_show_follow_up') then 'trial_lessons_follow_up'
  when template_key in ('welcome_enrollment', 'student_departure_confirmation')
    then 'student_enrollment_departure'
  when template_key = 'ai_eigo_student_invitation' then 'online_learning_ai_eigo'
  else 'general_communication'
end
where category is null;

alter table public.communication_templates
  alter column category set default 'general_communication',
  alter column category set not null;

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.communication_templates'::regclass
      and conname = 'communication_templates_category_check'
  ) then
    alter table public.communication_templates add constraint communication_templates_category_check
      check (category in (
        'school_closures_holidays', 'payments_billing', 'trial_lessons_follow_up',
        'student_enrollment_departure', 'online_learning_ai_eigo', 'general_communication'
      ));
  end if;
end $$;

-- The original five-argument save function remains available for existing callers.
-- It retains all content, variable, permission and system-template checks.
create or replace function public.save_student_email_template_mvp(
  p_template_id uuid, p_name text, p_subject text, p_body text,
  p_status text, p_category text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  if p_category is not null and p_category not in (
    'school_closures_holidays', 'payments_billing', 'trial_lessons_follow_up',
    'student_enrollment_departure', 'online_learning_ai_eigo', 'general_communication'
  ) then
    raise exception 'Unknown template category.';
  end if;

  v_id := public.save_student_email_template_mvp(
    p_template_id, p_name, p_subject, p_body, p_status
  );
  if p_category is not null then
    update public.communication_templates set category = p_category where id = v_id;
  end if;
  return v_id;
end;
$$;

revoke all on function public.save_student_email_template_mvp(uuid, text, text, text, text, text)
  from public, anon;
grant execute on function public.save_student_email_template_mvp(uuid, text, text, text, text, text)
  to authenticated;
