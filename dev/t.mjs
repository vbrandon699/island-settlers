// End-to-end test of online play against dev/pg-shim.mjs (real schema.sql in a local Postgres). N=3..6 players, TURNS=n.
// Serve a copy of the site whose Supabase script tag is swapped for dev/mock-supabase.js on :8123, then: node dev/t.mjs
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { execSync } from 'node:child_process';
const B='http://localhost:8123/';
const psql=q=>execSync(`${process.env.PSQL||'psql -h /tmp/pg -p 5433 -U postgres -d t1'} -tAq -c "${q.replace(/"/g,'\\"')}"`).toString().trim();
const br=await chromium.launch();
const ctx=await br.newContext({viewport:{width:1300,height:850}});
const errs=[];const pages={};
async function open(u,url){const p=await ctx.newPage();p.on('pageerror',e=>errs.push(u+': '+e.message));p.on('console',m=>{if(m.type()=='error')errs.push(u+' console: '+m.text())});await p.goto(B+url+(url.includes('?')?'&':'?')+'as='+u);pages[u]=p;return p}
const hl=(p,sel,i)=>p.evaluate(([sel,i])=>{const a=document.querySelectorAll(sel),e=a[i==null?Math.random()*a.length|0:i];if(e&&myTurn())click(e.dataset.a,e.dataset.i);return !!e},[sel,i]);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const p1=await open('u1','index.html');await sleep(500);
if(process.env.N>4)await p1.selectOption('#c-max','6');await p1.click('text=Create room');await p1.waitForURL(/game.html/);await sleep(500);
const code=new URL(p1.url()).searchParams.get('code');console.log('code',code);
await open('u2','index.html?join='+code);await pages.u2.waitForURL(/game.html/);
for(const u of ['u2','u3','u4','u5','u6'].slice(1,(+process.env.N||3)-1)){await open(u,'index.html?join='+code);await pages[u].waitForURL(/game.html/)}await sleep(800);
await p1.click('text=Start game');await sleep(1200);
const U=['u1','u2','u3','u4','u5','u6'].slice(0,+process.env.N||3);
const st=async u=>pages[u].evaluate(()=>({t:G.t,me:ME,mode:G.mode,phase:G.phase,ver:VER,win:G.win,offer:!!G.offer,disq:G.disq}));
async function active(){for(let k=0;k<20;k++){for(const u of U){const s=await st(u);if(s.t==s.me)return u}await sleep(300)}throw 'no active'}
for(let k=0;k<15;k++){const u=await active();if((await st(u)).phase!='order')break;await pages[u].click('#dice');await sleep(1800)}
console.log('turn order',await p1.evaluate(()=>G.P.map(q=>q.n)));
for(let k=0;k<2*U.length;k++){const u=await active();const p=pages[u];
 for(const sel of ['circle.hl','line.hl']){await p.waitForSelector(sel,{timeout:5000}).catch(()=>{});const n=await p.locator(sel).count();if(!n){console.log('no spots',sel,u);break}await p.locator(sel).nth(Math.random()*n|0).click({force:true});await sleep(700)}}
