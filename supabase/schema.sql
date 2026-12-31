-- Workspace OFM — schéma de la base Supabase
-- À coller une seule fois dans Supabase : SQL Editor → New query → Run. Ensuite : npm run setup (comptes), puis
-- npm run sql -- supabase/modeles.sql (espace modèle).

create extension if not exists pgcrypto;

-- ---------- Équipe (règles communes, voir aussi roles.sql) ----------
-- Qui fait partie de l'équipe. Avant l'espace modèle, tout compte connecté voyait tout ; désormais, chaque règle passe
-- par is_team() : un compte modèle ne peut lire ni les appels, ni la bibliothèque, ni les profils, ni les dépenses.
create table if not exists public.team_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  member text not null unique
);

insert into public.team_members (user_id, member)
select id, split_part(email, '.', 1) from auth.users where email in ('quentin.ofm@example.com', 'logan.ofm@example.com')
on conflict do nothing;

create or replace function public.is_team() returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_members where user_id = auth.uid())
$$;

-- Qui parle : « quentin », « logan », ou rien pour un compte modèle
create or replace function public.team_member() returns text
  language sql stable security definer set search_path = '' as $$
  select member from public.team_members where user_id = auth.uid()
$$;

revoke all on function public.is_team(), public.team_member() from public, anon;
grant execute on function public.is_team(), public.team_member() to authenticated, service_role;

alter table public.team_members enable row level security;
drop policy if exists "equipe" on public.team_members;
create policy "equipe" on public.team_members for select to authenticated using ((select public.is_team()));

-- ---------- Tables ----------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null default 'gray',
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  number int not null,
  title text not null default '',
  date date not null default current_date,
  time text,
  duration_min int,
  type text not null default 'mentorat' check (type in ('mentorat', 'decouverte', 'questions', 'interne')),
  participants text[] not null default '{}',
  themes text[] not null default '{}',
  video_url text,
  summary jsonb,
  actions jsonb not null default '[]',
  transcript jsonb,
  status text not null default 'ready' check (status in ('ready', 'planned')),
  hue int not null default 222,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category_id uuid references public.categories (id) on delete set null,
  kind text not null default 'other',
  file_name text,
  size bigint,
  path text,
  url text,
  source text,
  call_id uuid references public.calls (id) on delete set null,
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists calls_date_idx on public.calls (date desc);
create index if not exists documents_category_idx on public.documents (category_id);

-- Mise à jour automatique de updated_at
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists calls_touch on public.calls;
create trigger calls_touch before update on public.calls
  for each row execute function public.touch_updated_at();

-- ---------- Sécurité : seuls les comptes connectés (Quentin et Logan) accèdent aux données ----------
alter table public.categories enable row level security;
alter table public.calls enable row level security;
alter table public.documents enable row level security;

drop policy if exists "equipe" on public.categories;
create policy "equipe" on public.categories for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));
drop policy if exists "equipe" on public.calls;
create policy "equipe" on public.calls for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));
drop policy if exists "equipe" on public.documents;
create policy "equipe" on public.documents for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- ---------- Temps réel : ce que l'un modifie apparaît chez l'autre ----------
do $$
begin
  begin alter publication supabase_realtime add table public.calls; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.documents; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.categories; exception when duplicate_object then null; end;
end $$;

-- ---------- Fichiers (PDF, transcriptions) : espace privé ----------
insert into storage.buckets (id, name, public)
values ('files', 'files', false)
on conflict (id) do nothing;

drop policy if exists "equipe lit" on storage.objects;
create policy "equipe lit" on storage.objects for select to authenticated using (bucket_id = 'files' and (select public.is_team()));
drop policy if exists "equipe ajoute" on storage.objects;
create policy "equipe ajoute" on storage.objects for insert to authenticated with check (bucket_id = 'files' and (select public.is_team()));
drop policy if exists "equipe modifie" on storage.objects;
create policy "equipe modifie" on storage.objects for update to authenticated using (bucket_id = 'files' and (select public.is_team()));
drop policy if exists "equipe supprime" on storage.objects;
create policy "equipe supprime" on storage.objects for delete to authenticated using (bucket_id = 'files' and (select public.is_team()));

-- ---------- Catégories de départ ----------
insert into public.categories (name, color, position)
select * from (values
  ('Chatting', 'pink', 0),
  ('Marketing & Trafic', 'blue', 1),
  ('Recrutement', 'green', 2),
  ('Onboarding', 'purple', 3),
  ('Juridique & Contrats', 'red', 4),
  ('Outils & Process', 'gray', 5),
  ('Finance', 'yellow', 6)
) as v(name, color, position)
where not exists (select 1 from public.categories);

-- ---------- Notes personnelles : chacun ne voit, ne modifie et ne supprime que les siennes ----------
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '',
  blocks jsonb not null default '[]',
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists notes_user_idx on public.notes (user_id, updated_at desc);

drop trigger if exists notes_touch on public.notes;
create trigger notes_touch before update on public.notes
  for each row execute function public.touch_updated_at();

alter table public.notes enable row level security;
drop policy if exists "mes notes" on public.notes;
create policy "mes notes" on public.notes for all to authenticated
  using (user_id = auth.uid() and (select public.is_team())) with check (user_id = auth.uid() and (select public.is_team()));

