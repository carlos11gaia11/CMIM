-- Additive migration: official Riot data only. Never modify tier or initial_tier.
begin;
alter table public.cmim_riot_rank_snapshots
 add column if not exists wins integer check(wins>=0),
 add column if not exists losses integer check(losses>=0),
 add column if not exists flex_tier text,
 add column if not exists flex_division text,
 add column if not exists flex_lp integer check(flex_lp>=0),
 add column if not exists summoner_level integer check(summoner_level>=0),
 add column if not exists profile_icon_id integer check(profile_icon_id>=0);
create table if not exists public.cmim_riot_history(
 profile_id uuid not null references public.cmim_profiles(id) on delete cascade,
 synced_at timestamptz not null,rank_tier text not null,division text,lp integer not null check(lp>=0),
 wins integer,losses integer,primary key(profile_id,synced_at)
);
alter table public.cmim_riot_history enable row level security;
revoke all on public.cmim_riot_history from public,anon,authenticated;
grant select on public.cmim_riot_history to authenticated;
grant select,insert,update,delete on public.cmim_riot_history to service_role;
create policy cmim_riot_history_owner on public.cmim_riot_history for select to authenticated using(profile_id=(select auth.uid()));
-- PUUID, rate-limit state and error details are backend-only.
create table if not exists public.cmim_riot_sync_jobs(
 profile_id uuid primary key references public.cmim_profiles(id) on delete cascade,
 puuid text unique,riot_id text,status text not null default 'pending' check(status in ('pending','processing','synced','not_found','error')),
 due_at timestamptz not null default now(),lease_until timestamptz,lease_token uuid,
 last_manual_at timestamptz,last_success_at timestamptz,last_error text,attempts integer not null default 0,
 needs_review boolean not null default false
);
create index if not exists cmim_riot_jobs_due on public.cmim_riot_sync_jobs(due_at);
alter table public.cmim_riot_sync_jobs enable row level security;
revoke all on public.cmim_riot_sync_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.cmim_riot_sync_jobs to service_role;
create table if not exists public.cmim_riot_worker_lock(id integer primary key check(id=1),next_run timestamptz not null default now());
insert into public.cmim_riot_worker_lock(id) values(1) on conflict do nothing;
alter table public.cmim_riot_worker_lock enable row level security;
revoke all on public.cmim_riot_worker_lock from public,anon,authenticated;
grant select,update on public.cmim_riot_worker_lock to service_role;
insert into public.cmim_riot_sync_jobs(profile_id) select id from public.cmim_profiles on conflict do nothing;
-- Enqueue every new profile; trigger can write only the new profile id.
create or replace function public.cmim_riot_enqueue_signup() returns trigger
language plpgsql security definer set search_path='' as $$
begin insert into public.cmim_riot_sync_jobs(profile_id) values(new.id) on conflict do nothing; return new; end; $$;
revoke all on function public.cmim_riot_enqueue_signup() from public,anon,authenticated;
drop trigger if exists cmim_riot_enqueue_signup on public.cmim_profiles;
create trigger cmim_riot_enqueue_signup after insert on public.cmim_profiles for each row execute function public.cmim_riot_enqueue_signup();
-- Manual requests are serialized and limited to once per 30 minutes.
create or replace function public.cmim_riot_enqueue(p_profile uuid,p_admin boolean default false,p_reset boolean default false)
returns boolean language plpgsql security invoker set search_path='' as $$
declare affected integer;
begin
 insert into public.cmim_riot_sync_jobs(profile_id) values(p_profile) on conflict do nothing;
 update public.cmim_riot_sync_jobs set due_at=now(),status='pending',last_manual_at=now(),
 puuid=case when p_reset and p_admin then null else puuid end,
 riot_id=case when p_reset and p_admin then null else riot_id end
 where profile_id=p_profile and (lease_until is null or lease_until<now())
 and (p_admin or last_manual_at is null or last_manual_at<=now()-interval '30 minutes');
 get diagnostics affected=row_count;return affected=1;
