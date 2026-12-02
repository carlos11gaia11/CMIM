// CMIM official Riot queue. JWT or cron secret is verified in the handler.
const URL_BASE=Deno.env.get('SUPABASE_URL')??'';
const PUBLISHABLE=Deno.env.get('SUPABASE_ANON_KEY')??JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')??'{}').default??'';
const SERVICE=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')??'{}').default??'';
const KEY=Deno.env.get('RIOT_API_KEY')??'';
const ORIGIN='https://carlos11gaia11.github.io';
const cors={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-cron-secret','Content-Type':'application/json','Cache-Control':'no-store'};
const out=(code:number,data:unknown)=>new Response(JSON.stringify(data),{status:code,headers:cors});
const auth={'apikey':SERVICE,'Authorization':'Bearer '+SERVICE,'Content-Type':'application/json'};
async function db(path:string,body?:unknown,method='POST'){
 const r=await fetch(URL_BASE+'/rest/v1/'+path,{method:body===undefined?'GET':method,headers:{...auth,Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(9000)});
 if(!r.ok)throw Error('Banco HTTP '+r.status);return await r.json();
}
class RiotError extends Error{constructor(public status:number,public retry:number=900){super('Riot HTTP '+status);}}
async function riot(host:string,path:string){
 const r=await fetch('https://'+host+'.api.riotgames.com'+path,{headers:{'X-Riot-Token':KEY,Accept:'application/json'},signal:AbortSignal.timeout(7000)});
 if(!r.ok)throw new RiotError(r.status,r.status===429?Math.max(60,Number(r.headers.get('Retry-After'))||120):r.status===404?86400:900);
 return r.json();
}
const enc=encodeURIComponent;
const valid=new Set(['IRON','BRONZE','SILVER','GOLD','PLATINUM','EMERALD','DIAMOND','MASTER','GRANDMASTER','CHALLENGER']);
function unpack(row:any){if(!row)return {tier:'UNRANKED',division:null,lp:0,wins:0,losses:0};
 if(!valid.has(row.tier)||!Number.isInteger(row.leaguePoints)||row.leaguePoints<0||!Number.isInteger(row.wins)||row.wins<0||!Number.isInteger(row.losses)||row.losses<0)throw Error('Resposta ranqueada inválida');
 return {tier:row.tier,division:row.rank??null,lp:row.leaguePoints,wins:row.wins,losses:row.losses};}
async function processJob(j:any){
 const account=await riot('americas',j.puuid?'/riot/account/v1/accounts/by-puuid/'+enc(j.puuid):'/riot/account/v1/accounts/by-riot-id/'+enc(j.nick)+'/'+enc(j.tag));
 if(!account?.puuid||!account.gameName||!account.tagLine)throw Error('Conta inválida');
 const summoner=await riot('br1','/lol/summoner/v4/summoners/by-puuid/'+enc(account.puuid));
 const league=await riot('br1','/lol/league/v4/entries/by-puuid/'+enc(account.puuid));
 if(!Array.isArray(league)||!Number.isInteger(summoner?.summonerLevel)||!Number.isInteger(summoner?.profileIconId))throw Error('Resposta Riot incompleta');
 const solo=unpack(league.find((x:any)=>x.queueType==='RANKED_SOLO_5x5')), flex=unpack(league.find((x:any)=>x.queueType==='RANKED_FLEX_SR'));
 return {status:'synced',puuid:account.puuid,riot_id:account.gameName+'#'+account.tagLine,rank_tier:solo.tier,division:solo.division,lp:solo.lp,wins:solo.wins,losses:solo.losses,flex_tier:flex.tier,flex_division:flex.division,flex_lp:flex.lp,summoner_level:summoner.summonerLevel,profile_icon_id:summoner.profileIconId};
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method!=='POST')return out(405,{error:'Método não permitido'});
 if(!URL_BASE||!SERVICE||!PUBLISHABLE)return out(503,{error:'Backend indisponível'});
 try{
  const body=await req.json();
  if(body.action==='worker'){
   const ticket=req.headers.get('x-cron-secret');if(!ticket||!await db('rpc/cmim_riot_redeem_ticket',{p_token:ticket}))return out(403,{error:'Acesso negado'});
   if(!KEY)return out(503,{error:'RIOT_API_KEY não configurada'});
   const jobs=await db('rpc/cmim_riot_claim',{});let synced=0,failed=0,block=0;
   for(const j of jobs){
    let payload:any;
    if(block)payload={status:'error',error:'Pausa da Riot',retry_seconds:block};
    else try{payload=await processJob(j);}
    catch(e){const status=e instanceof RiotError?e.status:0;const retry=e instanceof RiotError?e.retry:900;payload={status:status===404?'not_found':'error',error:status?'Riot HTTP '+status:'Resposta/conexão inválida',retry_seconds:retry,pause:[401,403,429].includes(status)};if([401,403,429].includes(status))block=retry;}
    try{const ok=await db('rpc/cmim_riot_finish',{p_profile:j.profile_id,p_lease:j.lease_token,p_data:payload});if(ok&&payload.status==='synced')synced++;else failed++;}
    catch{failed++;try{await db('rpc/cmim_riot_finish',{p_profile:j.profile_id,p_lease:j.lease_token,p_data:{status:'error',error:'Não foi possível salvar a conta; verifique duplicidade ou schema',retry_seconds:3600}});}catch{/* lease expires safely */}}
   }
   return out(200,{claimed:jobs.length,synced,failed});
  }
  const authorization=req.headers.get('Authorization')??'';
  if(!authorization.startsWith('Bearer '))return out(401,{error:'Entre na sua conta'});
  const me=await fetch(URL_BASE+'/auth/v1/user',{headers:{apikey:PUBLISHABLE,Authorization:authorization},signal:AbortSignal.timeout(9000)});
  if(!me.ok)return out(401,{error:'Sessão inválida'});
  const user=await me.json(),admin=user?.app_metadata?.cmim_admin===true;
  if(body.action==='enqueue'){
   const id=body.profile_id??user.id;if(typeof id!=='string'||!uuid.test(id)||(!admin&&id!==user.id))return out(403,{error:'Acesso negado'});
   const ok=await db('rpc/cmim_riot_enqueue',{p_profile:id,p_admin:admin,p_reset:admin&&body.reset===true});
   return ok?out(202,{queued:true}):out(429,{error:'Aguarde 30 minutos ou a consulta em andamento'});
  }
  if(body.action==='status'){
   if(!admin)return out(403,{error:'Acesso negado'});
   const jobs=await db('cmim_riot_sync_jobs?select=profile_id,status,due_at,last_success_at,last_error,needs_review&order=due_at&limit=1000');
   return out(200,{jobs,riotKeyConfigured:Boolean(KEY)});
  }
  if(body.action==='resolve_review'){
   if(!admin||typeof body.profile_id!=='string'||!uuid.test(body.profile_id))return out(403,{error:'Acesso negado'});
   const rows=await db('cmim_riot_sync_jobs?profile_id=eq.'+enc(body.profile_id),{needs_review:false,provisional_pending:false},'PATCH');return rows.length?out(200,{resolved:true}):out(404,{error:'Jogador não encontrado'});
  }
  if(body.action==='enqueue_all'){
   if(!admin)return out(403,{error:'Acesso negado'});
   const count=await db('rpc/cmim_riot_enqueue_all',{p_teams_only:body.teamsOnly===true});return out(202,{queued:count});
  }
  return out(400,{error:'Ação desconhecida'});
 }catch{return out(502,{error:'Não foi possível concluir a operação. Os últimos dados válidos foram preservados.'});}
});
