create extension if not exists pg_net with schema extensions;
create table public.cmim_riot_worker_ticket(token_hash text primary key,expires_at timestamptz not null);
alter table public.cmim_riot_worker_ticket enable row level security;
revoke all on public.cmim_riot_worker_ticket from public,anon,authenticated;
grant select,delete on public.cmim_riot_worker_ticket to service_role;
create function public.cmim_riot_redeem_ticket(p_token text) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_token is null or length(p_token)>100 then return false;end if;
 delete from public.cmim_riot_worker_ticket where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex') and expires_at>now();
 return found;
end;$$;
revoke all on function public.cmim_riot_redeem_ticket(text) from public,anon,authenticated;
grant execute on function public.cmim_riot_redeem_ticket(text) to service_role;
select cron.schedule('cmim-riot-sync-worker','* * * * *',$job$with ticket as (select gen_random_uuid()::text||gen_random_uuid()::text as token), issued as (insert into public.cmim_riot_worker_ticket(token_hash,expires_at) select encode(sha256(convert_to(token,'UTF8')),'hex'),now()+interval '90 seconds' from ticket returning token_hash) select net.http_post(url:='https://klpvidxhzofbwstvvxib.supabase.co/functions/v1/cmim-riot-sync',body:='{"action":"worker"}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',ticket.token),timeout_milliseconds:=120000) from ticket cross join issued$job$);
select cron.schedule('cmim-riot-ticket-cleanup','*/15 * * * *',$job$delete from public.cmim_riot_worker_ticket where expires_at<now()$job$);