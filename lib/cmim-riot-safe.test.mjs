import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Riot sync preserves CMIM council tier',()=>{const s=read('supabase/functions/cmim-riot-tiers/index.ts');assert.match(s,/JSON\.stringify\(\{current_elo:u\.elo, updated_at/);assert.doesNotMatch(s,/current_elo:u\.elo, tier:/);assert.match(s,/suggestedTier:u\.tier/);});
test('profile uses official snapshots and never invents ranks',()=>{const s=read('public/cmim-riot-profile.js');assert.match(s,/cmim_riot_rank_snapshots/);assert.match(s,/Ainda não há uma consulta oficial/);});

test('worker keeps official history and private queue separate',()=>{const s=read('supabase/sql/2026-12-02-riot-sync-queue.sql');assert.match(s,/enable row level security/);assert.match(s,/interval '30 minutes'/);assert.match(s,/interval '24 hours'/);assert.match(s,/for update skip locked/);assert.doesNotMatch(s,/update public\.cmim_profiles set tier/);});
