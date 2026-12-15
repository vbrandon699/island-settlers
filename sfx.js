// Sound effects and "your turn" alerts for game.html.
// Every sound is synthesized live with the Web Audio API: there are no audio files.
// Settings are saved per browser: 'mute' (sound off) and 'alerts' (browser notifications on).
let AC,MASTER,MUTE=localStorage.getItem('mute')=='1',ALERTS=localStorage.getItem('alerts')=='1';

function ac(){if(!AC){AC=new(window.AudioContext||window.webkitAudioContext)();MASTER=AC.createGain();MASTER.gain.value=.7;MASTER.connect(AC.destination)}
 if(AC.state=='suspended')AC.resume();return AC}
// Browsers only allow sound after the player has clicked or tapped once; unlock the audio on the first gesture.
['pointerdown','keydown'].forEach(e=>addEventListener(e,()=>{if(!MUTE)try{ac()}catch(_){}},{once:true,capture:true}));

// One shaped note. o: {type, vol, a (attack), f2 (glide target), lp (lowpass Hz)}
function note(c,t,f,d,o={}){const os=c.createOscillator(),g=c.createGain();os.type=o.type||'sine';os.frequency.setValueAtTime(f,t);
 if(o.f2)os.frequency.exponentialRampToValueAtTime(o.f2,t+d);const v=o.vol||.3,a=o.a||.005;
 g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(v,t+a);g.gain.exponentialRampToValueAtTime(.0001,t+d);
 let n=os;if(o.lp){const f1=c.createBiquadFilter();f1.type='lowpass';f1.frequency.value=o.lp;os.connect(f1);n=f1}
 n.connect(g);g.connect(MASTER);os.start(t);os.stop(t+d+.02)}
// A burst of filtered noise. o: {f (centre Hz), f2 (sweep target), q, vol, type}
function noise(c,t,d,o={}){const n=Math.max(1,c.sampleRate*d|0),b=c.createBuffer(1,n,c.sampleRate),x=b.getChannelData(0);
 for(let j=0;j<n;j++)x[j]=(Math.random()*2-1)*Math.pow(1-j/n,o.pow||2);
 const s=c.createBufferSource(),g=c.createGain(),f=c.createBiquadFilter();f.type=o.type||'bandpass';f.Q.value=o.q||1;
 f.frequency.setValueAtTime(o.f||1500,t);if(o.f2)f.frequency.exponentialRampToValueAtTime(o.f2,t+d);
 g.gain.value=o.vol||.4;s.buffer=b;s.connect(f);f.connect(g);g.connect(MASTER);s.start(t)}
// A bell-like tone: a sine with a quieter, inharmonic overtone.
const bell=(c,t,f,d=.6,v=.22)=>{note(c,t,f,d,{vol:v});note(c,t,f*2.76,d*.5,{vol:v*.25})};
const knock=(c,t,f=220,v=.5)=>{note(c,t,f,.09,{vol:v,f2:f*.6});noise(c,t,.05,{f:f*6,q:2,vol:v*.6})};

