import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../public/draft.html',import.meta.url),'utf8');
const script=html.match(/<script>\s*(const lanes=[\s\S]*?)<\/script>/)?.[1];
assert.ok(script,'Script principal do draft não encontrado');
const identity=script.slice(script.indexOf('function identityKey('),script.indexOf('async function loadRegisteredPlayers('));
const parser=script.slice(script.indexOf('function parseRosterEntry('),script.indexOf('function importText('));
const {resolvePlayer,parseRosterEntry}=vm.runInNewContext(identity+'\n'+parser+'\n({resolvePlayer,parseRosterEntry})');
const roster=[
 {id:'a',nick:'Foo Bar',tag:'BR1'},
 {id:'b',nick:'FooBar',tag:'BR1'},
 {id:'c',nick:'Foo Bar',tag:'BR2'},
 {id:'d',nick:'Fóo Bar',tag:'L 9'}
];
test('script completo do draft tem sintaxe válida',()=>assert.doesNotThrow(()=>new vm.Script(script)));
test('Riot IDs preservam espaços, acentos e tags',()=>{
 for(const [input,id] of [['Foo Bar#BR1','a'],['FooBar','b'],['foo bar#br2','c'],['Fóo Bar#L 9','d']]){
  const r=resolvePlayer(input,roster);
  assert.equal(r.kind,'registered');assert.equal(r.profile.id,id);
 }
});
test('ambiguidade, tag incorreta e Riot ID inválido não selecionam perfil',()=>{
 for(const [input,kind] of [['Foo Bar','ambiguous'],['Foo Bar#WRONG','guest'],['Fóo Bar#L9','guest'],['Foo Bar#','invalid'],['Foo Bar##BR1','invalid']]){
  const r=resolvePlayer(input,roster);
  assert.equal(r.kind,kind);assert.equal(r.profile,undefined);
 }
});
test('importação separa tiers, prioridade e observações do nick',()=>{
 for(const [input,nick,tier] of [['Jitter [A+] quero ir ad','Jitter','A+'],['Nakata [A +] (%)','Nakata','A+'],['Kaiser [Sem tier]','Kaiser','B'],['Gato#L 9 [Tier B+]','Gato#L 9','B+'],['Julin the best millio bts tier D=S','Julin the best millio bts tier D=S','B'],['Foo tier=S','Foo','S'],['Davi (%) [A+]','Davi','A+']]){
  const r=parseRosterEntry(input);assert.equal(r.nick,nick);assert.equal(r.tier,tier);
 }
});
test('draft valida duplicidade pelo UUID e transfere UUIDs por posição',()=>{
 assert.match(script,/key=r\.kind==='registered'\?'id:'\+r\.profile\.id/);
 assert.match(script,/profileIds:lanes\.map\(l=>team\[l\]\?\.profileId\|\|null\)/);
 assert.match(script,/riotIds:lanes\.map\(l=>team\[l\]\?\.riotId\|\|null\)/);
});

test('capitães em lanes diferentes preservam as cinco posições e não duplicam jogadores',()=>{
 const declarations=script.slice(0,script.indexOf('function identityKey('));
 const logic=script.slice(script.indexOf('function snakeOrder('),script.indexOf('function renderArena('));
 const run=vm.runInNewContext(declarations+logic+`
 (n,style,pattern,seed)=>{
  let rng=seed;const random=()=>((rng=(rng*1664525+1013904223)>>>0)/4294967296);
  mode=n;first=seed%n;draftStyle=style;
  players=Object.fromEntries(lanes.map(l=>[l,Array.from({length:n},(_,i)=>({nick:l+i,tier:'A'}))]));
  picks=[];
  const pool=lanes.flatMap(lane=>players[lane].map((_,index)=>({lane,index})));
  captainSlots=pattern==='lane'?players.MID.map((_,index)=>({lane:'MID',index})):Array.from({length:n},()=>pool.splice(Math.floor(random()*pool.length),1)[0]);
  autoAssign();
  let steps=0;
  while(!nextTurn().done){
   const options=available();
   if(!options.length||steps++>20)throw Error('Draft sem escolhas válidas');
   const p=options[Math.floor(random()*options.length)],team=nextTurn().current;
   picks.push({lane:p.lane,index:p.index,team:n===2&&style==='confusion'&&random()<.5?1-team:team,auto:false});
   autoAssign();
  }
  const result=assigned();
  return {teamSizes:result.map(t=>Object.keys(t).length),captains:result.map(t=>Object.values(t).filter(p=>p.captain).length),unique:new Set(result.flatMap(t=>Object.values(t).map(p=>p.nick))).size,preserved:captainSlots.every(({lane,index},team)=>result[team][lane].nick===players[lane][index].nick&&result[team][lane].captain)};
 }`);
 for(const n of [2,4])for(const style of n===2?['snake','alternate','reverse','blocks','confusion','random']:['snake'])for(const pattern of ['lane','tier'])for(let seed=1;seed<=20;seed++){
  const result=run(n,style,pattern,seed);
  assert.ok(result.teamSizes.every(s=>s===5));
  assert.ok(result.captains.every(s=>s===1));
  assert.equal(result.unique,n*5);
  assert.ok(result.preserved);
 }
});
test('seleção por tier exige capitães distintos e elegíveis',()=>{
 const declarations=script.slice(0,script.indexOf('function identityKey('));
 const logic=script.slice(script.indexOf('function tierCandidates('),script.indexOf('function renderSetup('));
 const run=vm.runInNewContext(declarations+logic+`
 (criterion,keys)=>{
  players.TOP[0]={nick:'Top A',tier:'A'};
  players.JG[1]={nick:'Jg A',tier:'A'};
  players.MID[0]={nick:'Mid B',tier:'B'};
  tierCaptainSelections=keys;
  return resolveCaptainSlots();
 }`,{document:{getElementById(id){return {value:id==='captain-criterion'?'tier':'A'}}}});
 assert.equal(JSON.stringify(run('tier',['TOP:0','JG:1'])),JSON.stringify([{lane:'TOP',index:0},{lane:'JG',index:1}]));
 assert.equal(run('tier',['TOP:0','TOP:0']),null);
 assert.equal(run('tier',['TOP:0','MID:0']),null);
 assert.equal(run('tier',['TOP:0','']),null);
});
