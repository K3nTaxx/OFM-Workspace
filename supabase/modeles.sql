-- L'espace modèle : ce que l'équipe gère pour chaque modèle, et ce que la modèle voit et fait depuis son propre accès.
-- À passer après roles.sql (is_team). Chaque règle ci-dessous est appliquée par la base, pas seulement par le site :
--   · une modèle ne voit que sa ligne et ses fichiers ;
--   · elle seule écrit ses limites, et une demande de contenu qu'elle refuse ne peut pas être créée ;
--   · aucun contenu n'entre tant que l'équipe n'a pas vérifié sa majorité ;
--   · elle peut retirer un contenu à tout moment.

-- ---------- Tables ----------
create table if not exists public.models (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  owner text,
  agency_pct numeric(5, 2) check (agency_pct between 0 and 100),
  signed_on date,
  adult_checked_at timestamptz,
  adult_checked_by text,
  created_at timestamptz not null default now()
);

-- Réservé à l'équipe : l'accès de la modèle, les notes internes, la liste d'arrivée. Elle n'y a jamais accès.
-- code = le code provisoire, effacé dès qu'elle a choisi son mot de passe (que personne d'autre ne connaît).
create table if not exists public.model_private (
  model_id uuid primary key references public.models (id) on delete cascade,
  lead_id uuid unique references public.leads (id) on delete set null,
  user_id uuid unique references auth.users (id) on delete set null,
  login text unique,
  code text,
  code_expires_at timestamptz,
  activated_at timestamptz,
  blocked_at timestamptz,
  last_seen_at timestamptz,
  notes text not null default '',
  steps jsonb not null default '{}'
);

create table if not exists public.model_limits (
  model_id uuid not null references public.models (id) on delete cascade,
  key text not null check (length(key) between 1 and 40),
  value text not null check (value in ('yes', 'talk', 'no')),
  previous text,
  note text check (length(note) <= 500),
  updated_at timestamptz not null default now(),
  primary key (model_id, key)
);

create table if not exists public.model_tasks (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references public.models (id) on delete cascade,
  kind text not null default 'todo' check (kind in ('content', 'todo', 'event')),
  title text not null check (length(trim(title)) between 1 and 200),
  details text check (length(details) <= 4000),
  limit_key text,
  due date,
  time text check (time ~ '^\d{2}:\d{2}$'),
  status text not null default 'open' check (status in ('open', 'done', 'declined')),
  answer text check (length(answer) <= 1000),
  answered_at timestamptz,
  created_by text not null,
  created_at timestamptz not null default now()
);

