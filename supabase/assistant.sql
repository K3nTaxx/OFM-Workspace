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
