begin;

alter table public.wanted_posters add column if not exists target_org text;
comment on column public.wanted_posters.target_org is 'Organization of the wanted target, independent of the issuer in source_org.';

notify pgrst, 'reload schema';
commit;
