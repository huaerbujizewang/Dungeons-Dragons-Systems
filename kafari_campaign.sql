begin;

create table if not exists public.kafari_campaigns (
    id uuid primary key default gen_random_uuid(),
    dm_id uuid not null references public.profiles(id) on delete cascade,
    hour integer not null check (hour between 0 and 86399),
    revision integer not null default 0
);
create table if not exists public.kafari_members (
    account_id uuid primary key references public.profiles(id) on delete cascade,
    campaign_id uuid not null references public.kafari_campaigns(id) on delete cascade,
    player_view jsonb,
    order_no integer not null default 0,
    ship_order jsonb
);
alter table public.kafari_campaigns add column if not exists write_lease uuid;
alter table public.kafari_campaigns add column if not exists write_lease_until timestamptz;
alter table public.kafari_campaigns add column if not exists seed bigint not null default 5281211;
alter table public.kafari_campaigns alter column seed set default 5281211;
do $$ begin
    if not exists(select 1 from pg_constraint where conrelid = 'public.kafari_campaigns'::regclass and conname = 'kafari_campaign_story_clock') then
        alter table public.kafari_campaigns add constraint kafari_campaign_story_clock check (hour between 0 and 86399) not valid;
    end if;
end $$;
create index if not exists kafari_members_campaign on public.kafari_members(campaign_id);
create table if not exists public.kafari_checkpoints (
    campaign_id uuid not null references public.kafari_campaigns(id) on delete cascade,
    hour integer not null,
    snapshot jsonb not null,
    primary key (campaign_id, hour)
);

alter table public.kafari_campaigns enable row level security;
alter table public.kafari_members enable row level security;
alter table public.kafari_checkpoints enable row level security;
revoke all on public.kafari_campaigns, public.kafari_members, public.kafari_checkpoints from public, anon, authenticated;

create or replace function public.kafari_is_dm(p_dm uuid)
returns boolean language sql stable security definer set search_path = '' as $$
    select exists(select 1 from public.admin_users a where a.id = auth.uid()
        and (a.role_level = 'root' or (a.role_level = 'dm' and a.id = p_dm)))
$$;

create or replace function public.kafari_day(p_date jsonb)
returns integer language sql immutable set search_path = '' as $$
    select case when p_date->>'year' ~ '^[0-9]{1,4}$' and p_date->>'month' ~ '^[0-9]{1,2}$' and p_date->>'day' ~ '^[0-9]{1,2}$'
        then case when (p_date->>'year')::int between 528 and 537 and (p_date->>'month')::int between 1 and 12 and (p_date->>'day')::int between 1 and 30
        then ((p_date->>'year')::int - 528) * 360 + ((p_date->>'month')::int - 1) * 30 + (p_date->>'day')::int - 1 end end
$$;

create or replace function public.kafari_roster(p_campaign uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid();
begin
    if p_campaign is not null then
        select dm_id into owner_id from public.kafari_campaigns where id = p_campaign;
    end if;
    if owner_id is null or not public.kafari_is_dm(owner_id) then raise exception '需要跑团 DM 权限'; end if;
    return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'label', coalesce(p.email, p.id::text),
        'selected', m.campaign_id is not null) order by p.email)
        from public.profiles p left join public.kafari_members m on p.id = m.account_id
        where (p.assigned_dm_id = owner_id or p.id = owner_id or public.kafari_is_dm(null))
        and (m.campaign_id is null or m.campaign_id = p_campaign)
        and public.kafari_day(p.world_date) >= 0), '[]'::jsonb);
end $$;

