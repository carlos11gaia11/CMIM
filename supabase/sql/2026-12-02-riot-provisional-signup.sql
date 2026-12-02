alter table public.cmim_riot_sync_jobs add column provisional_pending boolean not null default false;
create or replace function public.cmim_riot_enqueue_signup() returns trigger language plpgsql security definer set search_path='' as $$
begin insert into public.cmim_riot_sync_jobs(profile_id,provisional_pending,needs_review) values(new.id,true,new.initial_tier is null) on conflict do nothing;return new;end;$$;
create or replace function cmim_private.cmim_riot_freeze_provisional() returns trigger language plpgsql security definer set search_path='' as $$
begin update public.cmim_riot_sync_jobs set provisional_pending=false where profile_id=new.id and provisional_pending;return new;end;$$;
revoke all on function cmim_private.cmim_riot_freeze_provisional() from public,anon,authenticated;
create trigger cmim_riot_freeze_provisional after update of tier,initial_tier on public.cmim_profiles for each row execute function cmim_private.cmim_riot_freeze_provisional();
CREATE OR REPLACE FUNCTION public.cmim_profile_signup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n text;t text;lane1 text;lane2 text;name_value text;phone_value text;elo text;pre text;
begin
 n:=trim(coalesce(new.raw_user_meta_data->>'nick',''));
 t:=upper(btrim(regexp_replace(btrim(coalesce(new.raw_user_meta_data->>'tag','')), '^#', '')));
 lane1:=upper(trim(coalesce(new.raw_user_meta_data->>'lane','')));
 lane2:=upper(trim(coalesce(new.raw_user_meta_data->>'secondary_lane','')));
 name_value:=trim(coalesce(new.raw_user_meta_data->>'real_name',''));
 phone_value:=trim(coalesce(new.raw_user_meta_data->>'phone_e164',''));
 elo:=upper(trim(coalesce(new.raw_user_meta_data->>'current_elo','')));
 if length(n) not between 2 and 32 or t !~ '^[A-Z0-9][A-Z0-9 ]{1,4}[A-Z0-9]$'
 then raise exception 'Nick e tag inválidos';end if;
 if lane1 not in ('TOP','JG','MID','ADC','SUP') then lane1:=null;end if;
 if lane2 not in ('TOP','JG','MID','ADC','SUP') or lane2=lane1 then lane2:=null;end if;
 if phone_value='' or phone_value !~ '^[+]55[1-9][0-9][0-9]{8,9}$' then
   raise exception 'Telefone inválido. Use DDD e número brasileiro.';end if;
 if elo not in ('FERRO','BRONZE','PRATA','OURO','PLATINA','ESMERALDA','DIAMANTE','MESTRE','GRAO_MESTRE','DESAFIANTE','UNRANKED') then
  raise exception 'Selecione seu elo atual.';end if;
 pre:=case when elo in ('MESTRE','GRAO_MESTRE','DESAFIANTE') then 'A+'
    when elo='DIAMANTE' then 'A'
    when elo='ESMERALDA' then 'B'
    when elo='UNRANKED' then null
    else 'C' end;
 insert into public.cmim_profiles(id,nick,tag,lane,secondary_lane,current_elo,initial_tier,tier)
 values(new.id,n,t,lane1,lane2,nullif(elo,'UNRANKED'),pre,pre);
 insert into public.cmim_player_private(id,real_name,phone_e164)
 values(new.id,left(name_value,90),nullif(phone_value,''))
 on conflict(id) do nothing;
 insert into public.cmim_user_roles(user_id,role_slug)
 values(new.id,'player') on conflict do nothing;
 return new;
end $function$;

create or replace function public.cmim_riot_finish(p_profile uuid,p_lease uuid,p_data jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare old_rank text; new_rank text; stamp timestamptz:=now(); actual_status text; provisional boolean; pre text;
begin
 perform 1 from public.cmim_riot_sync_jobs j where j.profile_id=p_profile and j.lease_token=p_lease and j.lease_until>now() for update;
 if not found then return false;end if;
 select j.provisional_pending into provisional from public.cmim_riot_sync_jobs j where j.profile_id=p_profile;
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
 needs_review=needs_review or new_rank='UNRANKED' or (old_rank is not null and old_rank<>new_rank),provisional_pending=false
 where profile_id=p_profile;
 if provisional then
  pre:=case when new_rank in ('MASTER','GRANDMASTER','CHALLENGER') then 'A+' when new_rank='DIAMOND' then 'A' when new_rank='EMERALD' then 'B' when new_rank='UNRANKED' then null else 'C' end;
  update public.cmim_profiles set tier=pre,initial_tier=pre where id=p_profile and tier is not distinct from initial_tier;
 end if;
 -- Existing profiles and council-approved tiers are untouched.
 update public.cmim_profiles set current_elo=case new_rank when 'IRON' then 'FERRO' when 'BRONZE' then 'BRONZE' when 'SILVER' then 'PRATA' when 'GOLD' then 'OURO' when 'PLATINUM' then 'PLATINA' when 'EMERALD' then 'ESMERALDA' when 'DIAMOND' then 'DIAMANTE' when 'MASTER' then 'MESTRE' when 'GRANDMASTER' then 'GRAO_MESTRE' when 'CHALLENGER' then 'DESAFIANTE' else null end where id=p_profile;
 return true;
end; $$;

revoke all on function public.cmim_riot_finish(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cmim_riot_finish(uuid,uuid,jsonb) to service_role;