const SFX={
 // dice rattle while rolling, then the landing thud
 rattle(c,t){for(let i=0;i<10;i++)noise(c,t+i*.075+Math.random()*.03,.02,{f:1200+Math.random()*2500,vol:.5+Math.random()*.4})},
 land(c,t){note(c,t,180,.2,{vol:.5,f2:60})},
 road(c,t){knock(c,t,240);knock(c,t+.11,200)},
 settle(c,t){knock(c,t,200);bell(c,t+.09,659);bell(c,t+.19,880)},
 city(c,t){knock(c,t,170);[523,659,784,1047].forEach((f,i)=>bell(c,t+.08+i*.09,f,.7,.2))},
 dev(c,t){noise(c,t,.16,{f:900,f2:5000,q:.8,vol:.35,pow:1});noise(c,t+.12,.06,{f:3000,q:2,vol:.2})},
 knight(c,t){[392,523,659].forEach((f,i)=>note(c,t+i*.1,f,i==2?.45:.14,{type:'sawtooth',vol:.12,lp:1800,a:.02}))},
 card(c,t){noise(c,t,.12,{f:1200,f2:4000,vol:.3,pow:1});bell(c,t+.08,784,.4,.15);bell(c,t+.16,1175,.5,.13)},
 robber(c,t){note(c,t,165,.7,{type:'sawtooth',vol:.14,lp:600,f2:110,a:.04});note(c,t+.18,196,.55,{type:'sawtooth',vol:.1,lp:500,f2:131,a:.04});noise(c,t,.5,{f:120,type:'lowpass',vol:.35,pow:1})},
 steal(c,t){noise(c,t,.18,{f:600,f2:6000,q:3,vol:.35,pow:1});note(c,t+.12,1400,.12,{vol:.08,f2:2200})},
 trade(c,t){[2400,3150,2650].forEach((f,i)=>{note(c,t+i*.07,f,.18,{vol:.09});note(c,t+i*.07,f*1.5,.08,{vol:.03})})},
 discard(c,t){note(c,t,523,.16,{type:'triangle',vol:.18});note(c,t+.13,392,.25,{type:'triangle',vol:.18})},
 award(c,t){[523,659,784,988,1319].forEach((f,i)=>bell(c,t+i*.07,f,.6,.16))},
 turn(c,t){bell(c,t,659,.5,.26);bell(c,t+.16,988,.8,.26)},
 offer(c,t){bell(c,t,880,.25,.2);bell(c,t+.14,880,.4,.2)},
 chat(c,t){note(c,t,740,.12,{vol:.12,f2:990})},
 win(c,t){[523,659,784].forEach((f,i)=>note(c,t+i*.13,f,.2,{type:'sawtooth',vol:.11,lp:2200,a:.01}));
  [523,659,784,1047].forEach(f=>note(c,t+.42,f,1.4,{type:'triangle',vol:.12,a:.02}));bell(c,t+.42,2093,1.2,.1)}};
function play(k){if(MUTE||!SFX[k])return;try{const c=ac();SFX[k](c,c.currentTime+.01)}catch(e){}}
// kept for the existing dice code
function snd(){play('rattle')}
function thump(){play('land')}

// ---- Settings buttons on the dice tray ----
function sfxButtons(){const m=$('mu'),b=$('al');if(m){m.textContent=MUTE?'🔇':'🔊';m.title=MUTE?'Sound is off':'Sound is on'}
 if(b){const np=!('Notification' in window),den=!np&&Notification.permission=='denied',on=ALERTS&&!np&&Notification.permission=='granted';
  b.textContent=on?'🔔':'🔕';b.classList.toggle('ask',!np&&!den&&!ALERTS&&localStorage.getItem('alertsAsked')!='1');
  b.title=np?'This browser does not support notifications':den?'Notifications are blocked for this site in your browser settings':on?'You get a notification when it is your turn':'Get a notification when it is your turn'}}
function toggleMute(){MUTE=!MUTE;localStorage.setItem('mute',MUTE?'1':'0');sfxButtons();if(!MUTE)play('chat')}
async function toggleAlerts(){localStorage.setItem('alertsAsked','1');
 if(!('Notification' in window)){toast('This browser does not support notifications');return sfxButtons()}
 if(ALERTS&&Notification.permission=='granted'){ALERTS=false;localStorage.setItem('alerts','0');toast('Turn notifications off');return sfxButtons()}
 if(Notification.permission=='denied'){toast('Notifications are blocked. Allow them for this site in your browser settings.');return sfxButtons()}
 let p=Notification.permission;if(p!='granted')try{p=await Notification.requestPermission()}catch(e){}
 ALERTS=p=='granted';localStorage.setItem('alerts',ALERTS?'1':'0');
 toast(ALERTS?'You will get a notification when it is your turn':'Notifications were not allowed');sfxButtons()}

