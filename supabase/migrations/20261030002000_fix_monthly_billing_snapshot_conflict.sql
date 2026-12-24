-- create_student_monthly_billing_snapshots_mvp returns a column named billing_month,
-- so PL/pgSQL could not tell "on conflict (student_id, billing_month)" apart from that
-- output variable and every call failed with "column reference billing_month is
-- ambiguous". Name the existing unique constraint instead. Everything else is the
-- production definition unchanged; create or replace keeps the owner and grants.
-- Requires 20261030001000_grant_monthly_billing_month_start.sql (the function calls
-- get_monthly_billing_month_start). Apply manually (do not use supabase db push).
CREATE OR REPLACE FUNCTION public.create_student_monthly_billing_snapshots_mvp(p_organization_id uuid, p_school_id uuid DEFAULT NULL::uuid, p_billing_month date DEFAULT CURRENT_DATE)
 RETURNS TABLE(billing_month date, inserted_count integer, existing_count integer, zero_amount_count integer, upcoming_billing_change_count integer)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_inserted_count integer := 0;
  v_month_start date := public.get_monthly_billing_month_start(p_billing_month);
  v_upcoming_count integer := 0;
  v_zero_count integer := 0;
begin
  if p_organization_id is null then
    raise exception 'Organization is required.';
  end if;

  if not public.can_manage_student_billing_org(p_organization_id) then
    raise exception 'You do not have permission to manage billing for this organization.';
  end if;

  with latest_profiles as (
    select distinct on (sbp.student_id)
      sbp.*
    from public.student_billing_profiles sbp
    where sbp.organization_id = p_organization_id
      and (p_school_id is null or sbp.school_id = p_school_id)
    order by sbp.student_id, sbp.updated_at desc, sbp.created_at desc
  ),
  candidates as (
    select
      st.organization_id,
      st.school_id,
      st.id as student_id,
      lp.id as source_billing_profile_id,
      lp.monthly_fee_yen,
      lp.billing_start_date,
      lp.billing_end_date,
      coalesce(lp.currency, 'JPY'::char(3)) as currency,
      case
        when lp.billing_end_date is not null and lp.billing_end_date < v_month_start then 0::numeric
        else coalesce(lp.monthly_fee_yen, 0)::numeric
      end as snapshot_amount
    from public.students st
    left join latest_profiles lp on lp.student_id = st.id
      and lp.organization_id = st.organization_id
      and lp.school_id = st.school_id
    where st.organization_id = p_organization_id
      and (p_school_id is null or st.school_id = p_school_id)
      and (
        lp.id is not null
        or st.status in ('active', 'pending', 'paused')
      )
      and (lp.billing_start_date is null or lp.billing_start_date < (v_month_start + interval '1 month')::date)
  ),
  inserted as (
    insert into public.student_monthly_billing_snapshots (
      organization_id,
      school_id,
      student_id,
      billing_month,
      source_billing_profile_id,
      default_monthly_fee_yen,
      billing_start_date,
      billing_end_date,
      base_amount,
      final_amount,
      refund_amount,
      currency,
      created_by,
      updated_by
    )
    select
      c.organization_id,
      c.school_id,
      c.student_id,
      v_month_start,
      c.source_billing_profile_id,
      c.monthly_fee_yen,
      c.billing_start_date,
      c.billing_end_date,
      c.snapshot_amount,
      c.snapshot_amount,
      0,
      c.currency,
      (select auth.uid()),
      (select auth.uid())
    from candidates c
    on conflict on constraint student_monthly_billing_snapshots_student_id_billing_month_key do nothing
    returning id, final_amount
  )
  select count(*)::integer, count(*) filter (where final_amount = 0)::integer
  into v_inserted_count, v_zero_count
  from inserted;

  select count(*)::integer into v_upcoming_count
  from public.get_student_monthly_billing_stop_alerts_mvp(p_organization_id, p_school_id, v_month_start);

  return query
  select
    v_month_start,
    v_inserted_count,
    (
      select count(*)::integer
      from public.student_monthly_billing_snapshots smbs
      where smbs.organization_id = p_organization_id
        and (p_school_id is null or smbs.school_id = p_school_id)
        and smbs.billing_month = v_month_start
    ) - v_inserted_count,
    v_zero_count,
    v_upcoming_count;
end;
$function$;
