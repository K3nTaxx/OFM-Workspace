-- Photo d'un profil : chemin du fichier dans l'espace privé « files » (leads/<id>/<date>.jpg, plus le visage recadré
-- dans <date>-visage.jpg). Les règles de cet espace n'ouvrent les fichiers qu'aux comptes de l'équipe.
alter table public.leads add column if not exists photo text;

-- Mettre une photo n'est pas relancer : la date de dernière nouvelle (updated_at, qui sert aux rappels) ne bouge pas.
drop trigger if exists leads_touch on public.leads;
create trigger leads_touch before update on public.leads
  for each row when (new.photo is not distinct from old.photo) execute function public.touch_updated_at();
