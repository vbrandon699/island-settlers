// No backend needed: serve the site on :8123 and run node dev/t-testmode.mjs test=4  (or "test=6&exp=1").
// Drive a test-mode game (one device) to a win, using the page's own functions. arg: query e.g. "test=4" or "test=6&exp=1"
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const Q=process.argv[2],B='http://localhost:8123/';const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:850}});
const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()=='error')errs.push(m.text())});
p.on('dialog',d=>d.accept());
await p.goto(B+'game.html?'+Q+'&new=1');await p.waitForTimeout(800);
const sleep=ms=>p.waitForTimeout(ms);const ev=(f,a)=>p.evaluate(f,a);
const st=()=>ev(()=>({t:G.t,me:ME,mode:G.mode,phase:G.phase,win:G.win,offer:!!G.offer,disq:G.disq,free:G.free,rolling:G.rolling,mo:document.querySelector('#mo')?.innerText.slice(0,40)}));
const counts={};const C=k=>counts[k]=(counts[k]||0)+1;
const bankCheck=()=>ev(()=>{const tot={};R5.forEach(r=>tot[r]=G.bank[r]+G.P.reduce((a,q)=>a+q.res[r],0));return tot});
const rc=a=>ev(a=>{const h=document.querySelectorAll(a);if(!h.length)return false;{const e=h[Math.random()*h.length|0];click(e.dataset.a,e.dataset.i)};return true},a);
let guard=0,rich=false,inv=[];
while(guard++<900){const s=await st();if(s.win!=null)break;
 if(s.rolling){await sleep(200);continue}
 if(!s.mode&&(s.phase=='order'||s.phase=='roll')){if(s.phase=='roll'&&!rich){rich=true;await ev(()=>{G.P.forEach(q=>R5.forEach(r=>{q.res[r]+=3;G.bank[r]-=3}));render()})}
   // sometimes play a knight before rolling
   if(s.phase=='roll'&&await ev(()=>!devWhy('knight'))){await ev(()=>devClick('knight'));C('knight-pre');await sleep(200);continue}
   await p.click('#dice');await sleep(1300);C('roll');continue}
 if(s.phase=='setup'){const sel=s.mode=='settle'?'circle.hl':'line.hl';await p.locator(sel).first().waitFor({state:'attached',timeout:3000});const n=await p.locator(sel).count();await p.locator(sel).nth(Math.random()*n|0).click({force:true});await sleep(150);continue}
 if(s.mode=='discard'){await ev(()=>{if(!M||!M.need)openDiscard();const need=M.need;let k=0;for(const r of R5)while(M.s[r]<M.max[r]&&k<need){M.s[r]++;k++}pdone()});C('discard');await sleep(200);continue}
 if(s.mode=='rob'){const ok=await rc('polygon.hl');if(!ok)console.log('ROBFAIL',await ev(()=>JSON.stringify({n:document.querySelectorAll('polygon.hl').length,mt:myTurn(),sp:spots().h.length,rob:G.rob,mo:$('mo').className,mc:$('mc')?.className})));await sleep(300);if(await p.locator('#mo button:has-text("cards")').count()){const vis=await p.locator('#mo button:has-text("cards")').first().isVisible();if(!vis){console.log('STEALHIDDEN',await ev(()=>JSON.stringify({SYNC,ME,t:G.t,mode:G.mode,phase:G.phase,sbq:G.sbq,log:G.log.slice(0,4)})));C('steal-hidden')}else{await p.locator('#mo button:has-text("cards")').first().click();C('steal-choice')}}C('rob');await sleep(200);continue}
 if(s.offer){const r=await ev(()=>{const o=G.offer;if(ME==G.t)return 'self';const ok=R5.every(r=>G.P[ME].res[r]>=o.r[r]);if(ok&&Math.random()<.5){acc();return 'acc'}decl();return 'dec'});C('offer-'+r);if(r=='self'){await ev(()=>cancelOffer());C('cancel')}await sleep(200);continue}
 if(s.free&&s.mode=='road'){if(!await rc('line.hl'))await ev(()=>{G.free=0;G.mode=null;render()});C('freeroad');await sleep(150);continue}
 if(s.mode){await ev(()=>{G.mode=null;render()});continue}
 // main or sbp: try a dev card, build, trade, then end
 if(s.phase=='main'){for(const t of ['mono','yop','road','knight']){if(await ev(t=>!devWhy(t)&&G.P[ME].dev.some(d=>d.t==t&&!d.f),t)){await ev(t=>devClick(t),t);C('play-'+t);await sleep(200);
    if(t=='mono')await ev(()=>mono('ore'));if(t=='yop')await ev(()=>{M.s.wood=1;M.s.brick=1;pdone()});break}}
   const s2=await st();if(s2.mode)continue}
 const did=await ev(()=>{const p=G.P[ME],o=[];
   if(afford(p,'dev')&&G.deck.length&&Math.random()<.6){buyDev();o.push('buy')}
   for(const k of ['city','settle','road']){if(afford(p,k)){G.mode=k;const sp=spots();const l=k=='road'?sp.e:sp.v;if(l.length){click(k=='road'?'e':'v',l[Math.random()*l.length|0]);o.push(k)}else G.mode=null}}
   return o});did.forEach(C);
 if((await st()).win!=null)break;
 if(s.phase=='main'&&Math.random()<.4){const ok=await ev(()=>{const r=cur().res,a=[...R5].sort((x,y)=>r[y]-r[x]);if(!r[a[0]])return 0;T={g:zero(),r:zero()};if(r[a[0]]>=4&&Math.random()<.5){T.g[a[0]]=4;T.r[a[4]]=1;bankT();return 'bank'}T.g[a[0]]=1;T.r[a[4]]=1;offerAll();return 'offer'});if(ok){C('trade-'+ok);continue}}
 const t0=await ev(()=>G.t);await p.locator('#L button',{hasText:s.phase=='sbp'?'Done building':'End turn'}).click();C(s.phase=='sbp'?'sbp-done':'end');await sleep(150);
 const b=await bankCheck();const tot=await ev(()=>G.big?24:19);if(Object.values(b).some(v=>v!=tot))inv.push(JSON.stringify(b));
}
const fin=await ev(()=>({win:G.win,winner:G.win!=null&&G.P[G.win].n,vps:G.P.map((q,i)=>vp(q,i,1)),army:G.army,long:G.long,recap:!!document.querySelector('#mo .rc'),stats:G.stats,turns:Object.values(G.stats||{}).reduce((a,b)=>a+b,0)}));
console.log(Q,JSON.stringify(fin));console.log('actions',JSON.stringify(counts));console.log('bank+hands mismatches',inv.slice(0,5),inv.length);
await p.screenshot({path:'/tmp/pwt/test-'+Q.replace(/\W/g,'')+'.png'});console.log('ERRORS',errs);await br.close();
