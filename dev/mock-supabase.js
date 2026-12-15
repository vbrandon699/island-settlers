// Fake Supabase client for local testing. It talks to dev/pg-shim.mjs, which runs the real schema.sql
// functions in a local Postgres, so private hands are checked exactly as online. Live updates are polled.
// Open pages with ?as=u1 ... ?as=u6 to pick a player (remembered per tab).
(function(){
const API=window.MOCK_API||'http://localhost:8124';
const q=new URLSearchParams(location.search),AS=q.get('as')||sessionStorage.getItem('as');if(AS)sessionStorage.setItem('as',AS);
const NAMES={u1:'Ann',u2:'Bob',u3:'Cy',u4:'Dee',u5:'Eve',u6:'Finn'};
const me=()=>AS&&{id:'00000000-0000-0000-0000-00000000000'+AS.slice(1),is_anonymous:AS=='u2',user_metadata:{name:NAMES[AS]}};
const call=(path,body)=>fetch(API+path,{method:body?'POST':'GET',headers:{'x-as':AS||'','content-type':'application/json'},body:body&&JSON.stringify(body)}).then(r=>r.json()).then(j=>({data:j.data??null,error:j.error||null}));
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:AS?{user:me()}:null}}),onAuthStateChange:f=>{setTimeout(()=>f('INITIAL_SESSION',AS?{user:me()}:null));return{data:{subscription:{unsubscribe(){}}}}},
  signOut:async()=>{sessionStorage.removeItem('as')},signInAnonymously:async()=>({error:null}),updateUser:async()=>({data:{user:me()}})},
 rpc:(n,a)=>call('/rpc/'+n,a||{}),
 from:()=>{const b={select(){return b},eq(){return b},order(){return b},limit(){return call('/games')},maybeSingle(){return call('/games').then(r=>({data:r.data&&r.data[0]||null,error:r.error}))}};return b},
 channel:()=>{let id=null,fn=null,last='';const c={on(_,o,f){id=(o.filter||'').split('eq.')[1];fn=f;return c},
  subscribe(){setInterval(async()=>{const r=await call('/games?id='+id);const row=r.data&&r.data[0];const k=row?row.version+':'+row.status+':'+row.chat.length:'gone';
   if(last&&k!=last)fn(row?{eventType:'UPDATE',new:row}:{eventType:'DELETE'});last=k},250);return c}};return c}})};
})();
