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
