// Turn timer with private hands: a 6-second limit, nobody clicks, so every step times out (forced 7s check random discards).
// Same setup as dev/t.mjs. Run: node dev/t-timer.mjs   (N=5 for a 5-player expansion room with the special building phase)
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { execSync } from 'node:child_process';
const B='http://localhost:8123/',psql=q=>execSync(`${process.env.PSQL||'psql -h /tmp/pg -p 5433 -U postgres -d t1'} -tAq -c "${q.replace(/"/g,'\\"')}"`).toString().trim();
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:850}});const errs=[],pages={};
async function open(u,url){const p=await ctx.newPage();p.on('pageerror',e=>errs.push(u+': '+e.message));p.on('console',m=>{if(m.type()=='error')errs.push(u+' console: '+m.text())});await p.goto(B+url+(url.includes('?')?'&':'?')+'as='+u);pages[u]=p;return p}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const p1=await open('u1','index.html');await sleep(500);if(process.env.N>4)await p1.selectOption('#c-max','6');await p1.click('text=Create room');await p1.waitForURL(/game.html/);await sleep(500);
const code=new URL(p1.url()).searchParams.get('code');await p1.goto(B+'game.html?code='+code+'&tl=6&as=u1');
for(const u of ['u2','u3','u4','u5','u6'].slice(0,(+process.env.N||3)-1)){await open(u,'index.html?join='+code);await pages[u].waitForURL(/game.html/)}await sleep(800);
await p1.click('text=Start game');await sleep(1000);
const gid=psql(`select id from games where code='${code}'`);let rich=false,leaks=[];
for(let s=0;s<140;s+=4){await sleep(4000);if(rich&&psql(`select state->'stats'->>'7' from games where id='${gid}'`))for(const u in pages)await pages[u].evaluate(()=>{if(window.R0)Math.random=window.R0});
 if(!rich&&psql(`select state->>'phase' from games where id='${gid}'`)=='roll'){rich=true;for(const u in pages)await pages[u].evaluate(()=>{let k=0;const o=Math.random;window.R0=o;Math.random=()=>(k++%2?0.6:0.4)});psql(`update game_secrets set hands=(select jsonb_object_agg(k, jsonb_build_object('res','{"wood":3,"brick":3,"sheep":3,"wheat":3,"ore":3}'::jsonb,'dev',v->'dev')) from jsonb_each(hands) e(k,v)) where game_id='${gid}'`);for(const u in pages)await pages[u].evaluate(()=>reload(true))}
 for(const u in pages){const l=await pages[u].evaluate(()=>{const o=[];if(!G)return o;G.P.forEach((q,i)=>{if(i!=ME&&G.win==null){if(sum(q.res)>0)o.push('res'+i);if(q.dev.some(d=>d.t!='?'))o.push('dev'+i)}});return o});if(l.length)leaks.push(u+':'+l)}}
const log=psql(`select string_agg(x#>>'{}',' | ') from games, jsonb_array_elements(state->'log') x where id='${gid}' and jsonb_typeof(x)='string'`).replace(/<[^>]+>/g,'');
console.log('version',psql(`select version||' '||(state->>'phase') from games where id='${gid}'`));
console.log('timeouts:',(log.match(/ran out of time/g)||[]).length,'discards:',(log.match(/discarded \d+ cards at random/g)||[]).length,'steals:',(log.match(/stole a card/g)||[]).length);
console.log('hands',psql(`select hands from game_secrets where game_id='${gid}'`));
const bank=JSON.parse(psql(`select state->'bank' from games where id='${gid}'`)),h=JSON.parse(psql(`select hands from game_secrets where game_id='${gid}'`));
const tot={};for(const r in bank)tot[r]=bank[r]+Object.values(h).reduce((a,x)=>a+x.res[r],0);console.log('bank+hands per resource (should be 19 except where rich-injected):',JSON.stringify(tot));
console.log('private log',psql(`select plog from game_secrets where game_id='${gid}'`).replace(/<[^>]+>/g,''));
console.log('views',JSON.stringify(await Promise.all(Object.keys(pages).map(u=>pages[u].evaluate(()=>({me:ME,v:VER,c:G.P.map((q,i)=>nres(i))}))))));
console.log('LEAKS',leaks.slice(0,5),'ERRORS',errs.slice(0,8));await br.close();
