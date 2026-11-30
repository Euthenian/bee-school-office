-- Keep current and future Bee School email templates on one official signoff.
-- Historical communications and already queued deliveries are intentionally untouched.
create or replace function public.bee_email_signature_mvp()
returns text
language sql
immutable
as $$
  select E'━━━━━━━━━━━━━━━\nBee Language School\n公式サイト：https://beeschool.jp\nオンライン学習サイト：https://ai-eigo.com';
$$;

create or replace function public.normalize_bee_email_signature_mvp(p_body text)
returns text
language plpgsql
immutable
as $$
declare
  v_body text := rtrim(replace(coalesce(p_body, ''), E'\r', ''), E' \t\n');
  v_last_line text;
  v_signature text := public.bee_email_signature_mvp();
begin
  loop
    if right(v_body, length(v_signature)) = v_signature then
      v_body := rtrim(left(v_body, length(v_body) - length(v_signature)), E' \t\n');
      continue;
    end if;

    v_last_line := split_part(v_body, E'\n', array_length(string_to_array(v_body, E'\n'), 1));
    if lower(trim(v_last_line)) in ('bee school', 'bee language school')
      or regexp_replace(v_last_line, '[[:space:]]+', '', 'g') = '{{school_name}}' then
      v_body := rtrim(left(v_body, length(v_body) - length(v_last_line)), E' \t\n');
      continue;
    end if;
    exit;
  end loop;

  return v_body || case when v_body = '' then '' else E'\n\n' end || v_signature;
end;
$$;

create or replace function public.communication_template_official_signature_mvp()
returns trigger
language plpgsql
as $$
begin
  if new.channel = 'email' then
    new.body_template := public.normalize_bee_email_signature_mvp(new.body_template);
  end if;
  return new;
end;
$$;

drop trigger if exists communication_template_official_signature on public.communication_templates;
create trigger communication_template_official_signature
before insert or update of body_template on public.communication_templates
for each row execute function public.communication_template_official_signature_mvp();

update public.communication_templates
set body_template = body_template
where channel = 'email'
  and body_template is distinct from public.normalize_bee_email_signature_mvp(body_template);

