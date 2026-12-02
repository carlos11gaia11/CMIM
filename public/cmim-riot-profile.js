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
  if(row.profile_icon_id!=null){const iconCell=document.createElement('div'),label=document.createElement('small');label.textContent='Ícone de invocador';iconCell.append(label);grid.append(iconCell);try{const versions=await fetch('https://ddragon.leagueoflegends.com/api/versions.json').then(r=>r.json());if(Array.isArray(versions)&&/^\d+\.\d+\.\d+$/.test(versions[0])){const img=document.createElement('img');img.src='https://ddragon.leagueoflegends.com/cdn/'+versions[0]+'/img/profileicon/'+Number(row.profile_icon_id)+'.png';img.width=48;img.height=48;img.alt='Ícone de invocador';iconCell.append(img);}}catch{iconCell.append(document.createTextNode('Ícone indisponível'));}}
  grid.hidden=false;status.textContent=row.synced_at?'Última consulta válida: '+new Date(row.synced_at).toLocaleString('pt-BR'):'Consulta oficial registrada.';
  try{
   const history=await a.call('/rest/v1/cmim_riot_history?select=synced_at,rank_tier,division,lp&profile_id=eq.'+encodeURIComponent(user.id)+'&order=synced_at.desc&limit=365',{secure:true});
   const host=$('cmim-riot-history-table'),caption=$('cmim-riot-history-status');host.replaceChildren();
   if(!history?.length){caption.textContent='Nenhuma evolução registrada ainda.';return;}
   const order=['UNRANKED','IRON','BRONZE','SILVER','GOLD','PLATINUM','EMERALD','DIAMOND','MASTER','GRANDMASTER','CHALLENGER'],divisions=['IV','III','II','I'];
   const score=x=>order.indexOf(x.rank_tier)*10000+(divisions.indexOf(x.division)+1)*1000+Number(x.lp||0);
   const peak=row.peak_tier?{rank_tier:row.peak_tier,division:row.peak_division,lp:row.peak_lp}:history.reduce((best,x)=>score(x)>score(best)?x:best,history[0]);
   caption.textContent=(row.peak_tier?'Maior elo desde o início do monitoramento: ':'Maior elo nas consultas disponíveis: ')+(labels[peak.rank_tier]||peak.rank_tier)+' '+(peak.division||'')+' · '+peak.lp+' PDL.';
   const table=document.createElement('table');table.className='cmim-table';const head=document.createElement('thead'),tr=document.createElement('tr');for(const h of ['Data','Elo','PDL']){const th=document.createElement('th');th.textContent=h;tr.append(th);}head.append(tr);table.append(head);
   const tbody=document.createElement('tbody');for(const x of history.slice(0,30)){const row=document.createElement('tr');for(const v of [new Date(x.synced_at).toLocaleDateString('pt-BR'),(labels[x.rank_tier]||x.rank_tier)+' '+(x.division||''),x.rank_tier==='UNRANKED'?'—':x.lp]){const td=document.createElement('td');td.textContent=String(v);row.append(td);}tbody.append(row);}table.append(tbody);const ranked=history.filter(x=>x.rank_tier!=='UNRANKED').reverse();
   if(ranked.length>1){
    const series=ranked.slice(-30),ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 600 180');svg.setAttribute('role','img');svg.setAttribute('aria-label','Evolução relativa de elo nas últimas '+series.length+' consultas válidas');
    const min=Math.min(...series.map(score)),max=Math.max(...series.map(score));const points=series.map((v,i)=>[24+i*552/Math.max(1,series.length-1),150-(score(v)-min)*120/Math.max(1,max-min)]);
    const line=document.createElementNS(ns,'polyline');line.setAttribute('points',points.map(p=>p.join(',')).join(' '));line.setAttribute('fill','none');line.setAttribute('stroke','#ffe134');line.setAttribute('stroke-width','3');svg.append(line);
    for(const [i,xy] of points.entries()){const circle=document.createElementNS(ns,'circle');circle.setAttribute('cx',xy[0]);circle.setAttribute('cy',xy[1]);circle.setAttribute('r','3');circle.setAttribute('fill','#ffe134');const tooltip=document.createElementNS(ns,'title');tooltip.textContent=new Date(series[i].synced_at).toLocaleDateString('pt-BR')+' · '+labels[series[i].rank_tier]+' '+(series[i].division||'')+' · '+series[i].lp+' PDL';circle.append(tooltip);svg.append(circle);}
    const wrap=document.createElement('div');wrap.className='cmim-riot-chart';const heading=document.createElement('p');heading.textContent='Evolução relativa de elo · últimas '+series.length+' consultas';wrap.append(heading,svg);host.append(wrap);
    for(const days of [7,30]){const older=ranked.filter(x=>Date.parse(x.synced_at)<=Date.now()-days*86400000).at(-1);const latest=ranked.at(-1);const summary=document.createElement('p');summary.textContent=older?days+' dias: '+labels[older.rank_tier]+' '+(older.division||'')+' → '+labels[latest.rank_tier]+' '+(latest.division||'')+(older.rank_tier===latest.rank_tier&&older.division===latest.division?' · '+(latest.lp-older.lp>=0?'+':'')+(latest.lp-older.lp)+' PDL':' · mudança de classificação'):days+' dias: histórico insuficiente';host.append(summary);}
   }
   host.append(table);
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