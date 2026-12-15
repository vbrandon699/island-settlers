// Run like dev/t.mjs: node dev/t-reconnect.mjs
// Reconnect: offline move is retried; closing and reopening from the dashboard restores the seat and hand.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { execSync } from 'node:child_process';
const B='http://localhost:8123/',psql=q=>execSync(`psql -h /tmp/pg -p 5433 -U postgres -d t1 -tAq -c "${q.replace(/"/g,'\\"')}"`).toString().trim();
const br=await chromium.launch();const errs=[],pages={},ctxs={};const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function open(u,url){const ctx=ctxs[u]||(ctxs[u]=await br.newContext({viewport:{width:1200,height:800}}));const p=await ctx.newPage();p.on('pageerror',e=>errs.push(u+': '+e.message));p.on('console',m=>{if(m.type()=='error'&&!/Failed to (load|fetch)|ERR_INTERNET/.test(m.text()))errs.push(u+' console: '+m.text())});await p.goto(B+url+(url.includes('?')?'&':'?')+'as='+u);pages[u]=p;return p}
const p1=await open('u1','index.html');await sleep(500);await p1.click('text=Create room');await p1.waitForURL(/game.html/);const code=new URL(p1.url()).searchParams.get('code');
for(const u of ['u2','u3']){await open(u,'index.html?join='+code);await pages[u].waitForURL(/game.html/)}await sleep(800);await p1.click('text=Start game');await sleep(1200);
const U=['u1','u2','u3'],st=u=>pages[u].evaluate(()=>({t:G.t,me:ME,mode:G.mode,phase:G.phase,ver:VER}));
async function active(){for(let k=0;k<30;k++){for(const u of U){const s=await st(u);if(s.t==s.me)return u}await sleep(300)}throw 'no active'}
for(let k=0;k<15;k++){const u=await active();if((await st(u)).phase!='order')break;await pages[u].click('#dice');await sleep(1800)}
for(let k=0;k<6;k++){const u=await active();const p=pages[u];for(const sel of ['circle.hl','line.hl']){await p.waitForSelector(sel,{state:'attached',timeout:5000});const n=await p.locator(sel).count();await p.locator(sel).nth(Math.random()*n|0).click({force:true});await sleep(700)}}
await sleep(1000);const a=await active(),others=U.filter(u=>u!=a);console.log('active',a,(await st(a)).phase);
// 1. active player drops offline and rolls
await ctxs[a].setOffline(true);await sleep(500);const v0=+psql(`select version from games where code='${code}'`);
console.log('modal:',await pages[a].evaluate(()=>$('mo').style.display+' '+$('mc').innerText.slice(0,200)));await pages[a].click('#dice',{timeout:4000}).catch(e=>console.log('click blocked'));await sleep(2500);
console.log('banner while offline:',await pages[a].evaluate(()=>$('net').style.display+' '+$('net').textContent),'db version still',psql(`select version from games where code='${code}'`),'(was',v0+')');
await ctxs[a].setOffline(false);await sleep(5000);
const v1=+psql(`select version from games where code='${code}'`);console.log('after reconnect db version',v1,'phase',psql(`select state->>'phase' from games where code='${code}'`),'banner',await pages[a].evaluate(()=>$('net').style.display));
console.log('others see roll:',await Promise.all(others.map(u=>pages[u].evaluate(()=>G.phase+' v'+VER))));
// 2. a non-active player closes the tab; others should see them offline; they reopen from the dashboard
const b=others[0];const handB=psql(`select hands->'00000000-0000-0000-0000-00000000000${b.slice(1)}'->'res' from game_secrets s join games g on g.id=s.game_id where code='${code}'`);
await pages[b].close();await sleep(7000);
console.log('presence after close (from',a+'):',await pages[a].evaluate(()=>document.querySelector('#pl')?.innerText.replace(/\s+/g,' ').slice(0,300)));
const pb=await open(b,'index.html');await sleep(1500);console.log('dashboard games:',await pb.locator('#mygames').innerText());
await pb.locator('#mygames a',{hasText:'Open'}).first().click();await pb.waitForURL(/game.html/);await sleep(1500);
const vb=await pb.evaluate(()=>({me:ME,seat:SEATS[ME],res:G.P[ME].res,phase:G.phase,v:VER}));console.log('rejoined',JSON.stringify(vb),'server hand',handB);
// 3. rejoin by room link while game running
const pc=await open(others[1],'index.html?join='+code);await pc.waitForURL(/game.html/);await sleep(1200);console.log('rejoin via link me',await pc.evaluate(()=>ME+' '+G.phase));
// 4. a stranger cannot join a started game
const px=await open('u6','index.html?join='+code);await sleep(2000);console.log('stranger url',px.url().replace(B,''),await px.evaluate(()=>document.body.innerText.match(/already started[^\n]*/)?.[0]||''));
console.log('ERRORS',errs);await br.close();
