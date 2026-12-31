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
