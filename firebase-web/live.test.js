import {test} from 'node:test';import assert from 'node:assert/strict';import {createLive} from './live.js';import {createAPI} from './api.js';
// Fake Firestore that bills documents the way the real one does.
function firestore(){
 const db=new Map(),followers=new Set();let reads=0;
 const rows=(c,f)=>[...(db.get(c)??new Map())].filter(([,d])=>!f||d[f[0]]===f[2]);
 const write=(c,id,data)=>{if(!db.has(c))db.set(c,new Map());const was=db.get(c).get(id);if(data)db.get(c).set(id,data);else db.get(c).delete(id);
  for(const s of followers)if(s.c===c){const hit=d=>d&&(!s.f||d[s.f[0]]===s.f[2]);if(hit(data)||hit(was)){reads++;s.next({changes:[{id,data:hit(data)?structuredClone(data):null}],fromCache:false});}}};
 const listen=({c,filter:f},next,fail)=>{const s={c,f,next,fail};queueMicrotask(()=>{const all=rows(c,f);reads+=Math.max(1,all.length);followers.add(s);next({changes:all.map(([id,d])=>({id,data:structuredClone(d)})),fromCache:false});});return()=>followers.delete(s);};
 const fetchDoc=async(c,id)=>{reads++;return structuredClone(db.get(c)?.get(id)??null);};
 return {listen,write,fetchDoc,followers,get reads(){return reads;}};
}
test('refreshing the board for an hour reads each task once, then only the changes',async()=>{
 const f=firestore();for(let i=0;i<150;i++)f.write('tasks','t'+i,{id:'t'+i,title:'T',status:'todo',updated_at:i,deleted_at:null});f.write('task_sheets','s1',{id:'s1',task_id:'t1',deleted_at:null});
 const live=createLive({listen:f.listen}),store={list:live.list,get:f.fetchDoc};const api=createAPI(store,{role:'nico',uid:'u',release:async()=>''});
 const rows=async()=>(await api('/api/tasks')).json();
 for(let i=0;i<300;i++)assert.equal((await rows()).length,150);
 assert.equal(f.reads,151);
 f.write('tasks','t3',{id:'t3',title:'Changé par Ben',status:'todo',updated_at:999,deleted_at:null});
 assert.equal((await rows())[0].title,'Changé par Ben');assert.equal(f.reads,152);
});
test('a confirmed write is visible at once and never hides something newer',async()=>{
 const f=firestore();f.write('q','1',{id:'1',role:'nico',n:1});f.write('q','2',{id:'2',role:'ben',n:1});
 const live=createLive({listen:f.listen}),mine=['role','==','nico'];await live.list('q',mine);await live.list('q');
 live.plan('q','1')({id:'1',role:'nico',n:2});assert.equal((await live.list('q',mine))[0].n,2);assert.equal(live.peek('q','1').n,2);
 live.plan('q','2')({id:'2',role:'ben',n:5});assert.equal((await live.list('q',mine)).length,1);
 const late=live.plan('q','1');f.write('q','1',{id:'1',role:'nico',n:9});late({id:'1',role:'nico',n:3});assert.equal(live.peek('q','1').n,9);
 live.plan('q','1')(null);assert.equal(live.peek('q','1'),null);assert.deepEqual(await live.list('q',mine),[]);
 assert.equal(live.peek('other','1'),undefined);
});
test('a refused or interrupted listener reports the error, then a later refresh starts again',async()=>{
 let fail,next,opened=0;const told=[];const live=createLive({wait:20,changed:c=>told.push(c),listen:(q,n,e)=>{opened++;next=n;fail=e;return()=>{};}});
 const first=live.list('tasks');fail(new Error('Quota exceeded.'));await assert.rejects(first,/Quota/);
 const second=live.list('tasks');next({changes:[{id:'a',data:{id:'a'}}],fromCache:false});assert.equal((await second).length,1);assert.equal(opened,2);
 next({changes:[],fromCache:true});await assert.rejects(live.list('tasks'),/interrompue/);
 next({changes:[{id:'b',data:{id:'b'}}],fromCache:false});assert.deepEqual((await live.list('tasks')).map(x=>x.id),['a','b']);assert.equal(opened,2);
 assert.deepEqual(told,['tasks','tasks']);
});
test('opening another conversation stops following the previous one',async()=>{
 const f=firestore(),live=createLive({listen:f.listen});
 await live.list('tasks');await live.list('chat',['idea_id','==','1']);await live.list('chat',['idea_id','==','2']);assert.equal(f.followers.size,2);
});
test('a change by the other member is announced at once; the first load and identical content are not',async()=>{
 const f=firestore(),told=[];f.write('tasks','a',{id:'a',n:1});const live=createLive({listen:f.listen,changed:c=>told.push(c)});
 await live.list('tasks');assert.deepEqual(told,[]);
 f.write('tasks','a',{id:'a',n:2});assert.deepEqual(told,['tasks']);
 live.plan('tasks','a')({n:3,id:'a'});assert.equal(told.length,2);f.write('tasks','a',{id:'a',n:3});assert.equal(told.length,2);
 f.write('tasks','a',null);assert.equal(told.length,3);
});
