import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const B='http://localhost:8123/';
const br=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const ctx=await br.newContext({viewport:{width:1300,height:850}});
const errs=[];const pages={};
async function open(u,url){const p=await ctx.newPage();p.on('pageerror',e=>errs.push(u+': '+e.message));p.on('console',m=>{if(m.type()=='error')errs.push(u+' console: '+m.text())});await p.goto(B+url+(url.includes('?')?'&':'?')+'as='+u);pages[u]=p;return p}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const p1=await open('u1','index.html');await sleep(300);
await p1.screenshot({path:'/tmp/pwt/dash.png'});
await p1.click('text=Create room');await p1.waitForURL(/game.html/);await sleep(300);
const code=new URL(p1.url()).searchParams.get('code');console.log('code',code);
await open('u2','index.html?join='+code);await pages.u2.waitForURL(/game.html/);
await open('u3','index.html?join='+code);await pages.u3.waitForURL(/game.html/);await sleep(400);
await p1.screenshot({path:'/tmp/pwt/lobby.png'});
await p1.click('text=Start game');await sleep(600);
const U=['u1','u2','u3'];
const st=async u=>pages[u].evaluate(()=>({t:G.t,me:ME,mode:G.mode,phase:G.phase,ver:VER,win:G.win,offer:!!G.offer,disq:G.disq}));
async function active(){for(const u of U){const s=await st(u);if(s.t==s.me)return u}}
// opening roll for turn order
for(let k=0;k<12;k++){const u=await active();if((await st(u)).phase!='order')break;await pages[u].click('#dice');await sleep(1500)}
console.log('turn order',await p1.evaluate(()=>G.P.map(q=>q.n)),await Promise.all(U.map(st)));
// setup
for(let k=0;k<6;k++){const u=await active();const p=pages[u];
 for(const sel of ['circle.hl','line.hl']){const n=await p.locator(sel).count();if(!n){console.log('no spots',sel,u);break}await p.locator(sel).nth(Math.random()*n|0).click({force:true});await sleep(250)}}
await sleep(400);
console.log('after setup',await Promise.all(U.map(st)));
await pages.u2.fill('#ci','hi all');await pages.u2.press('#ci','Enter');await sleep(300);
console.log('chat on u1:',await p1.locator('#ch').innerText());
// turns
let sevens=0,trades=0;
for(let turn=0;turn<24;turn++){const u=await active();const p=pages[u];
 await p.click('#dice');await sleep(1300);
 // handle discards on any page
 for(let guard=0;guard<10;guard++){let did=false;for(const v of U){const q=pages[v];const s=await st(v);
   if(s.mode=='discard'&&s.disq.includes(s.me)){sevens++;await q.evaluate(()=>{const need=M.need;let k=0;for(const r of R5)while(M.s[r]<M.max[r]&&k<need){M.s[r]++;k++}pdone()});did=true;await sleep(300)}}
  if(!did)break}
 let s=await st(u);
 if(s.mode=='rob'){const n=await p.locator('polygon.hl').count();await p.locator('polygon.hl').nth(Math.random()*n|0).click({force:true});await sleep(300);
  if(await p.locator('#mo button:has-text("cards")').count())await p.locator('#mo button:has-text("cards")').first().click();await sleep(300)}
 // try building anything affordable
 for(const b of ['City','Settlement','Road']){const btn=p.locator('#L button',{hasText:b});if(await btn.isEnabled()){await btn.click();const sel=b=='Road'?'line.hl':'circle.hl';const n=await p.locator(sel).count();if(n){await p.locator(sel).nth(0).click({force:true});await sleep(300)}else await btn.click()}}
 // trade offer to all: give 1 of most-held for 1 of least-held
 if(turn%3==0){const ok=await p.evaluate(()=>{const r=cur().res,a=[...R5].sort((x,y)=>r[y]-r[x]);if(!r[a[0]])return false;T={g:zero(),r:zero()};T.g[a[0]]=1;T.r[a[4]]=1;offerAll();return true});
  if(ok){trades++;await sleep(400);let first=true;for(const v of U){if(v==u)continue;const q=pages[v];const acc=q.locator('#mo button:has-text("Accept")');
    if(await acc.count()){if(!first&&await acc.isEnabled())await acc.click();else await q.locator('#mo button:has-text("Decline")').click();first=false;await sleep(400)}}
   const s2=await st(u);if(s2.offer){await p.locator('text=Cancel offer').click();await sleep(300)}}}
 await p.locator('#L button',{hasText:'End turn'}).click();await sleep(400);
}
await sleep(600);
const js=await Promise.all(U.map(u=>pages[u].evaluate(()=>ser())));
console.log('states equal across players:',js.every(x=>x==js[0]),'sevens',sevens,'trades',trades);
console.log(await Promise.all(U.map(st)));
console.log('log tail:',(await p1.evaluate(()=>G.log.slice(0,12).map(x=>x.replace(/<[^>]+>/g,'')))).join(' | '));
for(const u of U)await pages[u].screenshot({path:`/tmp/pwt/${u}.png`});
console.log('ERRORS',errs);
await br.close();