create or replace function public.prepare_ai_eigo_student_invitation_email_mvp(p_invitation_id uuid)
returns table (
  recipient text,
  subject text,
  body text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_raw_token text;
  v_token_hash text;
  v_link text;
  v_expires_at timestamptz;
  v_body text;
  v_context jsonb;
  v_student_name text;
  v_school_name text;
  v_subject text;
  v_template public.communication_templates%rowtype;
  v_invitation public.ai_eigo_student_invitations%rowtype;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'Only the service role may prepare AI-EIGO invitation emails.';
  end if;

  select * into v_invitation
  from public.ai_eigo_student_invitations inv
  where inv.id = p_invitation_id
  for update;

  if not found then
    raise exception 'AI-EIGO invitation was not found.';
  end if;

  if v_invitation.status not in ('pending_send', 'send_failed') then
    raise exception 'AI-EIGO invitation is not pending email delivery.';
  end if;

  if v_invitation.revoked_at is not null or v_invitation.claimed_at is not null then
    raise exception 'AI-EIGO invitation is no longer active.';
  end if;

  if exists (
    select 1
    from public.ai_eigo_student_links link
    where link.student_id = v_invitation.student_id
  ) then
    update public.ai_eigo_student_invitations inv
    set status = 'revoked',
        token_hash = null,
        token_expires_at = null,
        revoked_at = v_now,
        updated_at = v_now
    where inv.id = v_invitation.id;

    raise exception 'Student is already linked to AI-EIGO.';
  end if;

  select trim(concat_ws(' ', nullif(st.first_name, ''), nullif(st.last_name, ''))),
         coalesce(s.name, 'Bee School')
    into v_student_name,
         v_school_name
  from public.students st
  join public.schools s on s.id = st.school_id
  where st.id = v_invitation.student_id
    and st.organization_id = v_invitation.organization_id
    and st.school_id = v_invitation.school_id;

  v_student_name = coalesce(nullif(v_student_name, ''), 'Bee School student');
  v_raw_token = rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  v_token_hash = encode(extensions.digest(v_raw_token, 'sha256'), 'hex');
  v_expires_at = v_now + interval '14 days';
  v_link = 'https://ai-eigo.com/invite/' || v_raw_token;

  select * into v_template
  from public.communication_templates ct
  where ct.template_key = 'ai_eigo_student_invitation'
    and ct.status = 'active';

  if not found then
    raise exception 'AI-EIGO invitation communication template is missing.';
  end if;

  v_context = jsonb_build_object(
    'student_name', v_student_name,
    'school_name', v_school_name,
    'invitation_link', v_link,
    'expires_at', to_char(v_expires_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD')
  );
  -- Fixed Japanese copy is independent of staff locale and editable template content.
  v_subject = '【Bee School】AI-EIGO Voice Check ご利用のご案内';
  v_body = array_to_string(ARRAY[
    'Bee Schoolの生徒・保護者の皆さまへ',
    '',
    'Bee Schoolに通う生徒の皆さまは、特典としてAI-EIGOの「Voice Check（発音チェック）」機能を無料でご利用いただけます。',
    '',
    '以下のボタンからAI-EIGOにアクセスし、ログインまたは新規登録をお願いいたします。',
    '',
    '[CTA: 利用を開始する]',
    '',
    'ボタンが開かない場合は、以下のURLをコピーしてブラウザに貼り付けてください。',
    '',
    v_link,
    '',
    'このご案内リンクはお送りした方専用です。他の方への転送はお控えください。',
    '',
    'このリンクは送信後14日間有効です。',
    '',
    public.bee_email_signature_mvp()
  ], E'\n');

  update public.ai_eigo_student_invitations inv
  set token_hash = v_token_hash,
      token_expires_at = v_expires_at,
      last_send_attempt_at = v_now,
      last_send_error = null,
      updated_at = v_now
  where inv.id = v_invitation.id;

  return query
  select
    v_invitation.recipient_email::text,
    v_subject,
    v_body;
end;
$$;

revoke all on function public.prepare_ai_eigo_student_invitation_email_mvp(uuid) from public, anon, authenticated;
grant execute on function public.prepare_ai_eigo_student_invitation_email_mvp(uuid) to service_role;

-- Internal operational emails also use the same signoff.
create or replace function public.queue_financial_document_notification_mvp(p_financial_document_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body text;
  v_document public.financial_documents%rowtype;
  v_queued integer := 0;
  v_recipient record;
  v_subject text;
begin
  select * into v_document
  from public.financial_documents fd
  where fd.id = p_financial_document_id;

  if not found then
    raise exception 'Financial document % was not found.', p_financial_document_id;
  end if;

  v_subject = '[Bee School Office] Financial doc to check';
  v_body = concat_ws(
    E'\n',
    'A financial document needs review.',
    '',
    'Title: ' || coalesce(v_document.title, v_document.subject, v_document.document_filename, 'Untitled document'),
    'Vendor/sender: ' || coalesce(v_document.vendor, v_document.sender, 'Not detected'),
    'Received: ' || coalesce(v_document.received_at::text, 'Not set'),
    'Financial document ID: ' || v_document.id::text
  );

  v_body := public.normalize_bee_email_signature_mvp(v_body);

  for v_recipient in
    select * from public.get_office_notification_recipients(v_document.organization_id, v_document.school_id)
  loop
    perform public.queue_office_notification_email(
      v_document.organization_id,
      v_document.school_id,
      v_recipient.email,
      'financial_document_to_check',
      v_subject,
      v_body,
      'financial_document:' || v_document.id::text || ':recipient:' || lower(v_recipient.email),
      v_document.id,
      null
    );
    v_queued = v_queued + 1;
  end loop;

  return v_queued;
end;
$$;

revoke all on function public.queue_financial_document_notification_mvp(uuid) from public, anon;
grant execute on function public.queue_financial_document_notification_mvp(uuid) to authenticated, service_role;

create or replace function public.queue_office_todo_notification_mvp(p_todo_item_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body text;
  v_queued integer := 0;
  v_recipient record;
  v_subject text;
  v_todo public.office_todo_items%rowtype;
begin
  select * into v_todo
  from public.office_todo_items oti
  where oti.id = p_todo_item_id;

  if not found then
    raise exception 'To Do item % was not found.', p_todo_item_id;
  end if;

  v_subject = '[Bee School Office] New To Do item';
  v_body = concat_ws(
    E'\n',
    'A new To Do item was created.',
    '',
    'Title: ' || v_todo.title,
    'Due date: ' || coalesce(v_todo.due_date::text, 'Not set'),
    'Source: ' || coalesce(v_todo.source_type, 'manual'),
    'To Do ID: ' || v_todo.id::text
  );

  v_body := public.normalize_bee_email_signature_mvp(v_body);

  for v_recipient in
    select * from public.get_office_notification_recipients(v_todo.organization_id, v_todo.school_id)
  loop
    perform public.queue_office_notification_email(
      v_todo.organization_id,
      v_todo.school_id,
      v_recipient.email,
      'office_todo_created',
      v_subject,
      v_body,
      'office_todo:' || v_todo.id::text || ':recipient:' || lower(v_recipient.email),
      null,
      v_todo.id
    );
    v_queued = v_queued + 1;
  end loop;

  return v_queued;
end;
$$;

revoke all on function public.queue_office_todo_notification_mvp(uuid) from public, anon;
grant execute on function public.queue_office_todo_notification_mvp(uuid) to authenticated, service_role;
