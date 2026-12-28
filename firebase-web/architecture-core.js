// The input is Graphify's node-link JSON, never executable exported HTML.
const MAX_RAW=15*1024*1024, MAX_PACKED=2500000, CHUNK=210000, MAX_NODES=30000, MAX_LINKS=120000;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const fail=(s,status=400)=>{throw Object.assign(new Error(s),{public:true,status});};
const txt=(v,n=400)=>typeof v==='string'?v.slice(0,n):'';
const identity=v=>typeof v==='string'&&v.length&&v.length<=512?v:typeof v==='number'&&Number.isSafeInteger(v)?String(v):null;
const commitOK=v=>typeof v==='string'&&(v===''||/^[a-f0-9]{7,40}$/.test(v));
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
const b64=b=>{let s='';for(let i=0;i<b.length;i+=16000)s+=String.fromCharCode(...b.subarray(i,i+16000));return btoa(s);};
const un64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
export function normalizeGraph(g){
 if(!g||!Array.isArray(g.nodes)||!Array.isArray(g.links??g.edges)||!g.nodes.length||g.nodes.length>MAX_NODES||(g.links??g.edges).length>MAX_LINKS)fail('Graphify JSON invalide ou trop volumineux.');
 const ids=new Set(),nodes=g.nodes.map(x=>{
  const id=identity(x?.id);if(!id||ids.has(id))fail('Identifiant de nœud invalide ou en double.');ids.add(id);
  const community=txt(String(x.community??x.community_id??x.group??'0'),100);
  return {id,label:txt(x.label??x.name??id,512)||id,community,community_name:txt(x.community_name??x.community_label,160),source_file:txt(x.source_file??x.file,800),source_location:txt(String(x.source_location??''),100),file_type:txt(x.file_type,100)};
 });
 const links=(g.links??g.edges).map(e=>{
  const source=identity(e?._src!=null&&e._src!==''?e._src:(e?.source??e?.from)),target=identity(e?._tgt!=null&&e._tgt!==''?e._tgt:(e?.target??e?.to));
  if(!ids.has(source)||!ids.has(target))fail('Le graphe contient une liaison vers un nœud absent.');
  return {source,target,relation:txt(e.relation??e.label??e.type,160),confidence:txt(e.confidence,80)||'EXTRACTED'};
 });
 return {nodes,links};
}
export function parseGraph(raw){
 if(!(raw instanceof Uint8Array)||!raw.length||raw.length>MAX_RAW)fail('Le fichier graph.json doit faire moins de 15 Mio.',413);
 let g;try{g=JSON.parse(dec.decode(raw));}catch{fail('Sélectionne le fichier graph.json exporté par Graphify.');}
 const normalized=normalizeGraph(g),bytes=enc.encode(JSON.stringify(normalized));
 if(bytes.length>MAX_RAW)fail('Le graphe normalisé dépasse 15 Mio.',413);
 return {bytes,graph:normalized};
}
async function gzip(bytes){return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());}
async function gunzip(packed,limit){
 const reader=new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),parts=[];let total=0;
 for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();fail('Graphe décompressé trop volumineux.',503);}parts.push(value);}
 const raw=new Uint8Array(total);let offset=0;for(const p of parts){raw.set(p,offset);offset+=p.length;}return raw;
}
export async function publishArchitecture(store,raw,commit=''){
 if(!commitOK(commit))fail('Référence Git invalide.');
 const {bytes,graph}=parseGraph(raw),digest=await sha(bytes),packed=await gzip(bytes);if(packed.length>MAX_PACKED)fail('Le graphe compressé dépasse 2,5 Mo.',413);
 const count=Math.ceil(packed.length/CHUNK),chunks=[];
 for(let i=0;i<count;i++)chunks.push({index:i,sha256:digest,data:b64(packed.slice(i*CHUNK,(i+1)*CHUNK))});
 return store.transaction(async tr=>{
  const old=await tr.get('architecture','current');
  if(old?.sha256===digest&&old.commit===commit)return {...old,created:false};
  const meta={sha256:digest,commit,chunk_count:count,size:packed.length,raw_size:bytes.length,node_count:graph.nodes.length,link_count:graph.links.length,created_at:Date.now(),rev:(old?.rev??0)+1};
  tr.set('architecture','current',meta);
  chunks.forEach((v,i)=>tr.set('architecture_chunks',String(i),v));
  for(let i=count;i<(old?.chunk_count??0);i++)tr.delete('architecture_chunks',String(i));
  return {...meta,created:true};
 });
}
export async function readArchitecture(store){
 for(let attempt=0;attempt<2;attempt++){
  const meta=await store.get('architecture','current');if(!meta)return null;
  if(!Number.isSafeInteger(meta.chunk_count)||meta.chunk_count<1||meta.chunk_count>12||!Number.isSafeInteger(meta.size)||meta.size<1||meta.size>MAX_PACKED||!Number.isSafeInteger(meta.raw_size)||meta.raw_size<1||meta.raw_size>MAX_RAW)fail('Métadonnées du graphe invalides.',503);
  const chunks=await Promise.all(Array.from({length:meta.chunk_count},(_,i)=>store.get('architecture_chunks',String(i))));
  if(chunks.some((c,i)=>!c||c.index!==i||c.sha256!==meta.sha256)){if(attempt===0)continue;fail('Le graphique est en cours de mise à jour. Réessaie.',409);}
  const packed=new Uint8Array(meta.size);let pos=0;
  try{for(const c of chunks){const bytes=un64(c.data);packed.set(bytes,pos);pos+=bytes.length;}}catch{if(attempt===0)continue;fail('Graphe incomplet.',409);}
  let raw;try{raw=await gunzip(packed,meta.raw_size);}catch{if(attempt===0)continue;fail('Graphe incomplet. Réessaie.',409);}
  if(pos!==meta.size||raw.length!==meta.raw_size||await sha(raw)!==meta.sha256){if(attempt===0)continue;fail('Graphe incomplet. Réessaie.',409);}
  return {meta,graph:parseGraph(raw).graph};
 }
 fail('Graphe indisponible.',503);
}
export async function readGraphBody(request){
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))fail('Fichier JSON requis.',415);
 if(!request.body||Number(request.headers.get('Content-Length'))>MAX_RAW)fail('Graphe trop volumineux.',413);
 const rd=request.body.getReader(),out=[];let total=0;
 for(;;){const {done,value}=await rd.read();if(done)break;total+=value.length;if(total>MAX_RAW){await rd.cancel();fail('Graphe trop volumineux.',413);}out.push(value);}
 const result=new Uint8Array(total);let offset=0;for(const x of out){result.set(x,offset);offset+=x.length;}return result;
}
