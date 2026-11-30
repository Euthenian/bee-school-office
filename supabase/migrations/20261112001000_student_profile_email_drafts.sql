-- Student Profile only: bind an approved, editable email preview to one queued send.
-- Communication Center and automated template workflows keep their existing RPCs.
create table if not exists public.student_profile_email_previews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  school_id uuid not null,
  student_id uuid not null,
  template_key text not null references public.communication_templates (template_key) on delete restrict,
  previewed_by uuid not null,
  recipient text not null,
  subject text not null,
  body text not null,
  communication_type text not null,
  created_at timestamptz not null default now(),
  queued_communication_id uuid unique references public.communications (id) on delete restrict,
  constraint student_profile_email_previews_student_tenant_fkey
    foreign key (student_id, organization_id, school_id)
    references public.students (id, organization_id, school_id) on delete cascade
);

create index if not exists student_profile_email_previews_created_at_idx
  on public.student_profile_email_previews (created_at);

alter table public.student_profile_email_previews enable row level security;
revoke all on public.student_profile_email_previews from public, anon, authenticated;

create or replace function public.preview_student_profile_email_mvp(
  p_template_key text,
  p_student_id uuid,
  p_subject text,
  p_body text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_message jsonb;
  v_subject text := btrim(p_subject);
  v_body text := btrim(p_body);
  v_preview_id uuid;
begin
  if p_template_key = 'student_departure_confirmation' then
    raise exception 'Departure confirmation email is sent only by Confirm Departure.';
  end if;
  if nullif(v_subject, '') is null or nullif(v_body, '') is null then
    raise exception 'Subject and message body are required.';
  end if;
  if length(v_subject) > 500 or length(v_body) > 100000 then
    raise exception 'Subject or message body is too long.';
  end if;

  -- Reuse the existing school permission, active-template validation, and
  -- deterministic primary-email selection. No browser-supplied recipient is used.
  v_message := public.resolve_student_email_template_mvp(p_template_key, p_student_id);

  insert into public.student_profile_email_previews (
    organization_id, school_id, student_id, template_key, previewed_by,
    recipient, subject, body, communication_type
  ) values (
    (v_message->>'organization_id')::uuid, (v_message->>'school_id')::uuid,
    p_student_id, p_template_key, auth.uid(),
    v_message->>'recipient', v_subject, v_body, v_message->>'communication_type'
  ) returning id into v_preview_id;

  return jsonb_build_object(
    'preview_id', v_preview_id,
    'recipient', v_message->>'recipient',
    'subject', v_subject, 'body', v_body
  );
end;
$$;

revoke all on function public.preview_student_profile_email_mvp(text, uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.preview_student_profile_email_mvp(text, uuid, text, text)
  to authenticated;

create or replace function public.send_student_profile_email_mvp(p_preview_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_preview public.student_profile_email_previews%rowtype;
  v_message jsonb;
  v_communication_id uuid;
begin
  -- The row lock serializes double clicks and retries of the same preview ID.
  select * into v_preview from public.student_profile_email_previews
  where id = p_preview_id for update;
  if not found or auth.uid() is null or v_preview.previewed_by <> auth.uid() then
    raise exception 'Email preview not found or permission denied.';
  end if;
  if not public.can_manage_school(v_preview.school_id) then
    raise exception 'Student not found or permission denied.';
  end if;
  if v_preview.queued_communication_id is not null then
    return v_preview.queued_communication_id;
  end if;
  if v_preview.created_at < now() - interval '30 minutes' then
    raise exception 'Email preview expired. Preview the message again.';
  end if;

  v_message := public.resolve_student_email_template_mvp(
    v_preview.template_key, v_preview.student_id
  );
  if (v_message->>'recipient') is distinct from v_preview.recipient
    or (v_message->>'school_id')::uuid is distinct from v_preview.school_id
    or (v_message->>'organization_id')::uuid is distinct from v_preview.organization_id then
    raise exception 'Recipient changed since preview. Preview the message again.';
  end if;

  -- The existing queue creates the communication and Resend action in this
  -- transaction. A failure rolls back both that insert and the preview update.
  v_communication_id := public.queue_communication_mvp(
    v_preview.organization_id, v_preview.school_id,
    v_preview.student_id, null, null,
    v_preview.communication_type, 'email'::public.communication_channel,
    v_preview.recipient, v_preview.subject, v_preview.body, v_preview.template_key
  );
  update public.student_profile_email_previews
  set queued_communication_id = v_communication_id
  where id = v_preview.id;
  return v_communication_id;
end;
$$;

revoke all on function public.send_student_profile_email_mvp(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.send_student_profile_email_mvp(uuid) to authenticated;

notify pgrst, 'reload schema';