create or replace function public.kafari_set_roster(p_campaign uuid, p_accounts uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.kafari_campaigns; start_day integer; last_day integer; allowed jsonb;
begin
    if coalesce(cardinality(p_accounts), 0) not between 1 and 24 then raise exception '请选择 1 至 24 个参团账号'; end if;
    if p_campaign is not null then
        select * into strict c from public.kafari_campaigns where id = p_campaign for update;
        if c.hour > 86399 then raise exception '航海团日期异常，已停止同步'; end if;
        if c.write_lease_until > now() then raise exception '航海团正在结算，请稍后再修改名单'; end if;
    end if;
    allowed := public.kafari_roster(p_campaign);
    if exists(select 1 from unnest(p_accounts) a(id) where not exists(
        select 1 from jsonb_array_elements(allowed) r where r->>'id' = a.id::text)) then
        raise exception '账号不属于此 DM、已加入其他航海团，或日期无效';
    end if;
    select min(public.kafari_day(p.world_date)), max(public.kafari_day(p.world_date)) into start_day, last_day
        from public.profiles p where p.id = any(p_accounts);
    if start_day is null or start_day is distinct from last_day then raise exception '参团账号的跑团日期必须一致'; end if;
    if p_campaign is null then
        insert into public.kafari_campaigns(dm_id, hour, seed) values(auth.uid(), start_day * 24, 5281211) returning * into c;
    elsif start_day <> c.hour / 24 then
        raise exception '新成员的跑团日期必须与海图当前日期一致';
    end if;
    delete from public.kafari_members where campaign_id = c.id and account_id <> all(p_accounts);
    insert into public.kafari_members(account_id, campaign_id) select distinct a, c.id from unnest(p_accounts) a
        on conflict(account_id) do nothing;
    if (select count(*) from public.kafari_members where campaign_id = c.id) <> (select count(distinct a) from unnest(p_accounts) a) then
        raise exception '账号已由另一张海图绑定';
    end if;
    update public.kafari_campaigns set revision = revision + 1 where id = c.id;
    return c.id;
end $$;

create or replace function public.kafari_read(p_account uuid, p_revision integer default -1, p_campaign uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.kafari_campaigns; m public.kafari_members; dm boolean; result jsonb; own_campaigns uuid[];
begin
    if p_account is distinct from auth.uid() and not exists(select 1 from public.profiles p
        where p.id = p_account and public.kafari_is_dm(p.assigned_dm_id)) then raise exception '没有该账号的海图权限' using errcode = '42501'; end if;
    select * into m from public.kafari_members where account_id = p_account;
    if p_campaign is null and m.campaign_id is null and p_account = auth.uid() and public.kafari_is_dm(p_account) then
        select array_agg(ca.id) into own_campaigns from public.kafari_campaigns ca where ca.dm_id = p_account;
        if cardinality(own_campaigns) = 1 then p_campaign := own_campaigns[1]; end if;
    end if;
    select * into c from public.kafari_campaigns where id = coalesce(p_campaign, m.campaign_id);
    if not found then return null; end if;
    dm := public.kafari_is_dm(c.dm_id);
    if not dm and (m.campaign_id is distinct from c.id or p_account is distinct from auth.uid()) then raise exception '没有该航海团权限' using errcode = '42501'; end if;
    result := jsonb_build_object('id',c.id,'revision',c.revision,'hour',c.hour,'dm',dm,'order',m.ship_order);
    if dm then
        result := result || jsonb_build_object('seed',c.seed,'needs_view', exists(select 1 from public.kafari_members k
            where k.campaign_id = c.id and k.player_view is null), 'members', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', p.id, 'date', p.world_date, 'order', k.ship_order, 'order_no', k.order_no) order by p.id), '[]'::jsonb)
            from public.kafari_members k join public.profiles p on p.id = k.account_id where k.campaign_id = c.id));
        if p_revision is distinct from c.revision then
            result := result || jsonb_build_object('snapshot', (select s.snapshot from public.kafari_checkpoints s
                where s.campaign_id = c.id and s.hour <= c.hour order by s.hour desc limit 1));
        end if;
    elsif p_revision is distinct from c.revision then
        result := result || jsonb_build_object('view', m.player_view);
    end if;
    return result;
end $$;

create or replace function public.kafari_order(p_campaign uuid, p_destination integer, p_stop boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare seq integer;
begin
    if p_stop is null or (not p_stop and (p_destination is null or p_destination not between 0 and 10000000)) then raise exception '无效航点'; end if;
    update public.kafari_members set order_no = order_no + 1,
        ship_order = jsonb_build_object('dest',p_destination,'stop',p_stop)
        where campaign_id = p_campaign and account_id = auth.uid()
        and exists(select 1 from public.kafari_campaigns c where c.id = p_campaign and c.hour between 0 and 86399)
        returning order_no into seq;
    if not found then raise exception '只能指挥自己的船只'; end if;
    return seq;
end $$;

create or replace function public.kafari_claim(p_campaign uuid, p_revision integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.kafari_campaigns; token uuid := gen_random_uuid();
begin
    select * into strict c from public.kafari_campaigns where id = p_campaign for update;
    if not public.kafari_is_dm(c.dm_id) then raise exception '只有本团 DM 能结算'; end if;
    if c.hour > 86399 or exists(select 1 from public.kafari_members m join public.profiles p on p.id=m.account_id
        where m.campaign_id=c.id and public.kafari_day(p.world_date) is distinct from c.hour/24) then
        raise exception '航海团日期异常，已停止同步';
    end if;
    if c.revision <> p_revision then raise exception '另一位 DM 已更新海图' using errcode = '40001'; end if;
    if c.write_lease_until > now() then raise exception '另一位 DM 正在结算' using errcode = '55P03'; end if;
    update public.kafari_campaigns set write_lease = token, write_lease_until = now() + interval '10 minutes' where id = c.id;
    return token;
end $$;

create or replace function public.kafari_release(p_campaign uuid, p_token uuid)
returns void language sql security definer set search_path = '' as $$
    update public.kafari_campaigns set write_lease = null, write_lease_until = null
    where id = p_campaign and write_lease = p_token and public.kafari_is_dm(dm_id)
$$;

create or replace function public.kafari_commit(p_campaign uuid, p_revision integer, p_hour integer,
    p_snapshot jsonb, p_views jsonb, p_accounts jsonb, p_lease uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare c public.kafari_campaigns; a jsonb; v jsonb; target uuid; old_date jsonb; new_date jsonb;
    new_day integer; elapsed integer; net numeric; tech jsonb; rev integer;
begin
    select * into strict c from public.kafari_campaigns where id = p_campaign for update;
    if not public.kafari_is_dm(c.dm_id) then raise exception '只有本团 DM 能推进时间'; end if;
    if c.revision <> p_revision then raise exception '另一位 DM 已更新海图，请重新加载' using errcode = '40001'; end if;
    if c.write_lease_until > now() and p_lease is distinct from c.write_lease then raise exception '另一位 DM 正在结算' using errcode = '55P03'; end if;
    if p_lease is not null and (p_lease is distinct from c.write_lease or c.write_lease_until <= now()) then raise exception '结算授权已过期'; end if;
    if jsonb_typeof(p_accounts) is distinct from 'array' or jsonb_typeof(p_views) is distinct from 'array' then raise exception '海图同步数据无效'; end if;
    if p_hour is null or p_hour not between 0 and 86399 or c.hour > 86399 then raise exception '航海团日期异常，已停止同步'; end if;
    if exists(select 1 from public.kafari_members m join public.profiles p on p.id=m.account_id
        where m.campaign_id=c.id and public.kafari_day(p.world_date) is distinct from c.hour/24) then
        raise exception '参团账号日期异常，已停止同步';
    end if;
    new_day := p_hour / 24;
    new_date := jsonb_build_object('year', 528 + new_day / 360, 'month', 1 + new_day % 360 / 30, 'day', 1 + new_day % 30);
    if p_hour / 24 <> c.hour / 24 and jsonb_array_length(p_accounts) <> (
        select count(*) from public.kafari_members where campaign_id = c.id) then raise exception '日期变更必须结算所有参团账号'; end if;
    if jsonb_array_length(p_accounts) <> (select count(distinct j->>'id') from jsonb_array_elements(p_accounts) j) then raise exception '重复结算账号'; end if;
    if jsonb_array_length(p_accounts) > 0 and p_lease is null then raise exception '缺少日期结算授权'; end if;
    for a in select * from jsonb_array_elements(p_accounts) order by value->>'id' loop
        target := (a->>'id')::uuid;
        if not exists(select 1 from public.kafari_members where account_id = target and campaign_id = c.id) then raise exception '不能结算团外账号'; end if;
        select world_date into old_date from public.profiles where id = target for update;
        if old_date is distinct from a->'old_date' then raise exception '玩家日期已变化，请重新加载' using errcode = '40001'; end if;
        elapsed := new_day - public.kafari_day(old_date);
        if elapsed is null then raise exception '参团账号日期无效'; end if;
        if elapsed > 0 then
            update public.research_projects set current_progress = least(max_progress, coalesce(current_progress,0) + speed_per_day * elapsed),
                status = case when coalesce(current_progress,0) + speed_per_day * elapsed >= max_progress then '已完成' else status end
                where user_id = target and status in ('研发中','进行中') and speed_per_day > 0;
            tech := a->'tech';
            if jsonb_typeof(tech) = 'object' then
                update public.tech_tree_state set slots = tech->'slots', researched_ids = tech->'researched_ids', updated_at = now()
                    where user_id = target and updated_at is not distinct from (tech->>'updated_at')::timestamptz;
                if not found then raise exception '科技树已变化，请重试' using errcode = '40001'; end if;
            end if;
            with settled as (insert into public.monthly_finances(user_id,location,year,month,total_income,total_expense,net_income,profit_share_percent,player_net_income)
                select target,f.location,f.year,f.month,f.total_income,f.total_expense,f.net_income,f.profit_share_percent,f.player_net_income
                from jsonb_to_recordset(a->'finances') f(location text,year int,month int,total_income numeric,total_expense numeric,
                    net_income numeric,profit_share_percent numeric,player_net_income numeric)
                where (f.year - 528) * 12 + f.month - 1 >= public.kafari_day(old_date) / 30
                  and (f.year - 528) * 12 + f.month - 1 < new_day / 30
                  and not exists(select 1 from public.monthly_finances h where h.user_id = target and h.location = f.location
                      and h.year = f.year and h.month = f.month)
                returning player_net_income)
            select sum(player_net_income) into net from settled;
            if coalesce(net,0) <> 0 then update public.profiles set gold_gp = coalesce(gold_gp,0) + net where id = target; end if;
        end if;
        if old_date is distinct from new_date then update public.profiles set world_date = new_date where id = target; end if;
    end loop;
    if p_snapshot is not null then
        if (p_snapshot->>'t')::integer is distinct from p_hour or pg_column_size(p_snapshot) > 24000000 then raise exception '海图存档无效'; end if;
        delete from public.kafari_checkpoints where campaign_id = c.id and hour > p_hour;
        insert into public.kafari_checkpoints values(c.id,p_hour,p_snapshot)
            on conflict(campaign_id,hour) do update set snapshot = excluded.snapshot;
        delete from public.kafari_checkpoints where campaign_id = c.id and hour < p_hour and hour % 24 <> 0;
        delete from public.kafari_checkpoints where campaign_id = c.id and hour < p_hour - 720 and hour % 720 <> 0;
        update public.kafari_members set player_view = null where campaign_id = c.id;
        for v in select * from jsonb_array_elements(p_views) loop
            update public.kafari_members set player_view = v->'view',
                ship_order = case when order_no = (v->>'ack')::int then null else ship_order end
                where campaign_id = c.id and account_id = (v->>'id')::uuid;
        end loop;
    elsif p_hour <> c.hour then
        delete from public.kafari_checkpoints where campaign_id = c.id and hour > p_hour;
        update public.kafari_members set player_view = null where campaign_id = c.id;
    end if;
    update public.kafari_campaigns set hour = p_hour, revision = revision + 1, write_lease = null, write_lease_until = null
        where id = c.id returning revision into rev;
    return rev;
end $$;

revoke all on function public.kafari_is_dm(uuid), public.kafari_day(jsonb) from public, anon, authenticated;
revoke all on function public.kafari_roster(uuid), public.kafari_set_roster(uuid,uuid[]), public.kafari_read(uuid,integer,uuid),
    public.kafari_order(uuid,integer,boolean), public.kafari_claim(uuid,integer), public.kafari_release(uuid,uuid),
    public.kafari_commit(uuid,integer,integer,jsonb,jsonb,jsonb,uuid) from public, anon;
grant execute on function public.kafari_roster(uuid), public.kafari_set_roster(uuid,uuid[]), public.kafari_read(uuid,integer,uuid),
    public.kafari_order(uuid,integer,boolean), public.kafari_claim(uuid,integer), public.kafari_release(uuid,uuid),
    public.kafari_commit(uuid,integer,integer,jsonb,jsonb,jsonb,uuid) to authenticated;

commit;