end; $$;
revoke all on function public.cmim_riot_enqueue(uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function public.cmim_riot_enqueue(uuid,boolean,boolean) to service_role;
-- At most five accounts per 60 seconds, plus a lease to prevent overlap.
create or replace function public.cmim_riot_claim() returns table(profile_id uuid,puuid text,nick text,tag text,lease_token uuid)
language plpgsql security invoker set search_path='' as $$
begin
 update public.cmim_riot_worker_lock set next_run=now()+interval '60 seconds' where id=1 and next_run<=now();
 if not found then return;end if;
 return query with picked as (
 select j.profile_id from public.cmim_riot_sync_jobs j where j.due_at<=now() and (j.lease_until is null or j.lease_until<now())
 order by j.due_at,j.profile_id limit 5 for update skip locked
 ), leased as (
 update public.cmim_riot_sync_jobs j set status='processing',lease_until=now()+interval '4 minutes',lease_token=gen_random_uuid(),attempts=j.attempts+1
 from picked p where j.profile_id=p.profile_id returning j.profile_id,j.puuid,j.lease_token
 ) select l.profile_id,l.puuid,p.nick,p.tag,l.lease_token from leased l join public.cmim_profiles p on p.id=l.profile_id;
end; $$;
revoke all on function public.cmim_riot_claim() from public,anon,authenticated;
grant execute on function public.cmim_riot_claim() to service_role;
-- A snapshot and the associated history entry are persisted atomically.
create or replace function public.cmim_riot_finish(p_profile uuid,p_lease uuid,p_data jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare old_rank text; new_rank text; stamp timestamptz:=now(); actual_status text;
begin
 perform 1 from public.cmim_riot_sync_jobs j where j.profile_id=p_profile and j.lease_token=p_lease and j.lease_until>now() for update;
 if not found then return false;end if;
 actual_status:=p_data->>'status';
 if actual_status<>'synced' then
  if coalesce((p_data->>'pause')::boolean,false) then update public.cmim_riot_worker_lock set next_run=greatest(next_run,now()+make_interval(secs=>greatest(60,least(86400,coalesce((p_data->>'retry_seconds')::integer,900))))) where id=1;end if;
  update public.cmim_riot_sync_jobs set status=case when actual_status='not_found' then 'not_found' else 'error' end,
  last_error=left(p_data->>'error',200),due_at=now()+make_interval(secs=>greatest(60,least(86400,coalesce((p_data->>'retry_seconds')::integer,900)))),lease_until=null,lease_token=null
  where profile_id=p_profile;return true;
 end if;
 new_rank:=p_data->>'rank_tier';
 select s.rank_tier into old_rank from public.cmim_riot_rank_snapshots s where s.profile_id=p_profile;
 insert into public.cmim_riot_rank_snapshots(profile_id,riot_id,rank_tier,division,lp,synced_at,wins,losses,flex_tier,flex_division,flex_lp,summoner_level,profile_icon_id)
 values(p_profile,p_data->>'riot_id',new_rank,p_data->>'division',(p_data->>'lp')::integer,stamp,(p_data->>'wins')::integer,(p_data->>'losses')::integer,p_data->>'flex_tier',p_data->>'flex_division',(p_data->>'flex_lp')::integer,(p_data->>'summoner_level')::integer,(p_data->>'profile_icon_id')::integer)
 on conflict(profile_id) do update set riot_id=excluded.riot_id,rank_tier=excluded.rank_tier,division=excluded.division,lp=excluded.lp,synced_at=excluded.synced_at,wins=excluded.wins,losses=excluded.losses,flex_tier=excluded.flex_tier,flex_division=excluded.flex_division,flex_lp=excluded.flex_lp,summoner_level=excluded.summoner_level,profile_icon_id=excluded.profile_icon_id;
 insert into public.cmim_riot_history(profile_id,synced_at,rank_tier,division,lp,wins,losses) values(p_profile,stamp,new_rank,p_data->>'division',(p_data->>'lp')::integer,(p_data->>'wins')::integer,(p_data->>'losses')::integer);
 update public.cmim_riot_sync_jobs set puuid=p_data->>'puuid',riot_id=p_data->>'riot_id',status='synced',last_success_at=stamp,last_error=null,due_at=stamp+interval '24 hours',lease_until=null,lease_token=null,attempts=0,
 needs_review=needs_review or new_rank='UNRANKED' or (old_rank is not null and old_rank<>new_rank)
 where profile_id=p_profile;
 -- official current elo only; council tier is intentionally untouched.
 update public.cmim_profiles set current_elo=case new_rank when 'IRON' then 'FERRO' when 'BRONZE' then 'BRONZE' when 'SILVER' then 'PRATA' when 'GOLD' then 'OURO' when 'PLATINUM' then 'PLATINA' when 'EMERALD' then 'ESMERALDA' when 'DIAMOND' then 'DIAMANTE' when 'MASTER' then 'MESTRE' when 'GRANDMASTER' then 'GRAO_MESTRE' when 'CHALLENGER' then 'DESAFIANTE' else null end where id=p_profile;
 return true;
end; $$;
revoke all on function public.cmim_riot_finish(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cmim_riot_finish(uuid,uuid,jsonb) to service_role;
create or replace function public.cmim_riot_enqueue_all(p_teams_only boolean default false) returns integer
language plpgsql security invoker set search_path='' as $$
declare affected integer;
begin update public.cmim_riot_sync_jobs j set status='pending',due_at=now()
where (j.lease_until is null or j.lease_until<now()) and (not p_teams_only or exists(select 1 from public.cmim_squad_members m where m.user_id=j.profile_id));
get diagnostics affected=row_count;return affected;end; $$;
revoke all on function public.cmim_riot_enqueue_all(boolean) from public,anon,authenticated;
grant execute on function public.cmim_riot_enqueue_all(boolean) to service_role;
commit;