// ---- "Your turn" alert: chime, flashing tab title, and a notification while the tab is in the background ----
let FLASH=null;const away=()=>document.hidden||!document.hasFocus();
function flashTitle(m){stopFlash();let k=0;FLASH=setInterval(()=>{document.title=++k%2?m:'Island Settlers'},1000);document.title=m}
function stopFlash(){if(FLASH){clearInterval(FLASH);FLASH=null}try{document.title=G&&G.t==ME&&G.win==null&&!TEST?'▶ Your turn · Island Settlers':TEST?'Test game · Island Settlers':'Island Settlers'}catch(e){}}
addEventListener("focus",stopFlash);addEventListener("DOMContentLoaded",sfxButtons);document.addEventListener('visibilitychange',()=>{if(!document.hidden)stopFlash()});
function alertMe(kind,title,body){play(kind);if(TEST)return;
 if(!away()){document.title=kind=='turn'?'▶ Your turn · Island Settlers':'Island Settlers';return}
 flashTitle('▶ '+title);
 if(ALERTS&&'Notification' in window&&Notification.permission=='granted')try{
  const n=new Notification(title,{body,tag:'island-settlers-'+(typeof CODE!='undefined'?CODE:''),renotify:true});
  n.onclick=()=>{window.focus();n.close()};setTimeout(()=>n.close(),30000)}catch(e){}}

// ---- Play the right sound for whatever changed since the last render (works for your moves and other players') ----
let SIG=null;
const tot=(k)=>G.P.reduce((a,p)=>a+(p.s&&p.s[k]||0),0);
function sig(){const C=k=>G.P.reduce((a,p)=>a+p.cnt[k],0),o=G.offer;
 return{g:G.seats?G.seats.join():'',me:ME,road:C('road'),settle:C('settle'),city:C('city'),devb:tot('devb'),
  knight:G.P.reduce((a,p)=>a+(p.k||0),0),play:G.P.reduce((a,p)=>a+Object.values(p.s&&p.s.play||{}).reduce((x,y)=>x+y,0),0),
  rob:G.rob,stole:tot('stole'),trade:tot('bankT')+tot('pT'),disc:tot('disc'),long:G.long,army:G.army,win:G.win,
  mine:G.t==ME&&G.win==null,phase:G.phase,offer:o&&o.to.includes(ME)&&!o.dec.includes(ME)?o.id:null,
  mustDisc:G.mode=='discard'&&!!G.disq&&G.disq.includes(ME)}}
function sfxTick(){if(!G)return;const s=sig(),p=SIG;SIG=s;if(!p||p.g!=s.g)return;
 const who=nm(cur()),n=[];
 if(s.win!=null&&p.win==null){play('win');if(s.win!=ME)alertMe('','Game over',nm(G.P[s.win])+' won the game');return}
 if(s.city>p.city)n.push('city');else if(s.settle>p.settle)n.push('settle');else if(s.road>p.road)n.push('road');
 if(s.devb>p.devb)n.push('dev');
 if(s.knight>p.knight)n.push('knight');else if(s.play>p.play)n.push('card');
 if(s.rob!=p.rob&&p.rob!=null)n.push('robber');
 if(s.stole>p.stole)n.push('steal');
 if(s.trade>p.trade)n.push('trade');
 if(s.disc>p.disc)n.push('discard');
 if(s.long!=p.long&&s.long!=null||s.army!=p.army&&s.army!=null)n.push('award');
 // stagger so two sounds from one move don't blur together
 n.forEach((k,i)=>setTimeout(()=>play(k),i*220));
 if(s.me!=p.me)return; // test mode seat switch, not a real turn change
 if(s.mine&&(!p.mine||s.phase=='sbp'&&p.phase!='sbp'))
  setTimeout(()=>alertMe('turn',s.phase=='sbp'?'Special building phase':s.phase=='order'?'Roll for turn order':s.phase=='setup'?'Your turn to place':'Your turn!',
   s.phase=='setup'?'Place your settlement and road.':s.phase=='sbp'?'You may build now.':`It's your turn in room ${typeof CODE!='undefined'?CODE:''}.`),n.length*220);
 else if(!s.mine&&p.mine&&!FLASH)stopFlash();
 if(s.offer&&s.offer!=p.offer)alertMe('offer','Trade offer',`${who} offered you a trade.`);
 if(s.mustDisc&&!p.mustDisc)alertMe('discard','Discard cards','A 7 was rolled. Choose cards to discard.')}
// incoming chat from someone else
let CHATN=null;
function sfxChat(c){const n=(c||[]).length;if(CHATN!=null&&n>CHATN&&c[n-1].uid!=UID){play('chat');if(away())flashTitle('💬 New message')}CHATN=n}
