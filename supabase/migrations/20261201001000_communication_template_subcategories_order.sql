-- Subcategories organize templates without changing their content or eligibility.
alter table public.communication_templates add column if not exists subcategory text;

-- Assign only stable built-in template keys. Existing custom templates remain
-- uncategorized until a manager explicitly chooses their subgroup.
update public.communication_templates
set subcategory = case template_key
  when 'no_lessons_today' then 'group_lessons'
  when 'no_lessons_this_week' then 'group_lessons'
  when 'private_lesson_today' then 'private_lessons'
  when 'private_lesson_this_week' then 'private_lessons'
  when 'spring_break_notice' then 'seasonal_holidays'
  when 'payment_information' then 'payment_information'
  when 'trial_lesson_confirmation' then 'bookings'
  when 'trial_reminder' then 'reminders'
  when 'taiken_follow_up_general' then 'follow_up'
  when 'no_show_follow_up' then 'follow_up'
  when 'welcome_enrollment' then 'enrollment'
  when 'student_departure_confirmation' then 'departures'
  when 'ai_eigo_student_invitation' then 'invitations'
  when 'general_message' then 'general_messages'
  when 'schedule_change' then 'schedule_updates'
  when 'monthly_calendar_reminder' then 'calendar_updates'
end
where subcategory is null
  and template_key in (
    'no_lessons_today', 'no_lessons_this_week', 'private_lesson_today',
    'private_lesson_this_week', 'spring_break_notice', 'payment_information',
    'trial_lesson_confirmation', 'trial_reminder', 'taiken_follow_up_general',
    'no_show_follow_up', 'welcome_enrollment', 'student_departure_confirmation',
    'ai_eigo_student_invitation', 'general_message', 'schedule_change',
    'monthly_calendar_reminder'
  );

-- The six-argument category save remains available to existing callers.
create or replace function public.save_student_email_template_mvp(
  p_template_id uuid, p_name text, p_subject text, p_body text,
  p_status text, p_category text, p_subcategory text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_category text;
begin
  v_category := p_category;
  if v_category is null and p_template_id is not null then
    select category into v_category from public.communication_templates where id = p_template_id;
  end if;
  v_category := coalesce(v_category, 'general_communication');

  if p_subcategory is not null and not (
    (v_category = 'school_closures_holidays' and p_subcategory in
      ('group_lessons', 'private_lessons', 'seasonal_holidays'))
    or (v_category = 'payments_billing' and p_subcategory = 'payment_information')
    or (v_category = 'trial_lessons_follow_up' and p_subcategory in
      ('bookings', 'reminders', 'follow_up'))
    or (v_category = 'student_enrollment_departure' and p_subcategory in
      ('enrollment', 'departures'))
    or (v_category = 'online_learning_ai_eigo' and p_subcategory = 'invitations')
    or (v_category = 'general_communication' and p_subcategory in
      ('general_messages', 'schedule_updates', 'calendar_updates'))
  ) then
    raise exception 'Subcategory is not valid for this category.';
  end if;

  -- Existing save functions retain their permission, system-template, content,
  -- variable and immutable-key checks.
  v_id := public.save_student_email_template_mvp(
    p_template_id, p_name, p_subject, p_body, p_status, p_category
  );
  update public.communication_templates set subcategory = p_subcategory where id = v_id;
  return v_id;
end;
$$;

revoke all on function public.save_student_email_template_mvp(uuid, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.save_student_email_template_mvp(uuid, text, text, text, text, text, text)
  to authenticated;

-- Template content is global; each school may arrange the same active rows
-- independently. A stored group snapshot prevents a moved template from
-- inheriting its old position in a different subgroup.
create table if not exists public.communication_template_orders (
  school_id uuid not null references public.schools(id) on delete cascade,
  template_id uuid not null references public.communication_templates(id) on delete cascade,
  category text not null,
  subcategory text,
  display_order integer not null check (display_order > 0),
  updated_at timestamptz not null default now(),
  primary key (school_id, template_id)
);
create index if not exists communication_template_orders_group_idx
  on public.communication_template_orders (school_id, category, subcategory, display_order);

alter table public.communication_template_orders enable row level security;
revoke all on public.communication_template_orders from anon, authenticated;
grant select on public.communication_template_orders to authenticated;
grant all on public.communication_template_orders to service_role;

drop policy if exists "communication_template_orders_select_school" on public.communication_template_orders;
create policy "communication_template_orders_select_school"
on public.communication_template_orders for select to authenticated
using (public.can_manage_school(school_id));

-- Submit the complete visible active subgroup. The exact-set check rejects
-- stale or filtered clients, so hidden rows cannot be reordered accidentally.
create or replace function public.reorder_communication_templates_mvp(
  p_school_id uuid, p_template_ids uuid[]
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_category text;
  v_subcategory text;
  v_count integer := coalesce(array_length(p_template_ids, 1), 0);
begin
  if auth.uid() is null or not public.is_super_admin()
    or not public.can_manage_school(p_school_id) then
    raise exception 'Only super admins may order templates for this school.';
  end if;
  if v_count < 2 or (select count(distinct requested.id)
    from unnest(p_template_ids) as requested(id)) <> v_count then
    raise exception 'Provide at least two distinct templates.';
  end if;

  select category, subcategory into v_category, v_subcategory
  from public.communication_templates
  where id = p_template_ids[1] and channel = 'email' and status = 'active';
  if not found then
    raise exception 'Active email template not found.';
  end if;

  if exists (
    select 1 from unnest(p_template_ids) as requested(id)
    left join public.communication_templates t on t.id = requested.id
    where t.id is null or t.channel <> 'email' or t.status <> 'active'
      or t.category is distinct from v_category
      or t.subcategory is distinct from v_subcategory
  ) or v_count <> (
    select count(*) from public.communication_templates
    where channel = 'email' and status = 'active'
      and category is not distinct from v_category
      and subcategory is not distinct from v_subcategory
  ) then
    raise exception 'Order must include every active template in one subgroup.';
  end if;

  insert into public.communication_template_orders
    (school_id, template_id, category, subcategory, display_order, updated_at)
  select p_school_id, id, v_category, v_subcategory, ordinality::integer, now()
  from unnest(p_template_ids) with ordinality as ordered(id, ordinality)
  on conflict (school_id, template_id) do update
    set category = excluded.category,
        subcategory = excluded.subcategory,
        display_order = excluded.display_order,
        updated_at = now();
end;
$$;

revoke all on function public.reorder_communication_templates_mvp(uuid, uuid[])
  from public, anon;
grant execute on function public.reorder_communication_templates_mvp(uuid, uuid[])
  to authenticated;

notify pgrst, 'reload schema';
