alter table public.cmim_riot_rank_snapshots add column peak_tier text,add column peak_division text,add column peak_lp integer check(peak_lp>=0);
create or replace function cmim_private.cmim_riot_record_peak() returns trigger language plpgsql security invoker set search_path='' as $$
declare tiers text[]:=array['UNRANKED','IRON','BRONZE','SILVER','GOLD','PLATINUM','EMERALD','DIAMOND','MASTER','GRANDMASTER','CHALLENGER']; divs text[]:=array['IV','III','II','I'];
begin
 if tg_op='UPDATE' then
  new.peak_tier:=old.peak_tier;new.peak_division:=old.peak_division;new.peak_lp:=old.peak_lp;
 end if;
 if new.rank_tier<>'UNRANKED' and (new.peak_tier is null or
  row(coalesce(array_position(tiers,new.rank_tier),0),coalesce(array_position(divs,new.division),0),new.lp)>
  row(coalesce(array_position(tiers,new.peak_tier),0),coalesce(array_position(divs,new.peak_division),0),coalesce(new.peak_lp,0))) then
  new.peak_tier:=new.rank_tier;new.peak_division:=new.division;new.peak_lp:=new.lp;
 end if;return new;
end;$$;
revoke all on function cmim_private.cmim_riot_record_peak() from public,anon,authenticated;
create trigger cmim_riot_record_peak before insert or update of rank_tier,division,lp on public.cmim_riot_rank_snapshots for each row execute function cmim_private.cmim_riot_record_peak();