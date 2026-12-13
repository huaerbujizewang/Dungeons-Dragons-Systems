begin;

alter table public.wanted_posters
    add column if not exists presentation text not null default 'poster' check (presentation in ('poster','text')),
    add column if not exists notice_text text;

notify pgrst, 'reload schema';
commit;
