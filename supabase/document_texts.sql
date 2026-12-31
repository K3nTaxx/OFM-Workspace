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