-- status d'un contenu : new (elle vient de l'envoyer) · ask (l'équipe lui demande son accord) · ok (validé) ·
-- redo (à refaire) · published (publié) · withdrawn (elle l'a retiré : le fichier est effacé, la ligne reste pour
-- qu'on l'enlève aussi des plateformes).
create table if not exists public.model_files (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references public.models (id) on delete cascade,
  task_id uuid references public.model_tasks (id) on delete set null,
  purpose text not null default 'content' check (purpose in ('content', 'document')),
  doc_type text check (doc_type in ('identity', 'contract', 'other')),
  kind text not null default 'file' check (kind in ('photo', 'video', 'file')),
  name text not null,
  mime text,
  size bigint not null default 0,
  parts int not null default 1 check (parts between 1 and 200),
  path text,
  thumb text,
  width int,
  height int,
  seconds numeric,
  note text check (length(note) <= 1000),
  status text not null default 'new' check (status in ('new', 'ask', 'ok', 'redo', 'published', 'withdrawn')),
  feedback text check (length(feedback) <= 1000),
  was_published boolean not null default false,
  answered_at timestamptz,
  seen_at timestamptz,
  added_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.model_messages (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references public.models (id) on delete cascade,
  author text not null,
  body text not null check (length(trim(body)) between 1 and 4000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Relevé d'un mois : net_cents = ce qu'elle a touché après la commission de la plateforme.
create table if not exists public.model_payments (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references public.models (id) on delete cascade,
  month date not null,
  platform text not null default 'OnlyFans',
  net_cents bigint not null check (net_cents >= 0),
  agency_pct numeric(5, 2) not null check (agency_pct between 0 and 100),
  settled_on date,
  note text check (length(note) <= 500),
  created_by text,
  created_at timestamptz not null default now(),
  unique (model_id, month, platform)
);

create index if not exists model_tasks_model_idx on public.model_tasks (model_id, status, due);
create index if not exists model_files_model_idx on public.model_files (model_id, created_at desc);
create index if not exists model_messages_model_idx on public.model_messages (model_id, created_at);

-- Réglages : place que les fichiers des modèles ne doivent pas dépasser (offre gratuite de Supabase : 1 Go en tout ;
-- au-delà, c'est tout le logiciel qui serait bloqué).
create table if not exists public.app_settings (key text primary key, value jsonb not null);
insert into public.app_settings (key, value) values ('storage_limit_mb', '1000') on conflict do nothing;

-- ---------- Qui est la modèle connectée ----------
-- Rien tant qu'elle n'a pas choisi son mot de passe, ni si son accès est coupé.
create or replace function public.my_model() returns uuid
  language sql stable security definer set search_path = '' as $$
  select model_id from public.model_private
  where user_id = auth.uid() and activated_at is not null and blocked_at is null
$$;

create or replace function public.my_model_is_adult() returns boolean
  language sql stable security definer set search_path = '' as $$
  select coalesce((select adult_checked_at is not null from public.models where id = public.my_model()), false)
$$;

create or replace function public.model_is_adult(p_model text) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.models where id::text = p_model and adult_checked_at is not null)
$$;

create or replace function public.storage_use() returns jsonb
  language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'used', coalesce((select sum((metadata ->> 'size')::bigint) from storage.objects), 0),
    'limit', (select (value #>> '{}')::bigint * 1048576 from public.app_settings where key = 'storage_limit_mb'))
  where public.is_team() or public.my_model() is not null
$$;

-- On garde 5 % de marge pour la bibliothèque et les photos de profil
create or replace function public.storage_has_room() returns boolean
  language sql stable security definer set search_path = '' as $$
  select coalesce((select sum((metadata ->> 'size')::bigint) from storage.objects), 0)
    < (select (value #>> '{}')::bigint * 1048576 * 0.95 from public.app_settings where key = 'storage_limit_mb')
$$;

-- ---------- Accès : créé, renouvelé, coupé ou supprimé par la base ----------
create or replace function public.model_secret_code() returns text
  language sql volatile set search_path = '' as $$
  -- 10 caractères tirés au hasard, sans ceux qui se confondent (0/O, 1/I/L)
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + get_byte(b, i) % 31, 1) || case when i = 4 then '-' else '' end, '' order by i)
  from (select extensions.gen_random_bytes(10) as b) r, generate_series(0, 9) i
$$;

create or replace function public.model_open(p_lead uuid, p_name text, p_owner text) returns uuid
  language plpgsql security definer set search_path = '' as $$
declare
  v_model uuid;
  v_user uuid := gen_random_uuid();
  v_name text := left(trim(p_name), 60);
  v_base text;
  v_login text;
  v_code text := public.model_secret_code();
begin
  if p_lead is not null then
    select model_id into v_model from public.model_private where lead_id = p_lead;
    if v_model is not null then return v_model; end if;
  end if;

  v_base := left(regexp_replace(lower(translate(split_part(v_name, ' ', 1), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ', 'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY')), '[^a-z0-9]', '', 'g'), 16);
  if v_base = '' then v_base := 'espace'; end if;
  loop
    v_login := v_base || '-' || lpad((('x' || encode(extensions.gen_random_bytes(3), 'hex'))::bit(24)::int % 10000)::text, 4, '0');
    exit when not exists (select 1 from auth.users where email = v_login || '@espace.invalid');
  end loop;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', v_login || '@espace.invalid',
    extensions.crypt(v_code, extensions.gen_salt('bf', 10)), now(), '{"provider":"email","providers":["email"],"kind":"model"}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_user, v_user::text, 'email', jsonb_build_object('sub', v_user::text, 'email', v_login || '@espace.invalid', 'email_verified', true), now(), now(), now());

  insert into public.models (name, owner, signed_on) values (v_name, p_owner, null) returning id into v_model;
  insert into public.model_private (model_id, lead_id, user_id, login, code, code_expires_at)
  values (v_model, p_lead, v_user, v_login, v_code, now() + interval '14 days');
  return v_model;
end $$;

-- Passer un profil dans « Nos modèles » ouvre son espace, d'où que ça vienne (tableau, fiche, menu)
create or replace function public.lead_signed() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform public.model_open(new.id, new.name, new.owner);
  return null;
end $$;
drop trigger if exists lead_signed on public.leads;
create trigger lead_signed after insert or update of stage on public.leads
  for each row when (new.stage = 'signed') execute function public.lead_signed();

create or replace function public.model_create(p_name text, p_lead uuid default null) returns uuid
  language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_team() then raise exception 'Réservé à l''équipe' using errcode = '42501'; end if;
  return public.model_open(p_lead, p_name, public.team_member());
end $$;

-- Nouveau code : l'ancien mot de passe ne marche plus et ses appareils sont déconnectés
create or replace function public.model_new_code(p_model uuid) returns text
  language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_code text := public.model_secret_code();
begin
  if not public.is_team() then raise exception 'Réservé à l''équipe' using errcode = '42501'; end if;
  select user_id into v_user from public.model_private where model_id = p_model;
  if v_user is null then raise exception 'Accès introuvable'; end if;
  update auth.users set encrypted_password = extensions.crypt(v_code, extensions.gen_salt('bf', 10)), banned_until = null, updated_at = now() where id = v_user;
  delete from auth.sessions where user_id = v_user;
  update public.model_private set code = v_code, code_expires_at = now() + interval '14 days', activated_at = null, blocked_at = null where model_id = p_model;
  return v_code;
end $$;

create or replace function public.model_block(p_model uuid, p_blocked boolean) returns void
  language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not public.is_team() then raise exception 'Réservé à l''équipe' using errcode = '42501'; end if;
  update public.model_private set blocked_at = case when p_blocked then now() end where model_id = p_model returning user_id into v_user;
  update auth.users set banned_until = case when p_blocked then now() + interval '100 years' end where id = v_user;
  if p_blocked then delete from auth.sessions where user_id = v_user; end if;
end $$;

-- Ses fichiers sont effacés avant, par le site (l'espace de fichiers ne se vide pas en SQL)
create or replace function public.model_delete(p_model uuid) returns void
  language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not public.is_team() then raise exception 'Réservé à l''équipe' using errcode = '42501'; end if;
  if exists (select 1 from storage.objects where bucket_id = 'models' and name like p_model::text || '/%') then
    raise exception 'Il reste des fichiers à effacer';
  end if;
  select user_id into v_user from public.model_private where model_id = p_model;
  delete from public.models where id = p_model;
  delete from auth.users where id = v_user;
end $$;

-- ---------- Ce que la modèle peut demander à la base ----------
-- Où elle en est : setup (choisir son mot de passe), ready, expired (code trop vieux), blocked. Rien pour l'équipe.
create or replace function public.model_me() returns jsonb
  language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('model_id', m.id, 'name', m.name, 'login', p.login, 'state',
    case when p.blocked_at is not null then 'blocked'
         when p.activated_at is not null then 'ready'
         when p.code_expires_at < now() then 'expired'
         else 'setup' end)
  from public.model_private p join public.models m on m.id = p.model_id where p.user_id = auth.uid()
$$;

-- Après avoir choisi son mot de passe : son espace s'ouvre et le code provisoire disparaît
create or replace function public.model_activate() returns void
  language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  select p.model_id, p.code, p.code_expires_at, p.activated_at, p.blocked_at, u.encrypted_password as hash into v
  from public.model_private p join auth.users u on u.id = p.user_id where p.user_id = auth.uid();
  if v.model_id is null or v.blocked_at is not null then raise exception 'Accès introuvable' using errcode = '42501'; end if;
  if v.activated_at is not null then return; end if;
  if v.code_expires_at < now() then raise exception 'Code expiré'; end if;
  if v.hash = extensions.crypt(v.code, v.hash) then raise exception 'Choisis ton propre mot de passe'; end if;
  update public.model_private set activated_at = now(), last_seen_at = now(), code = null, code_expires_at = null where model_id = v.model_id;
end $$;

create or replace function public.model_seen() returns void
  language sql security definer set search_path = '' as $$
  update public.model_private set last_seen_at = now() where model_id = public.my_model()
$$;

create or replace function public.model_answer_task(p_task uuid, p_status text, p_answer text default null) returns void
  language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('open', 'done', 'declined') then raise exception 'Réponse inconnue'; end if;
  update public.model_tasks set status = p_status, answer = nullif(trim(p_answer), ''), answered_at = case when p_status = 'open' then null else now() end
  where id = p_task and model_id = public.my_model();
  if not found then raise exception 'Demande introuvable' using errcode = '42501'; end if;
end $$;

-- Son accord (ou non) sur un contenu que l'équipe veut publier : daté, et elle peut changer d'avis en le retirant
create or replace function public.model_answer_file(p_file uuid, p_ok boolean, p_comment text default null) returns void
  language plpgsql security definer set search_path = '' as $$
begin
  update public.model_files set status = case when p_ok then 'ok' else 'redo' end, feedback = nullif(trim(p_comment), ''), answered_at = now(), seen_at = null
  where id = p_file and model_id = public.my_model() and status = 'ask';
  if not found then raise exception 'Contenu introuvable' using errcode = '42501'; end if;
end $$;

-- Retirer un contenu. Jamais utilisé : la ligne disparaît. Déjà validé ou publié : la ligne reste, sans le fichier.
create or replace function public.model_withdraw(p_file uuid) returns void
  language plpgsql security definer set search_path = '' as $$
declare v public.model_files;
begin
  select * into v from public.model_files where id = p_file and model_id = public.my_model() and purpose = 'content';
  if v.id is null then raise exception 'Contenu introuvable' using errcode = '42501'; end if;
  if v.status in ('new', 'redo') and v.added_by = 'model' then
    delete from public.model_files where id = p_file;
  else
    update public.model_files set was_published = (v.status = 'published' or v.was_published), status = 'withdrawn', path = null, thumb = null, size = 0, answered_at = now(), seen_at = null where id = p_file;
  end if;
end $$;

create or replace function public.model_read_messages() returns void
  language sql security definer set search_path = '' as $$
  update public.model_messages set read_at = now() where model_id = public.my_model() and author <> 'model' and read_at is null
$$;

-- ---------- Garde-fous ----------
-- Ses limites : l'ancienne réponse et la date sont gardées à chaque changement
create or replace function public.model_limit_changed() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.value is distinct from old.value then new.previous := old.value; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists model_limit_changed on public.model_limits;
create trigger model_limit_changed before insert or update on public.model_limits for each row execute function public.model_limit_changed();

-- On ne peut pas lui demander un contenu qu'elle refuse
create or replace function public.model_task_allowed() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'content' and new.limit_key is not null
     and exists (select 1 from public.model_limits where model_id = new.model_id and key = new.limit_key and value = 'no') then
    raise exception 'Elle refuse ce type de contenu';
  end if;
  return new;
end $$;
drop trigger if exists model_task_allowed on public.model_tasks;
create trigger model_task_allowed before insert or update of kind, limit_key on public.model_tasks for each row execute function public.model_task_allowed();

-- Contenus : jamais avant la vérification de majorité, et l'équipe ne peut pas valider à sa place ce qu'elle lui soumet
create or replace function public.model_file_allowed() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.purpose <> 'content' then return new; end if;
  if tg_op = 'INSERT' then
    if not public.model_is_adult(new.model_id::text) then raise exception 'Majorité pas encore vérifiée'; end if;
    if public.is_team() then
      new.status := 'ask';
      new.answered_at := null;
      new.was_published := false;
    end if;
  elsif public.is_team() then
    new.answered_at := old.answered_at;
    new.added_by := old.added_by;
    if old.status = 'withdrawn' then new.status := 'withdrawn'; end if;
    if old.added_by <> 'model' and new.status in ('ok', 'published') and old.status not in ('ok', 'published') then
      raise exception 'Elle doit d''abord donner son accord';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists model_file_allowed on public.model_files;
create trigger model_file_allowed before insert or update on public.model_files for each row execute function public.model_file_allowed();

-- ---------- Droits ----------
grant select, insert, update, delete on public.models, public.model_private, public.model_limits, public.model_tasks, public.model_files,
  public.model_messages, public.model_payments, public.app_settings to authenticated, service_role;
do $$
declare t text;
begin
  foreach t in array array['models', 'model_private', 'model_limits', 'model_tasks', 'model_files', 'model_messages', 'model_payments', 'app_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
  foreach t in array array['model_tasks', 'model_files', 'model_payments'] loop
    execute format('drop policy if exists "equipe" on public.%I', t);
    execute format('create policy "equipe" on public.%I for all to authenticated using ((select public.is_team())) with check ((select public.is_team()))', t);
  end loop;
  foreach t in array array['model_limits', 'model_tasks', 'model_files', 'model_messages', 'model_payments'] loop
    execute format('drop policy if exists "modele lit" on public.%I', t);
    execute format('create policy "modele lit" on public.%I for select to authenticated using (model_id = (select public.my_model()))', t);
  end loop;
end $$;

-- L'équipe modifie la fiche ; elle est créée et supprimée par les fonctions ci-dessus
revoke insert, delete on public.models from authenticated;
drop policy if exists "equipe lit" on public.models;
create policy "equipe lit" on public.models for select to authenticated using ((select public.is_team()) or id = (select public.my_model()));
drop policy if exists "equipe modifie" on public.models;
create policy "equipe modifie" on public.models for update to authenticated using ((select public.is_team())) with check ((select public.is_team()));

revoke insert, update, delete on public.model_private from authenticated;
grant update (notes, steps) on public.model_private to authenticated;
drop policy if exists "equipe lit" on public.model_private;
create policy "equipe lit" on public.model_private for select to authenticated using ((select public.is_team()));
drop policy if exists "equipe modifie" on public.model_private;
create policy "equipe modifie" on public.model_private for update to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- Ses limites : l'équipe les lit, elle seule les écrit
drop policy if exists "equipe lit" on public.model_limits;
create policy "equipe lit" on public.model_limits for select to authenticated using ((select public.is_team()));
drop policy if exists "modele ecrit" on public.model_limits;
create policy "modele ecrit" on public.model_limits for insert to authenticated with check (model_id = (select public.my_model()));
drop policy if exists "modele change" on public.model_limits;
create policy "modele change" on public.model_limits for update to authenticated using (model_id = (select public.my_model())) with check (model_id = (select public.my_model()));

-- Elle peut proposer un créneau
drop policy if exists "modele propose" on public.model_tasks;
create policy "modele propose" on public.model_tasks for insert to authenticated
  with check (model_id = (select public.my_model()) and created_by = 'model' and kind = 'event' and status = 'open');
drop policy if exists "modele annule" on public.model_tasks;
create policy "modele annule" on public.model_tasks for delete to authenticated using (model_id = (select public.my_model()) and created_by = 'model');

drop policy if exists "modele envoie" on public.model_files;
create policy "modele envoie" on public.model_files for insert to authenticated
  with check (model_id = (select public.my_model()) and added_by = 'model' and status = 'new' and path like model_id::text || '/%' and not was_published
    and ((purpose = 'document' and doc_type is not null) or (purpose = 'content' and (select public.my_model_is_adult()))));
drop policy if exists "modele efface" on public.model_files;
create policy "modele efface" on public.model_files for delete to authenticated
  using (model_id = (select public.my_model()) and added_by = 'model' and purpose = 'document');

-- Messages : chacun signe de son nom, personne ne réécrit ni n'efface
revoke update, delete on public.model_messages from authenticated;
grant update (read_at) on public.model_messages to authenticated;
drop policy if exists "equipe lit" on public.model_messages;
create policy "equipe lit" on public.model_messages for select to authenticated using ((select public.is_team()));
drop policy if exists "equipe ecrit" on public.model_messages;
create policy "equipe ecrit" on public.model_messages for insert to authenticated with check (author = (select public.team_member()));
drop policy if exists "equipe a lu" on public.model_messages;
create policy "equipe a lu" on public.model_messages for update to authenticated using ((select public.is_team())) with check ((select public.is_team()));
drop policy if exists "modele ecrit" on public.model_messages;
create policy "modele ecrit" on public.model_messages for insert to authenticated with check (author = 'model' and model_id = (select public.my_model()));

revoke insert, update, delete on public.app_settings from authenticated;
drop policy if exists "equipe lit" on public.app_settings;
create policy "equipe lit" on public.app_settings for select to authenticated using ((select public.is_team()));

revoke all on function public.model_secret_code(), public.model_open(uuid, text, text), public.lead_signed(), public.my_model(), public.my_model_is_adult(),
  public.storage_use(), public.storage_has_room(), public.model_create(text, uuid), public.model_new_code(uuid), public.model_block(uuid, boolean),
  public.model_delete(uuid), public.model_me(), public.model_activate(), public.model_seen(), public.model_answer_task(uuid, text, text),
  public.model_answer_file(uuid, boolean, text), public.model_withdraw(uuid), public.model_read_messages(), public.model_task_allowed(), public.model_limit_changed(),
  public.model_file_allowed(), public.model_is_adult(text)
  from public, anon, authenticated;
grant execute on function public.my_model(), public.my_model_is_adult(), public.model_is_adult(text), public.storage_use(), public.storage_has_room(), public.model_create(text, uuid),
  public.model_new_code(uuid), public.model_block(uuid, boolean), public.model_delete(uuid), public.model_me(), public.model_activate(), public.model_seen(),
  public.model_answer_task(uuid, text, text), public.model_answer_file(uuid, boolean, text), public.model_withdraw(uuid), public.model_read_messages() to authenticated;

-- ---------- Fichiers : espace privé, un dossier par modèle ----------
--   <modèle>/contenus/<fichier>/…   photos et vidéos (les siennes, et celles que l'équipe soumet à son accord)
--   <modèle>/documents/<fichier>/…  ce qu'elle envoie (pièce d'identité…)
--   <modèle>/agence/<fichier>/…     ce que l'équipe dépose (contrat…) : elle les lit, sans pouvoir les effacer
insert into storage.buckets (id, name, public) values ('models', 'models', false) on conflict (id) do nothing;

drop policy if exists "modeles : equipe lit" on storage.objects;
create policy "modeles : equipe lit" on storage.objects for select to authenticated using (bucket_id = 'models' and (select public.is_team()));
drop policy if exists "modeles : equipe ajoute" on storage.objects;
create policy "modeles : equipe ajoute" on storage.objects for insert to authenticated
  with check (bucket_id = 'models' and (select public.is_team()) and (select public.storage_has_room())
    and ((storage.foldername(name))[2] = 'agence' or ((storage.foldername(name))[2] = 'contenus' and public.model_is_adult((storage.foldername(name))[1]))));
drop policy if exists "modeles : equipe supprime" on storage.objects;
create policy "modeles : equipe supprime" on storage.objects for delete to authenticated using (bucket_id = 'models' and (select public.is_team()));

drop policy if exists "modeles : elle lit" on storage.objects;
create policy "modeles : elle lit" on storage.objects for select to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = (select public.my_model())::text);
drop policy if exists "modeles : elle ajoute" on storage.objects;
create policy "modeles : elle ajoute" on storage.objects for insert to authenticated
  with check (bucket_id = 'models' and (storage.foldername(name))[1] = (select public.my_model())::text and (select public.storage_has_room())
    and ((storage.foldername(name))[2] = 'documents' or ((storage.foldername(name))[2] = 'contenus' and (select public.my_model_is_adult()))));
drop policy if exists "modeles : elle retire" on storage.objects;
create policy "modeles : elle retire" on storage.objects for delete to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = (select public.my_model())::text and (storage.foldername(name))[2] in ('contenus', 'documents'));

-- ---------- Temps réel ----------
do $$
declare t text;
begin
  foreach t in array array['models', 'model_private', 'model_limits', 'model_tasks', 'model_files', 'model_messages', 'model_payments'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t); exception when duplicate_object then null; end;
  end loop;
end $$;