do $$
begin
  begin alter publication supabase_realtime add table public.notes; exception when duplicate_object then null; end;
end $$;

-- ---------- Outil de maintenance : exécuter du SQL avec la clé secrète (scripts/sql.mjs) ----------
-- Permet de faire évoluer la base (nouvelle table, nouvelle colonne…) depuis l'ordinateur de Quentin, sans ouvrir le
-- tableau de bord Supabase. Réservé à la clé secrète (rôle service_role) : ni les visiteurs ni les comptes connectés
-- du site ne peuvent l'appeler.
create or replace function public.exec_sql(sql text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  execute sql;
end $$;

revoke all on function public.exec_sql(text) from public, anon, authenticated;
grant execute on function public.exec_sql(text) to service_role;

-- ---------- Dépenses partagées (page Dépenses) : visibles et modifiables par toute l'équipe ----------
-- Une ligne = une dépense (kind 'expense') ou un remboursement (kind 'settlement').
-- paid_by a payé amount_cents pour les personnes de for_whom, à parts égales.
-- Un remboursement de Logan à Quentin : paid_by = 'logan', for_whom = {quentin}.
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'expense' check (kind in ('expense', 'settlement')),
  amount_cents int not null check (amount_cents > 0),
  label text,
  paid_by text not null,
  for_whom text[] not null default '{}',
  date date not null default current_date,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists expenses_date_idx on public.expenses (date desc, created_at desc);

drop trigger if exists expenses_touch on public.expenses;
create trigger expenses_touch before update on public.expenses
  for each row execute function public.touch_updated_at();

alter table public.expenses enable row level security;
drop policy if exists "equipe" on public.expenses;
create policy "equipe" on public.expenses for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

do $$
begin
  begin alter publication supabase_realtime add table public.expenses; exception when duplicate_object then null; end;
end $$;
-- Texte des documents de la bibliothèque (PDF page par page, Word, texte), pour que l'assistant puisse y chercher.
-- Rempli à l'ajout d'un document (site ou npm run documents) et par npm run textes pour ceux qui existaient déjà.
create table if not exists public.document_texts (
  document_id uuid primary key references public.documents (id) on delete cascade,
  pages text[] not null default '{}',
  extracted_at timestamptz not null default now()
);

alter table public.document_texts enable row level security;
drop policy if exists "equipe" on public.document_texts;
create policy "equipe" on public.document_texts for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

-- Conversations de l'assistant (historique façon ChatGPT) : chacun ne voit, ne modifie et ne supprime que les siennes.
-- exchanges = les questions et réponses (avec leurs sources), dans l'ordre. updated_at = dernière question posée
-- (mise par le site : renommer ou épingler ne fait pas remonter la conversation).
create table if not exists public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '',
  exchanges jsonb not null default '[]',
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assistant_conversations_user_idx on public.assistant_conversations (user_id, updated_at desc);

alter table public.assistant_conversations enable row level security;
drop policy if exists "mes conversations" on public.assistant_conversations;
create policy "mes conversations" on public.assistant_conversations for all to authenticated
  using (user_id = auth.uid() and (select public.is_team())) with check (user_id = auth.uid() and (select public.is_team()));

-- Profils (pistes Tinder), suivis par l'équipe : de la première discussion jusqu'à la signature.
-- stage : discussion (on parle sur Tinder) → ready (partante, à envoyer à Enzo) → sent (chez Enzo) → signed (notre modèle),
-- ou lost (sans suite). history = la date et l'auteur de chaque changement d'étape.
-- L'âge est facultatif mais jamais en dessous de 18 ans : la base refuse la fiche.
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  age int check (age between 18 and 99),
  city text,
  job text,
  insta text,
  experience text check (experience in ('never', 'before', 'current')),
  starred boolean not null default false,
  notes text not null default '',
  owner text,
  stage text not null default 'discussion' check (stage in ('discussion', 'ready', 'sent', 'signed', 'lost')),
  stage_at timestamptz not null default now(),
  history jsonb not null default '[]',
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists leads_stage_idx on public.leads (stage, stage_at desc);

drop trigger if exists leads_touch on public.leads;
create trigger leads_touch before update on public.leads
  for each row execute function public.touch_updated_at();

alter table public.leads enable row level security;
drop policy if exists "equipe" on public.leads;
create policy "equipe" on public.leads for all to authenticated using ((select public.is_team())) with check ((select public.is_team()));

do $$
begin
  begin alter publication supabase_realtime add table public.leads; exception when duplicate_object then null; end;
end $$;

-- Photo d'un profil : chemin du fichier dans l'espace privé « files » (leads/<id>/<date>.jpg, plus le visage recadré
-- dans <date>-visage.jpg). Les règles de cet espace n'ouvrent les fichiers qu'aux comptes de l'équipe.
alter table public.leads add column if not exists photo text;

-- Mettre une photo n'est pas relancer : la date de dernière nouvelle (updated_at, qui sert aux rappels) ne bouge pas.
drop trigger if exists leads_touch on public.leads;
create trigger leads_touch before update on public.leads
  for each row when (new.photo is not distinct from old.photo) execute function public.touch_updated_at();
