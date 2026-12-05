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
