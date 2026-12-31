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

do $$
declare t text;
begin
  foreach t in array array['categories', 'calls', 'documents', 'expenses', 'document_texts', 'leads'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists "equipe" on public.%I', t);
    execute format('create policy "equipe" on public.%I for all to authenticated using ((select public.is_team())) with check ((select public.is_team()))', t);
  end loop;

  if to_regclass('public.notes') is not null then
    drop policy if exists "mes notes" on public.notes;
    create policy "mes notes" on public.notes for all to authenticated
      using (user_id = auth.uid() and (select public.is_team())) with check (user_id = auth.uid() and (select public.is_team()));
  end if;
  if to_regclass('public.assistant_conversations') is not null then
    drop policy if exists "mes conversations" on public.assistant_conversations;
    create policy "mes conversations" on public.assistant_conversations for all to authenticated
      using (user_id = auth.uid() and (select public.is_team())) with check (user_id = auth.uid() and (select public.is_team()));
  end if;
end $$;

drop policy if exists "equipe lit" on storage.objects;
create policy "equipe lit" on storage.objects for select to authenticated using (bucket_id = 'files' and (select public.is_team()));
drop policy if exists "equipe ajoute" on storage.objects;
create policy "equipe ajoute" on storage.objects for insert to authenticated with check (bucket_id = 'files' and (select public.is_team()));
drop policy if exists "equipe modifie" on storage.objects;
create policy "equipe modifie" on storage.objects for update to authenticated using (bucket_id = 'files' and (select public.is_team()));
drop policy if exists "equipe supprime" on storage.objects;
create policy "equipe supprime" on storage.objects for delete to authenticated using (bucket_id = 'files' and (select public.is_team()));