await sleep(1000);
const gid=psql(`select id from games where code='${code}'`);
console.log('secret hands after setup',psql(`select hands from game_secrets where game_id='${gid}'`));
// Give everyone plenty of cards so dev cards, monopoly and stealing get exercised
psql(`update game_secrets set hands=(select jsonb_object_agg(k, jsonb_build_object('res','{"wood":4,"brick":4,"sheep":6,"wheat":6,"ore":6}'::jsonb,'dev',v->'dev')) from jsonb_each(hands) e(k,v)) where game_id='${gid}'`);
for(const u of U){await pages[u].evaluate(()=>reload(true))}await sleep(800);
let sbp=0,sevens=0,trades=0,devs=0;
for(let turn=0;turn<(+process.env.TURNS||18);turn++){const u=await active();const p=pages[u];
 if((await st(u)).win!=null)break;
 if((await st(u)).phase=='sbp'){sbp++;await p.locator('#L button',{hasText:'Done building'}).click();await sleep(1000);turn--;continue}
 await p.click('#dice');await sleep(1600);
 for(let guard=0;guard<10;guard++){let did=false;for(const v of U){const q=pages[v];const s=await st(v);
   if(s.mode=='discard'&&s.disq.includes(s.me)){sevens++;await q.evaluate(()=>{const need=M.need;let k=0;for(const r of R5)while(M.s[r]<M.max[r]&&k<need){M.s[r]++;k++}pdone()});did=true;await sleep(800)}}
  if(!did)break}
 let s=await st(u);
 if(s.mode=='rob'){const n=await p.locator('polygon.hl').count();await hl(p,'polygon.hl');await sleep(500);
  if(await p.locator('#mo button:has-text("cards")').count())await p.locator('#mo button:has-text("cards")').first().click();await sleep(900)}
 // buy a dev card, then play any playable one
 const bd=p.locator('#L button',{hasText:'Buy'});if(await bd.count()&&await bd.isEnabled()){await bd.click();devs++;await sleep(900)}
 const pc=p.locator('#B .dc:not(.off)');if(await pc.count()){const t=await pc.first().innerText();await pc.first().click();await sleep(600);console.log(u,'played',t.split('\n')[0]);
  if(t.includes('Monopoly'))await p.locator('#mo button',{hasText:'ore'}).click();
  if(t.includes('Plenty')){await p.evaluate(()=>{M.s.wood=1;M.s.brick=1;pdone()})}
  if(t.includes('Knight')){await sleep(300);const n=await p.locator('polygon.hl').count();if(n){await hl(p,'polygon.hl');await sleep(500);if(await p.locator('#mo button:has-text("cards")').count())await p.locator('#mo button:has-text("cards")').first().click()}}
  if(t.includes('Road Building')){for(let i=0;i<2;i++){const n=await p.locator('line.hl').count();if(n)await hl(p,'line.hl',0);await sleep(500)}}
  await sleep(900)}
 for(const b of ['City','Settlement','Road']){const btn=p.locator('#L button',{hasText:b});if(await btn.isEnabled()){await btn.click();const sel=b=='Road'?'line.hl':'circle.hl';const n=await p.locator(sel).count();if(n){await hl(p,sel,0);await sleep(700)}else await btn.click()}}
 if(turn%3==0){const ok=await p.evaluate(()=>{const r=cur().res,a=[...R5].sort((x,y)=>r[y]-r[x]);if(!r[a[0]])return false;T={g:zero(),r:zero()};T.g[a[0]]=1;T.r[a[4]]=1;offerAll();return true});
  if(ok){trades++;await sleep(1000);let first=true;for(const v of U){if(v==u)continue;const q=pages[v];const acc=q.locator('#mo button:has-text("Accept")');
    if(await acc.count()&&await acc.isVisible()){if(!first&&await acc.isEnabled())await acc.click();else await q.locator(`#mo button:has-text("Decline")`).click();first=false;await sleep(900)}}
   const s2=await st(u);if(s2.offer){await p.locator('text=Cancel offer').click();await sleep(600)}}}
 if((await st(u)).win!=null)break;
 await p.locator('#L button',{hasText:'End turn'}).click();await sleep(1000);
 // snooping checks each turn, from every seat
 for(const v of U){const leak=await pages[v].evaluate(()=>{const o=[];G.P.forEach((q,i)=>{if(i!=ME&&G.win==null){if(sum(q.res))o.push('res '+i);if(q.dev.some(d=>d.t!='?'))o.push('dev '+i)}});if(G.win==null&&G.deck.some(d=>d!='?'))o.push('deck');
   if(JSON.stringify(G.log).includes('You stole')&&G.log.some(x=>typeof x=='object'&&x.p!=ME&&x.x))o.push('plog');return o});if(leak.length)console.log('LEAK in view',v,leak)}
}
await sleep(1000);
{for(let k=0;k<8;k++){const a=await active();if((await st(a)).phase!='sbp')break;await pages[a].locator('#L button',{hasText:'Done building'}).click();await sleep(1000)}
 const u=await active();const t=await pages[u].evaluate(()=>SEATS[ME]);console.log('winner-to-be',u,(await st(u)).phase);
 psql(`update game_secrets set hands=jsonb_set(jsonb_set(hands,'{${t},dev}','[{"t":"vp","f":0},{"t":"vp","f":0},{"t":"vp","f":0},{"t":"vp","f":0},{"t":"vp","f":0},{"t":"vp","f":0},{"t":"vp","f":0},{"t":"vp","f":0}]'),'{${t},res}','{"wood":3,"brick":3,"sheep":3,"wheat":3,"ore":3}') where game_id='${gid}'`);
 await pages[u].evaluate(()=>reload(true));await sleep(800);
 if((await st(u)).phase=='roll'){await pages[u].click('#dice');await sleep(1800)}
 for(const v of U){const s=await st(v);if(s.mode=='discard'&&s.disq.includes(s.me)){await pages[v].evaluate(()=>{const need=M.need;let k=0;for(const r of R5)while(M.s[r]<M.max[r]&&k<need){M.s[r]++;k++}pdone()});await sleep(800)}}
 if((await st(u)).mode=='rob'){await pages[u].locator('polygon.hl').first().click({force:true});await sleep(500);if(await pages[u].locator('#mo button:has-text("cards")').count())await pages[u].locator('#mo button:has-text("cards")').first().click();await sleep(800)}
 await pages[u].evaluate(()=>{T={g:zero(),r:zero()};const r=R5.find(r=>cur().res[r]>=4);if(r){T.g[r]=4;T.r[r=='ore'?'wood':'ore']=1;bankT()}else bld('road')});await sleep(1500);
 for(const v of U)console.log('after win',v,JSON.stringify(await pages[v].evaluate(()=>({win:G.win,status:STATUS,recap:!!document.querySelector('#mo .rc')||$('mc').className,others:G.P.map(q=>sum(q.res)+'/'+q.dev.map(d=>d.t).join(''))}))));
}
// what a snooper can read straight from the database
const raw=await pages.u2.evaluate(async()=>{const r=await fetch('http://localhost:8124/games?id='+GID,{headers:{'x-as':'u2'}}).then(r=>r.json());return JSON.stringify(r.data[0].state)});
const st0=JSON.parse(raw);console.log('raw table: hands all zero?',st0.P.every(p=>R5s(p.res)==0),'dev lists empty?',st0.P.every(p=>!p.dev.length),'deck empty?',!st0.deck.length,'private log text?',raw.includes('You stole'), 'status', st0.win);
function R5s(o){return Object.values(o).reduce((a,b)=>a+b,0)}
const sec=await pages.u2.evaluate(async()=>fetch('http://localhost:8124/sql',{method:'POST',headers:{'x-as':'u2'},body:JSON.stringify({q:'select * from game_secrets'})}).then(r=>r.json()));
console.log('read game_secrets as player:',JSON.stringify(sec).slice(0,120));
const views=await Promise.all(U.map(u=>pages[u].evaluate(()=>({me:ME,ver:VER,mine:G.P[ME].res,dev:G.P[ME].dev.map(d=>d.t),counts:G.P.map((q,i)=>nres(i))}))));
console.log(JSON.stringify(views));
console.log('secret',psql(`select hands from game_secrets where game_id='${gid}'`));
console.log('sbp turns',sbp,'sevens',sevens,'trades',trades,'devs bought',devs);
console.log('log tail:',(await p1.evaluate(()=>G.log.slice(0,14).map(x=>typeof x=='string'?x.replace(/<[^>]+>/g,''):JSON.stringify(x)))).join(' | '));
console.log('u-private:',(await Promise.all(U.map(u=>pages[u].evaluate(()=>G.log.filter(x=>typeof x=='object'&&x.x).map(x=>x.x.replace(/<[^>]+>/g,'')).slice(0,3))))).join(' || '));
for(const u of U)await pages[u].screenshot({path:`/tmp/pwt/${u}.png`});
console.log('ERRORS',errs);
await br.close();
