// A copy of the Lore kept on this device. Firestore bills every document read,
// so a visit starts from the copy and reads only what changed since: each Lore
// write leaves a dated line in `lore_changes`, followed by one small listener.
export const copiedCollections=['lore_ideas','lore_votes','lore_links','lore_comments','lore_comment_reads','lore_chat_threads','lore_chat_reads','lore_idea_reads','lore_group_names'];
const personal=new Set(['lore_comment_reads','lore_chat_reads','lore_idea_reads']);
// Lines dated just before the last one seen may be committed after it.
const overlap=120000,maxAge=3*86400000;
const ordered=v=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;
const same=(a,b)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
const total=(rows,field)=>rows.reduce((sum,d)=>sum+(d[field]??0),0);
export const loreTotals={lore_ideas:'edit_rev',lore_votes:'rating'};
export function createCopy({storage,fetchAll,fetchDoc,latest,follow,totals,changed=()=>{},now=()=>Date.now(),saveDelay=1000,wait=8000}){
 let who=null,state=null,starting=null,refused=false,timer=null;
 const mine=(c,id)=>!personal.has(c)||id.endsWith('_'+who.role);
 const filter=c=>personal.has(c)?['viewer_role','==',who.role]:undefined;
 const load=async c=>new Map((await fetchAll(c,filter(c))).map(({id,data})=>[id,data]));
 function put(s,c,id,data){const docs=s.docs[c],old=docs.get(id);if(data?old&&same(old,data):!old)return false;if(data)docs.set(id,data);else docs.delete(id);save(s);return true;}
 function save(s){if(timer||s!==state)return;timer=setTimeout(()=>{timer=null;if(s===state)void storage.put(who.uid,{v:1,at:s.at,full:s.full,docs:s.docs}).catch(()=>{});},saveDelay);timer.unref?.();}
 // After an interruption the next request starts again from the saved copy.
 function drop(s){if(state!==s)return;s.stop?.();clearTimeout(timer);timer=null;state=starting=null;}
 async function apply(s,rows){
  const news=new Set();
  await Promise.all(rows.map(async({c,id,at})=>{
   if(!s.docs[c]||!mine(c,id)||s.seen.get(c+'~'+id)===at)return;
   const data=await fetchDoc(c,id);s.seen.set(c+'~'+id,at);if(put(s,c,id,data))news.add(c);
  }));
  const at=Math.max(s.at,...rows.map(r=>r.at));if(at!==s.at){s.at=at;save(s);}
  if(s.ready)for(const c of news)changed(c);
 }
 // One read per collection proves the copy complete, whoever wrote and how.
 async function check(s){
  for(const [c,field] of Object.entries(loreTotals)){
   const real=await totals(c,field),rows=[...s.docs[c].values()];
   if(state!==s||real.count===rows.length&&real.sum===total(rows,field))continue;
   const docs=await load(c);if(state!==s)return;s.docs[c]=docs;save(s);changed(c);
  }
 }
 async function start(){
  const saved=await storage.get(who.uid).catch(()=>null),good=saved?.v===1&&now()-saved.full<maxAge&&copiedCollections.every(c=>saved.docs?.[c] instanceof Map);
  const s={docs:{},at:good?saved.at:await latest(),full:good?saved.full:now(),seen:new Map(),ready:false};
  if(good)s.docs=saved.docs;else await Promise.all(copiedCollections.map(async c=>{s.docs[c]=await load(c);}));
  state=s;let work=Promise.resolve();
  await new Promise((resolve,reject)=>{
   const late=setTimeout(()=>reject(new Error('Connexion à la base interrompue. Réessaie.')),wait);
   s.stop=follow(s.at-overlap,(rows,fromCache)=>{work=work.then(()=>apply(s,rows)).then(()=>{if(!fromCache){clearTimeout(late);resolve();}}).catch(e=>{clearTimeout(late);drop(s);reject(e);});},e=>{clearTimeout(late);drop(s);reject(e);});
  }).catch(e=>{drop(s);throw e;});
  s.ready=true;save(s);if(good)void check(s).catch(()=>{});
 }
 return {
  identify(uid,role){who={uid,role};},
  get on(){return !!state?.ready;},
  // False sends the caller back to the ordinary listeners, for the whole visit.
  async open(c){
   if(!who||refused||!copiedCollections.includes(c))return false;
   try{await (starting??=start());return !!state;}catch{refused=true;return false;}
  },
  list(c){return [...state.docs[c]].sort(([a],[b])=>a<b?-1:1).map(([,data])=>({...data}));},
  peek(c,id){if(!state?.ready||!state.docs[c]||!mine(c,id))return undefined;const data=state.docs[c].get(id);return data?{...data}:null;},
  plan(c,id){const s=state,before=s?.docs[c]?.get(id);return data=>{if(s&&s===state&&s.docs[c]&&mine(c,id)&&s.docs[c].get(id)===before&&put(s,c,id,data))changed(c);};}
 };
}
const name='ivalis-lore',table='copies';
const opened=()=>new Promise((resolve,reject)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>r.result.createObjectStore(table);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const run=async(mode,action)=>{const db=await opened();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(table,mode),r=action(tx.objectStore(table));tx.oncomplete=()=>resolve(r.result);tx.onerror=tx.onabort=()=>reject(tx.error);});}finally{db.close();}};
export const deviceStorage={get:key=>run('readonly',t=>t.get(key)),put:(key,value)=>run('readwrite',t=>t.put(value,key)),clear:()=>run('readwrite',t=>t.clear())};
