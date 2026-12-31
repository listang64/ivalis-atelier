import {test} from 'node:test';import assert from 'node:assert/strict';import {createCopy,copiedCollections} from './lore-copy.js';import {createAPI} from './api.js';
const tick=(ms=15)=>new Promise(r=>setTimeout(r,ms));
// Fake Firestore: bills one read per document returned, like the real one.
function firestore({refused=false}={}){
 const db=new Map(copiedCollections.map(c=>[c,new Map()])),lines=new Map(),followers=new Set();let reads=0,clock=1e9;const denied=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
 const write=(c,id,data,told=true)=>{data?db.get(c).set(id,data):db.get(c).delete(id);if(!told)return;const row={c,id,at:clock+=1000};lines.set(c+'~'+id,row);for(const f of followers){reads++;f.next([row],false);}};
 return {db,write,followers,get reads(){return reads;},reset(){reads=0;},pass(ms){clock+=ms;},io:{
  fetchAll:async(c,f)=>{const rows=[...db.get(c)].filter(([,d])=>!f||d[f[0]]===f[2]);reads+=Math.max(1,rows.length);return rows.map(([id,data])=>({id,data:structuredClone(data)}));},
  fetchDoc:async(c,id)=>{reads++;return structuredClone(db.get(c).get(id)??null);},
  latest:async()=>{if(refused)throw denied();reads++;return Math.max(0,...[...lines.values()].map(l=>l.at));},
  totals:async(c,field)=>{reads++;const rows=[...db.get(c).values()];return {count:rows.length,sum:rows.reduce((s,d)=>s+(d[field]??0),0)};},
  follow:(at,next,fail)=>{const f={next,fail};queueMicrotask(()=>{if(refused)return fail(denied());const rows=[...lines.values()].filter(l=>l.at>at);reads+=Math.max(1,rows.length);followers.add(f);next(rows,false);});return()=>followers.delete(f);}}};
}
function device(f,{role='nico',told=[],disk=new Map(),now}={}){
 const storage={get:async k=>structuredClone(disk.get(k)),put:async(k,v)=>{disk.set(k,structuredClone(v));}};
 const copy=createCopy({storage,...f.io,saveDelay:1,changed:c=>told.push(c),...(now?{now}:{})});copy.identify('uid-'+role,role);return {copy,disk,told};
}
function filled(n=200){const f=firestore();for(let i=0;i<n;i++){f.write('lore_ideas','i'+i,{id:'i'+i,title:'T'+i,edit_rev:1});f.write('lore_votes','i'+i+'_nico',{idea_id:'i'+i,rating:3});f.write('lore_idea_reads','i'+i+'_nico',{idea_id:'i'+i,viewer_role:'nico',round:0});f.write('lore_idea_reads','i'+i+'_ben',{idea_id:'i'+i,viewer_role:'ben',round:0});}f.pass(3600000);f.write('lore_links','l',{from:'i0',to:'i1'});f.pass(3600000);f.reset();return f;}
test('a later visit reads only what changed since the copy, not the whole Lore',async()=>{
 const f=filled(),disk=new Map();const first=device(f,{disk});
 assert.equal(await first.copy.open('lore_ideas'),true);assert.equal(first.copy.list('lore_ideas').length,200);assert.equal(first.copy.list('lore_idea_reads').length,200);assert.ok(f.reads>=600);
 await tick();f.followers.clear();f.write('lore_ideas','i7',{id:'i7',title:'Changé',edit_rev:2});f.write('lore_ideas','neuve',{id:'neuve',title:'Neuve',edit_rev:1});f.write('lore_votes','i3_nico',null);f.reset();
 const later=device(f,{disk});await later.copy.open('lore_votes');
 assert.equal(later.copy.peek('lore_ideas','i7').title,'Changé');assert.equal(later.copy.list('lore_ideas').length,201);assert.equal(later.copy.peek('lore_votes','i3_nico'),null);
 await tick();assert.ok(f.reads<=10,'lectures : '+f.reads);assert.deepEqual(later.told,[]);
});
test('a change by the other member arrives live and is announced once; personal rows of the other stay unread',async()=>{
 const f=filled(5),d=device(f);await d.copy.open('lore_ideas');f.reset();
 f.write('lore_ideas','i1',{id:'i1',title:'Par Ben',edit_rev:2});f.write('lore_idea_reads','i1_ben',{idea_id:'i1',viewer_role:'ben',round:1});await tick();
 assert.equal(d.copy.peek('lore_ideas','i1').title,'Par Ben');assert.deepEqual(d.told,['lore_ideas']);assert.equal(f.reads,3);assert.equal(d.copy.peek('lore_idea_reads','i1_ben'),undefined);
});
test('a write made without a dated line is still found at the next visit',async()=>{
 const f=filled(20),disk=new Map();await device(f,{disk}).copy.open('lore_ideas');await tick();
 f.write('lore_ideas','i2',{id:'i2',title:'Ancien onglet',edit_rev:2},false);const d=device(f,{disk});await d.copy.open('lore_ideas');await tick();
 assert.equal(d.copy.peek('lore_ideas','i2').title,'Ancien onglet');assert.deepEqual(d.told,['lore_ideas']);
});
test('a confirmed write shows at once and never hides something newer; an old copy is reread whole',async()=>{
 const f=filled(5),disk=new Map(),d=device(f,{disk});await d.copy.open('lore_votes');
 d.copy.plan('lore_votes','i1_nico')({idea_id:'i1',rating:5});assert.equal(d.copy.peek('lore_votes','i1_nico').rating,5);
 const late=d.copy.plan('lore_votes','i2_nico');f.write('lore_votes','i2_nico',{idea_id:'i2',rating:4});await tick();late({idea_id:'i2',rating:1});assert.equal(d.copy.peek('lore_votes','i2_nico').rating,4);
 await tick();f.reset();const old=device(f,{disk,now:()=>Date.now()+4*86400000});await old.copy.open('lore_ideas');assert.ok(f.reads>=15);
});
test('without the new rules the site keeps its ordinary listeners, and an interruption restarts from the copy',async()=>{
 const f=firestore({refused:true}),d=device(f);assert.equal(await d.copy.open('lore_ideas'),false);assert.equal(d.copy.on,false);assert.equal(d.copy.peek('lore_ideas','x'),undefined);assert.equal(await d.copy.open('tasks'),false);
 const g=filled(3),e=device(g);await e.copy.open('lore_ideas');await tick();[...g.followers][0].fail(new Error('coupé'));assert.equal(e.copy.on,false);g.write('lore_ideas','i0',{id:'i0',title:'Après',edit_rev:2});assert.equal(await e.copy.open('lore_ideas'),true);assert.equal(e.copy.peek('lore_ideas','i0').title,'Après');
});
test('group names are optional until the rules know them, and never asked again meanwhile',async()=>{
 let asked=0;const store={get:async()=>null,list:async c=>{if(c==='lore_group_names'){asked++;throw Object.assign(new Error('non'),{code:'permission-denied'});}return [];}};
 const api=createAPI(store,{role:'nico',uid:'u',release:async()=>''});for(let i=0;i<3;i++){const r=await api('/api/lore');assert.equal(r.status,200);assert.equal((await r.json()).groups,null);}assert.equal(asked,1);
 const muse=createAPI(store,{role:'nico',uid:'u',release:async()=>'',includeComments:false});assert.equal('groups' in await (await muse('/api/lore')).json(),false);assert.equal(asked,1);
});
