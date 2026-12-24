-- The monthly billing RPCs run as the caller (security invoker) and call this
-- helper, but 20260917001000 revoked it from authenticated, so every signed-in
-- user got "permission denied for function get_monthly_billing_month_start".
-- The helper only truncates a date to its month and reads no tables, so granting
-- it to authenticated exposes no data; RLS on the callers is unchanged.
-- Apply manually (do not use supabase db push).
grant execute on function public.get_monthly_billing_month_start(date) to authenticated;
