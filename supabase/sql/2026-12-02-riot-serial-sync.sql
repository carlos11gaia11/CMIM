CREATE OR REPLACE FUNCTION public.cmim_riot_claim()
 RETURNS TABLE(profile_id uuid, puuid text, nick text, tag text, lease_token uuid)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 update public.cmim_riot_worker_lock set next_run=now()+interval '60 seconds' where id=1 and next_run<=now();
 if not found then return;end if;
 if exists(select 1 from public.cmim_riot_sync_jobs j where j.lease_until>now()) then return;end if;
 return query with picked as (
 select j.profile_id from public.cmim_riot_sync_jobs j where j.due_at<=now() and (j.lease_until is null or j.lease_until<now())
 order by j.due_at,j.profile_id limit 1 for update skip locked
 ), leased as (
 update public.cmim_riot_sync_jobs j set status='processing',lease_until=now()+interval '4 minutes',lease_token=gen_random_uuid(),attempts=j.attempts+1
 from picked p where j.profile_id=p.profile_id returning j.profile_id,j.puuid,j.lease_token
 ) select l.profile_id,l.puuid,p.nick,p.tag,l.lease_token from leased l join public.cmim_profiles p on p.id=l.profile_id;
end; $function$;
revoke all on function public.cmim_riot_claim() from public,anon,authenticated;
grant execute on function public.cmim_riot_claim() to service_role;