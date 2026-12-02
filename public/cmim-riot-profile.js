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
  const row=rows?.[0];if(!row){status.textContent='Ainda não há uma consulta oficial registrada para sua conta.';return;}
  const labels={IRON:'Ferro',BRONZE:'Bronze',SILVER:'Prata',GOLD:'Ouro',PLATINUM:'Platina',EMERALD:'Esmeralda',DIAMOND:'Diamante',MASTER:'Mestre',GRANDMASTER:'Grão-Mestre',CHALLENGER:'Desafiante',UNRANKED:'Sem classificação'};
  const add=(label,value)=>{const el=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('strong');small.textContent=label;strong.textContent=String(value??'—');el.append(small,strong);grid.append(el);};
  grid.replaceChildren();add('Solo/Duo',[labels[row.rank_tier]||'Não informado',row.division].filter(Boolean).join(' '));add('PDL',row.rank_tier==='UNRANKED'?'—':row.lp);
  if(row.wins!=null&&row.losses!=null){add('Vitórias / derrotas',row.wins+' / '+row.losses);const games=row.wins+row.losses;add('Taxa de vitória',games?Math.round(row.wins*100/games)+'%':'—');}
  if(row.flex_tier!=null)add('Flex',[labels[row.flex_tier]||row.flex_tier,row.flex_division].filter(Boolean).join(' '));
  grid.hidden=false;status.textContent=row.synced_at?'Última consulta válida: '+new Date(row.synced_at).toLocaleString('pt-BR'):'Consulta oficial registrada.';
 }catch{status.textContent='Não foi possível consultar o elo oficial agora. Nenhuma classificação foi alterada.';}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',load,{once:true});else load();
})();