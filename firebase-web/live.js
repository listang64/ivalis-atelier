// One Firestore listener per list instead of re-reading whole collections at
// every refresh: Firestore bills each document read, and the free daily quota
// is shared by the whole Atelier. After the first load only changes are read,
// and `changed` tells the page as soon as one arrives: no timer is needed.
const ordered=v=>Array.isArray(v)?v.map(ordered):v&&Object.getPrototypeOf(v)===Object.prototype?Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;
const same=(a,b)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
export function createLive({listen,changed=()=>{},wait=8000}){
 const open=new Map();
 const holds=(e,id,data)=>e.id?e.id===id:!e.filter||data[e.filter[0]]===e.filter[2];
 const drop=(key,e)=>{if(open.get(key)===e)open.delete(key);e.stop?.();};
 function put(e,id,data){
  const old=e.docs.get(id);if(data?old&&same(old,data):!old)return false;
  if(data)e.docs.set(id,data);else e.docs.delete(id);return true;
 }
 function entry(c,filter,id){
  const key=JSON.stringify([c,filter??null,id??null]);let e=open.get(key);if(e)return e;
  // Another conversation or spreadsheet is opened: stop following the last one.
  if(filter)for(const [k,o] of open)if(o.c===c&&o.filter?.[0]===filter[0]&&!o.waiting.size)drop(k,o);
  e={c,filter,id,docs:new Map(),live:false,known:false,waiting:new Set()};open.set(key,e);
  const settle=error=>{for(const w of [...e.waiting])w(error);};
  e.stop=listen({c,filter,id},({changes,fromCache})=>{
   const was=e.live,asked=e.waiting.size;let news=false;
   for(const x of changes)news=put(e,x.id,x.data)||news;
   e.live=!fromCache;if(e.live)settle();
   // The first content answers whoever asked for it; the rest is announced,
   // as is a connection lost or found again.
   if(e.known?news||was!==e.live:e.live&&!asked)changed(c);
   e.known||=e.live;
  },error=>{drop(key,e);settle(error);});
  return e;
 }
 const ready=e=>e.live?Promise.resolve():new Promise((resolve,reject)=>{
  const done=error=>{clearTimeout(timer);e.waiting.delete(done);error?reject(error):resolve();};
  const timer=setTimeout(()=>done(new Error('Connexion à la base interrompue. Réessaie.')),wait);e.waiting.add(done);
 });
 return {
  async list(c,filter){const e=entry(c,filter);await ready(e);return [...e.docs].sort(([a],[b])=>a<b?-1:1).map(([,data])=>({...data}));},
  async doc(c,id){const e=entry(c,null,id);await ready(e);const data=e.docs.get(id);return data?{...data}:null;},
  // undefined: this document is not followed, the caller must read it.
  peek(c,id){for(const e of open.values())if(e.c===c&&e.live){const data=e.docs.get(id);if(data)return {...data};if(!e.filter&&!e.id)return null;}return undefined;},
  // Shows a confirmed write at once, unless the listener already brought
  // something newer for this document.
  plan(c,id){const seen=[...open.values()].filter(e=>e.c===c).map(e=>[e,e.docs.get(id)]);
   return data=>{let news=false;for(const [e,before] of seen)if(e.docs.get(id)===before)news=put(e,id,data&&holds(e,id,data)?data:null)||news;if(news)changed(c);};}
 };
}
