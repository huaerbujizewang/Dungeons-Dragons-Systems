-- Additive migration. Requires the existing Kafari campaign tables and role check.
begin;

create table if not exists public.kafari_chart_sites (
    id text primary key,
    name text not null unique,
    category text not null check (category in ('材料产地','交易地点','遗迹','危险地点','特殊地点')),
    description text not null,
    island integer unique check (island >= 0),
    x numeric not null check (x between 0 and 520),
    y numeric not null check (y between 0 and 526),
    outline jsonb,
    check ((island is not null and outline is null) or
           (island is null and category = '特殊地点' and coalesce(jsonb_typeof(outline) = 'array', false)))
);

create table if not exists public.kafari_chart_site_grants (
    account_id uuid not null references public.kafari_members(account_id) on delete cascade,
    site_id text not null references public.kafari_chart_sites(id) on delete cascade,
    granted_at timestamptz not null default now(),
    primary key (account_id, site_id)
);

alter table public.kafari_chart_sites enable row level security;
alter table public.kafari_chart_site_grants enable row level security;
revoke all on public.kafari_chart_sites, public.kafari_chart_site_grants from public, anon, authenticated;

create or replace function public.kafari_read_chart_sites(p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dm uuid; v_sites jsonb;
begin
    select dm_id into v_dm from public.kafari_campaigns where id = p_campaign;
    if not found then raise exception '没有该航海团权限' using errcode = '42501'; end if;
    if public.kafari_is_dm(v_dm) then
        select coalesce(jsonb_agg(s order by s.category,s.id), '[]'::jsonb) into v_sites from public.kafari_chart_sites s;
        return jsonb_build_object('sites', v_sites, 'members', coalesce((
            select jsonb_agg(jsonb_build_object('id', m.account_id, 'label', coalesce(p.email, m.account_id::text), 'grants', coalesce((
                select jsonb_agg(g.site_id order by g.site_id) from public.kafari_chart_site_grants g where g.account_id=m.account_id
            ), '[]'::jsonb)) order by p.email nulls last,m.account_id)
            from public.kafari_members m join public.profiles p on p.id=m.account_id where m.campaign_id=p_campaign
        ), '[]'::jsonb));
    end if;
    if not exists(select 1 from public.kafari_members where campaign_id=p_campaign and account_id=auth.uid()) then
        raise exception '没有该航海团权限' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(s order by s.category,s.id), '[]'::jsonb) into v_sites
    from public.kafari_chart_sites s join public.kafari_chart_site_grants g on g.site_id=s.id and g.account_id=auth.uid();
    return jsonb_build_object('sites', v_sites);
end $$;

create or replace function public.kafari_update_chart_site_grants(p_campaign uuid, p_account uuid, p_grant text[], p_revoke text[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_dm uuid;
begin
    select dm_id into v_dm from public.kafari_campaigns where id=p_campaign;
    if not found or not public.kafari_is_dm(v_dm) then
        raise exception '只有本团 DM 能修改地点权限' using errcode = '42501';
    end if;
    perform 1 from public.kafari_members where campaign_id=p_campaign and account_id=p_account for update;
    if not found then raise exception '该玩家不属于此航海团' using errcode = '42501'; end if;
    if coalesce(cardinality(p_grant),0) + coalesce(cardinality(p_revoke),0) > 64
        or coalesce(p_grant && p_revoke, false)
        or exists(select 1 from unnest(coalesce(p_grant,'{}'::text[]) || coalesce(p_revoke,'{}'::text[])) a(id)
            where not exists(select 1 from public.kafari_chart_sites s where s.id=a.id)) then
        raise exception '地点权限变更无效';
    end if;
    delete from public.kafari_chart_site_grants where account_id=p_account and site_id=any(p_revoke);
    insert into public.kafari_chart_site_grants(account_id,site_id)
        select p_account, id from unnest(p_grant) a(id) on conflict (account_id,site_id) do nothing;
end $$;

revoke all on function public.kafari_read_chart_sites(uuid), public.kafari_update_chart_site_grants(uuid,uuid,text[],text[]) from public, anon, authenticated;
grant execute on function public.kafari_read_chart_sites(uuid), public.kafari_update_chart_site_grants(uuid,uuid,text[],text[]) to authenticated;
notify pgrst, 'reload schema';
commit;
