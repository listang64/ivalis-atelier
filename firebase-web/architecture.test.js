import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseGraph,publishArchitecture,readArchitecture} from './architecture-core.js';
import {createAPI} from './api.js';
import {makeHandler} from '../mcp-firebase/worker.js';
const encode=x=>new TextEncoder().encode(JSON.stringify(x));
const sample={nodes:[{id:'a',label:'<script> & combat',community:1,source_file:'src/combat.js',secret:'strip me'},{id:'b',label:'Récit',community:2}],links:[{source:'a',target:'b',relation:'calls',confidence:'INFERRED'}]};
function memory(){const map=new Map(),key=(c,i)=>c+'/'+i,get=async(c,i)=>structuredClone(map.get(key(c,i))??null);return {map,store:{get,transaction:async fn=>{const batch=[];const a=await fn({get,set:(c,i,v)=>batch.push([key(c,i),structuredClone(v)]),delete:(c,i)=>batch.push([key(c,i),null])});for(const [k,v] of batch){if(v===null)map.delete(k);else map.set(k,v);}return a;}}};}
test('Graphify preserves exact graph identities and relations, strips unused metadata, rejects invalid files',()=>{
 const {graph}=parseGraph(encode(sample));assert.equal(graph.nodes[0].label,'<script> & combat');assert.equal(graph.nodes[0].community,'1');assert.equal(graph.nodes[0].secret,undefined);assert.deepEqual(graph.links,[{source:'a',target:'b',relation:'calls',confidence:'INFERRED'}]);
 for(const x of [{nodes:[],links:[]},{...sample,nodes:[sample.nodes[0],sample.nodes[0]]},{...sample,links:[{source:'a',target:'missing'}]}])assert.throws(()=>parseGraph(encode(x)));
 assert.throws(()=>parseGraph(new TextEncoder().encode('<html>')));
});
test('atomic snapshot, exact retry, latest revisions and integrity failure',async()=>{
 const {store,map}=memory();assert.equal(await readArchitecture(store),null);
 const a=await publishArchitecture(store,encode(sample),'abcdef0123');assert.equal(a.rev,1);assert.equal(a.node_count,2);assert.equal((await publishArchitecture(store,encode(sample),'abcdef0123')).created,false);
 const r=await readArchitecture(store);assert.equal(r.meta.sha256,a.sha256);assert.deepEqual(r.graph,parseGraph(encode(sample)).graph);
 const big={nodes:Array.from({length:1800},(_,i)=>({id:String(i),label:'Node '+i,source_file: Array.from(crypto.getRandomValues(new Uint8Array(500)),x=>x.toString(16).padStart(2,'0')).join('')})),links:[]};await publishArchitecture(store,encode(big));assert.ok((await store.get('architecture','current')).chunk_count>1);
 const b=await publishArchitecture(store,encode(sample),'12ab34cd');assert.equal(b.rev,3);assert.equal([...map.keys()].filter(k=>k.startsWith('architecture_chunks/')).length,b.chunk_count);
 const chunk=await store.get('architecture_chunks','0');map.set('architecture_chunks/0',{...chunk,data:chunk.data.slice(2)});await assert.rejects(()=>readArchitecture(store),/incomplet/);
});
test('browser upload only Nico, both can read; server only existing authenticated Muse key',async()=>{
 const {store}=memory();const n=createAPI(store,{role:'nico',uid:'n',release:async()=>''}),b=createAPI(store,{role:'ben',uid:'b',release:async()=>''});const request={method:'PUT',body:JSON.stringify({graph:JSON.stringify(sample)})};
 assert.equal((await b('/api/architecture',request)).status,403);assert.equal((await n('/api/architecture',request)).status,200);assert.equal((await (await b('/api/architecture')).json()).graph.nodes.length,2);
 const handler=makeHandler({authorize:async r=>{const auth=r.headers.get('Authorization');if(auth==='Bearer m')return{scope:'muse',uid:'m',store};if(auth==='Bearer j')return{scope:'journal',uid:'j',store};throw Object.assign(Error('no access'),{status:401,public:true});}});
 const url='https://example.test/api/architecture?commit=abc1234';const put=(key,extra={})=>handler(new Request(url,{method:'PUT',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{}),...extra},body:encode(sample)}));
 assert.equal((await put()).status,401);assert.equal((await put('j')).status,403);assert.equal((await put('m',{Origin:'https://example.test'})).status,403);
 assert.equal((await put('m')).status,201);assert.equal((await put('m')).status,200);
 assert.equal((await handler(new Request(url))).status,401);const info=await (await handler(new Request(url,{headers:{Authorization:'Bearer m'}}))).json();assert.equal(info.commit,'abc1234');
 const rpc=async(name,args={})=>(await (await handler(new Request('https://example.test/api/mcp',{method:'POST',headers:{Authorization:'Bearer m','Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}))).json()).result;
 assert.equal((await rpc('publish_architecture',{graph:sample,commit:'abcdef012'})).structuredContent.commit,'abcdef012');assert.equal((await rpc('get_architecture')).structuredContent.node_count,2);
});
