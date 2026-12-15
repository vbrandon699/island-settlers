// Fake Supabase for local testing: shared "database" in localStorage, live updates via BroadcastChannel.
(function(){
const q=new URLSearchParams(location.search),AS=q.get('as')||sessionStorage.getItem('as');if(AS)sessionStorage.setItem('as',AS);
const bc=new BroadcastChannel('mockdb'),subs=[];
const db=()=>JSON.parse(localStorage.getItem('games')||'[]'),put=g=>localStorage.setItem('games',JSON.stringify(g));
const users={u1:{id:'u1',email:'ann@x.com',user_metadata:{name:'Ann'}},u2:{id:'u2',is_anonymous:true,user_metadata:{name:'Bob'}},u3:{id:'u3',user_metadata:{name:'Cy'}},u4:{id:'u4',user_metadata:{name:'Dee'}},u5:{id:'u5',user_metadata:{name:'Eve'}},u6:{id:'u6',user_metadata:{name:'Finn'}}};
const me=()=>users[AS];
const mem=g=>g.players.some(p=>p.uid==AS);
function emit(row){bc.postMessage(row);subs.forEach(f=>f({eventType:'UPDATE',new:row}))}
bc.onmessage=e=>{if(e.data&&e.data.pres)return psubs.forEach(f=>f());subs.forEach(f=>f({eventType:'UPDATE',new:e.data}))};
// Presence: each open page writes a heartbeat; pages seen in the last 6 seconds count as online. ?offline=1 stops the heartbeat.
const psubs=[],pres=()=>JSON.parse(localStorage.getItem('pres')||'{}');
function beat(){if(new URLSearchParams(location.search).get('offline'))return;const p=pres();p[AS]=Date.now();localStorage.setItem('pres',JSON.stringify(p));bc.postMessage({pres:1});psubs.forEach(f=>f())}
function upd(id,fn){const a=db(),g=a.find(x=>x.id==id);const r=fn(g);put(a);if(r!==false){const c=JSON.parse(JSON.stringify(g));bc.postMessage(c);setTimeout(()=>subs.forEach(f=>f({eventType:"UPDATE",new:c})),30)};return g}
const RPC={
 create_game:({p_max})=>{const a=db(),g={id:'g'+Date.now(),code:'T'+(Math.random()*1e4|0),host:AS,status:'lobby',players:[{uid:AS,name:me().user_metadata.name}],max_players:p_max,state:null,version:0,chat:[]};a.push(g);put(a);return g},
 join_game:({p_code})=>{const g=db().find(x=>x.code==p_code);if(!g)throw'No game with that code';if(mem(g))return g;if(g.status!='lobby')throw'That game has already started';
  return upd(g.id,g=>{g.players.push({uid:AS,name:me().user_metadata.name});g.version++})},
 start_game:({p_id,p_state})=>upd(p_id,g=>{g.state=JSON.parse(JSON.stringify(p_state));g.status='playing';g.version++}),
 save_state:({p_id,p_version,p_state,p_finished})=>{let v=null;upd(p_id,g=>{if(g.version!=p_version||!mem(g))return false;g.state=p_state;g.version++;if(p_finished)g.status='finished';v=g.version});return v},
 add_chat:({p_id,p_text})=>{upd(p_id,g=>{g.chat.push({uid:AS,name:me().user_metadata.name,t:new Date().toISOString(),x:p_text})})},
 leave_game:()=>null,
 player_history:({p_uid}={})=>{const u=p_uid||AS,h=JSON.parse(localStorage.getItem('history')||'{}');return{uid:u,me:u==AS,name:(users[u]||{user_metadata:{name:'Player'}}).user_metadata.name,since:'2026-12-01T00:00:00Z',games:h[u]||[]}}};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:AS?{user:me()}:null}}),onAuthStateChange:f=>{setTimeout(()=>f('INITIAL_SESSION',AS?{user:me()}:null));return{data:{subscription:{unsubscribe(){}}}}},
  signOut:async()=>{sessionStorage.removeItem('as')},signInAnonymously:async()=>({error:null}),updateUser:async x=>({data:{user:me()}})},
 rpc:async(n,a)=>{await new Promise(r=>setTimeout(r,20));try{return{data:JSON.parse(JSON.stringify(RPC[n](a)??null)),error:null}}catch(e){return{data:null,error:{message:String(e)}}}},
 from:()=>{let f=g=>mem(g);const b={select(){return b},eq(k,v){const o=f;f=g=>o(g)&&g[k]==v;return b},order(){return b},
  limit(){return Promise.resolve({data:db().filter(f),error:null})},maybeSingle(){return Promise.resolve({data:db().filter(f)[0]||null,error:null})}};return b},
 channel:()=>{const c={on(t,__,fn){(t=='presence'?psubs:subs).push(fn);return c},subscribe(cb){setTimeout(()=>cb&&cb('SUBSCRIBED'));return c},
  track(){beat();setInterval(beat,2000)},presenceState(){const p=pres(),o={};for(const k in p)if(Date.now()-p[k]<6000)o[k]=[{}];return o}};return c}})};
})();
