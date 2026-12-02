(()=>{'use strict';
const $=id=>document.getElementById(id);
async function load(){
 const status=$('cmim-riot-status'),grid=$('cmim-riot-grid'),link=$('cmim-riot-opgg'),a=window.CMIMAuth;
 if(!status||!grid||!a)return;
 try{
  const user=await a.user();if(!user?.id){status.textContent='Entre para consultar seu elo oficial.';return;}
  const profiles=await a.call('/rest/v1/cmim_profiles?select=nick,tag&id=eq.'+encodeURIComponent(user.id),{secure:true});
  const p=profiles?.[0];if(p?.nick&&p?.tag){link.href='https://op.gg/lol/summoners/br/'+encodeURIComponent(p.nick)+'-'+encodeURIComponent(p.tag);link.hidden=false;}
  const rows=await a.call('/rest/v1/cmim_riot_rank_snapshots?select=*&profile_id=eq.'+encodeURIComponent(user.id),{secure:true});
  const row=rows?.[0];if(row?.riot_id?.includes('#')){const [nick,tag]=row.riot_id.split('#');link.href='https://op.gg/lol/summoners/br/'+encodeURIComponent(nick)+'-'+encodeURIComponent(tag);link.hidden=false;}if(!row){status.textContent='Ainda não há uma consulta oficial registrada para sua conta.';return;}
  const labels={IRON:'Ferro',BRONZE:'Bronze',SILVER:'Prata',GOLD:'Ouro',PLATINUM:'Platina',EMERALD:'Esmeralda',DIAMOND:'Diamante',MASTER:'Mestre',GRANDMASTER:'Grão-Mestre',CHALLENGER:'Desafiante',UNRANKED:'Sem classificação'};
  const add=(label,value)=>{const el=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('strong');small.textContent=label;strong.textContent=String(value??'—');el.append(small,strong);grid.append(el);};
  grid.replaceChildren();add('Solo/Duo',[labels[row.rank_tier]||'Não informado',row.division].filter(Boolean).join(' '));add('PDL',row.rank_tier==='UNRANKED'?'—':row.lp);
  if(row.wins!=null&&row.losses!=null){add('Vitórias / derrotas',row.wins+' / '+row.losses);const games=row.wins+row.losses;add('Taxa de vitória',games?Math.round(row.wins*100/games)+'%':'—');}
  if(row.flex_tier!=null)add('Flex',[labels[row.flex_tier]||row.flex_tier,row.flex_division].filter(Boolean).join(' '));
  if(row.summoner_level!=null)add('Nível da conta',row.summoner_level);
  if(row.flex_lp!=null&&row.flex_tier!=='UNRANKED')add('PDL Flex',row.flex_lp);
  grid.hidden=false;status.textContent=row.synced_at?'Última consulta válida: '+new Date(row.synced_at).toLocaleString('pt-BR'):'Consulta oficial registrada.';
  try{
   const history=await a.call('/rest/v1/cmim_riot_history?select=synced_at,rank_tier,division,lp&profile_id=eq.'+encodeURIComponent(user.id)+'&order=synced_at.desc&limit=365',{secure:true});
   const host=$('cmim-riot-history-table'),caption=$('cmim-riot-history-status');host.replaceChildren();
   if(!history?.length){caption.textContent='Nenhuma evolução registrada ainda.';return;}
   const order=['UNRANKED','IRON','BRONZE','SILVER','GOLD','PLATINUM','EMERALD','DIAMOND','MASTER','GRANDMASTER','CHALLENGER'],divisions=['IV','III','II','I'];
   const score=x=>order.indexOf(x.rank_tier)*10000+(divisions.indexOf(x.division)+1)*1000+Number(x.lp||0);
   const peak=history.reduce((best,x)=>score(x)>score(best)?x:best,history[0]);
   caption.textContent='Maior elo nas últimas '+history.length+' consultas: '+(labels[peak.rank_tier]||peak.rank_tier)+' '+(peak.division||'')+' · '+peak.lp+' PDL.';
   const table=document.createElement('table');table.className='cmim-table';const head=document.createElement('thead'),tr=document.createElement('tr');for(const h of ['Data','Elo','PDL']){const th=document.createElement('th');th.textContent=h;tr.append(th);}head.append(tr);table.append(head);
   const tbody=document.createElement('tbody');for(const x of history.slice(0,30)){const row=document.createElement('tr');for(const v of [new Date(x.synced_at).toLocaleDateString('pt-BR'),(labels[x.rank_tier]||x.rank_tier)+' '+(x.division||''),x.rank_tier==='UNRANKED'?'—':x.lp]){const td=document.createElement('td');td.textContent=String(v);row.append(td);}tbody.append(row);}table.append(tbody);host.append(table);
  }catch{$('cmim-riot-history-status').textContent='Histórico ainda indisponível.';}
 }catch{status.textContent='Não foi possível consultar o elo oficial agora. Nenhuma classificação foi alterada.';}
}
function init(){void load();$('cmim-riot-reload')?.addEventListener('click',load);$('cmim-riot-refresh')?.addEventListener('click',async e=>{
 const button=e.currentTarget,request=$('cmim-riot-request');button.disabled=true;
 try{await window.CMIMAuth.call('/functions/v1/cmim-riot-sync',{method:'POST',secure:true,body:{action:'enqueue'}});request.textContent='Solicitação enviada. A fila processará a conta; recarregue os dados depois.';}
 catch(err){request.textContent=err.message;}finally{button.disabled=false;}
 });}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();