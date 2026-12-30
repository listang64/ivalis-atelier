import {test} from 'node:test';import assert from 'node:assert/strict';import {makeHandler,callTool} from './worker.js';import {seal,unseal} from './firestore.js';import {publishPDF,pdfBytes} from './reports.js';
function memory(){const map=new Map(),key=(c,i)=>c+'/'+i,get=async(c,i)=>structuredClone(map.get(key(c,i))??null);return {map,store:{get,list:async(c,f)=>[...map].filter(([k,x])=>k.startsWith(c+'/')&&k.split('/').length===c.split('/').length+1&&(!f||x[f[0]]===f[2])).map(([,x])=>structuredClone(x)),create:async(c,i,v)=>{if(map.has(key(c,i)))throw Error('exists');map.set(key(c,i),structuredClone(v));},transaction:async fn=>{const batch=[];const r=await fn({get,set:(c,i,v)=>batch.push([key(c,i),structuredClone(v)]),delete:(c,i)=>batch.push([key(c,i),null])});for(const [k,v] of batch){if(v===null)map.delete(k);else map.set(k,v);}return r;}}};}
const {map,store}=memory();map.set('prompt_notebook/1',{id:1,rev:1,contents:JSON.stringify({groups:[],bubbles:[]})});const muse={uid:'muse-id',scope:'muse',store},journal={uid:'journal-id',scope:'journal',store};const handler=makeHandler({authorize:async r=>{const key=r.headers.get('Authorization');if(key==='Bearer muse')return muse;if(key==='Bearer journal')return journal;throw Object.assign(Error('deny'),{status:401,public:true});},wrap:async()=>({scope:'muse',key:'test'})});const base='https://worker.test';const rpc=(name,args,key='muse')=>handler(new Request(base+'/api/mcp',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}));
test('encryption rejects tampered and raw credentials',async()=>{const raw='ivi_mcp_'+'1'.repeat(32)+'.'+'2'.repeat(64),secret='3'.repeat(64);const wrapped=await seal(raw,secret);assert.ok(wrapped.startsWith('ivi_mcp_v2_'));assert.equal(await unseal(wrapped,secret),raw);assert.notEqual(wrapped,await seal(raw,secret));await assert.rejects(()=>unseal(raw,secret));await assert.rejects(()=>unseal(wrapped,'4'.repeat(64)));});
test('scope isolation and no public access',async()=>{assert.equal((await handler(new Request(base+'/api/mcp',{method:'POST'}))).status,401);assert.equal((await rpc('list_tasks',{},'journal')).status,403);assert.equal((await handler(new Request(base+'/api/reports/journal/2026-12-27.pdf',{headers:{Authorization:'Bearer muse'}}))).status,403);assert.equal((await handler(new Request(base+'/api/wrap',{method:'POST',headers:{Origin:'https://evil.test'}}))).status,403);assert.equal((await handler(new Request(base+'/health'))).status,200);});
test('task create stable id, update and duplicate refused; no deletion tool',async()=>{const p={request_id:'example-123',title:'Task',sector:'rp'};const r=await callTool('create_task',p,muse);assert.ok(r.id);await assert.rejects(()=>callTool('create_task',p,muse));const tasks=await callTool('list_tasks',{},muse);assert.equal(tasks.length,1);await callTool('update_task',{id:r.id,rev:1,title:'New'},muse);assert.equal((await callTool('list_tasks',{},muse))[0].title,'New');assert.ok((await (await rpc('delete_task',{id:r.id})).json()).error);});
test('prompt revisions and lore',async()=>{const p=await callTool('create_prompt',{request_id:'prompt-123',rev:1,space:'nico',text:'Prompt'},muse);assert.equal(p.rev,2);await assert.rejects(()=>callTool('create_prompt',{request_id:'prompt-123',rev:1,space:'nico',text:'Prompt'},muse));const l=await callTool('create_lore',{request_id:'lore-12345',category:'world',title:'World',rating:5},muse);await callTool('update_lore',{id:l.id,rev:1,category:'monsters',details:'Updated'},muse);const ideas=await callTool('list_lore',{category:'monsters'},muse);assert.equal(ideas.ideas[0].category,'monsters');assert.equal(ideas.ideas[0].own_rating,null);assert.equal(ideas.ideas[0].vote_count,0);assert.equal(ideas.ideas[0].details,'Updated');});
test('reports idempotent and distinct sources; differing PDF refused',async()=>{const p=pdfBytes(btoa('%PDF-1.0\n%test\n%%EOF'));const r=await publishPDF(store,'muse','2026-12-27',p,'muse-id');assert.equal(r.created,true);assert.equal((await publishPDF(store,'muse','2026-12-27',p,'muse-id')).created,false);await assert.rejects(()=>publishPDF(store,'muse','2026-12-27',pdfBytes(btoa('%PDF-1.0\n%other\n%%EOF')),'muse-id'));const jr=await handler(new Request(base+'/api/reports/journal/2026-12-27.pdf',{method:'PUT',headers:{Authorization:'Bearer journal','Content-Type':'application/pdf'},body:p}));assert.equal(jr.status,201);const get=await handler(new Request(base+'/api/reports/journal/2026-12-27.pdf',{headers:{Authorization:'Bearer journal'}}));assert.equal((await get.json()).sha256,r.sha256);});
test('patch notes append-only, validated and idempotent through MCP',async()=>{
 const p={version:668,date:'2026-12-27',title:'Version de test',changes:['Changement fictif']};
 const run=async(a,key='muse')=>(await (await rpc('publish_patch_note',a,key)).json()).result;
 assert.equal((await run(p)).structuredContent.created,true);
 assert.equal((await run(p)).structuredContent.created,false);
 assert.equal((await run({...p,title:'Écrasement'})).isError,true);
 for(const a of [{...p,version:669,date:'2026-02-29'},{...p,version:669,changes:[123]},{...p,version:669,changes:[' ']},{...p,version:571},{...p,version:669,unexpected:true}])assert.equal((await run(a)).isError,true);
 assert.equal((await rpc('publish_patch_note',p,'journal')).status,403);
 assert.equal((await rpc('publish_patch_note',p,'bad')).status,401);
 assert.equal((await store.get('patch_notes','668')).title,p.title);
 assert.deepEqual((await callTool('list_patch_notes',{},muse)).at(-1),{version:668,date:p.date,title:p.title});
 const listed=await handler(new Request(base+'/api/mcp',{method:'POST',headers:{Authorization:'Bearer muse','Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})}));
 assert.ok((await listed.json()).result.tools.some(t=>t.name==='publish_patch_note'));
});

test('question groups: linked owner, stable retry, answers only once validated, no private data of others',async()=>{
 const linked={...muse,ownerUid:'nico-uid'},p={request_id:'questions-1',title:' Choix ',questions:[' Couleur ? ','Taille ?']};
 await assert.rejects(()=>callTool('create_question_group',p,muse),/reliée/);
 await assert.rejects(()=>callTool('create_question_group',p,{...linked,scope:'journal'}));
 const g=await callTool('create_question_group',p,linked);assert.equal(g.created,true);assert.equal(g.status,'pending');
 const row=await store.get('question_groups',g.id);assert.deepEqual({...row,created_at:0},{id:g.id,owner_id:'nico-uid',owner_role:'nico',title:'Choix',questions:'["Couleur ?","Taille ?"]',answers:'["",""]',created_at:0,completed_at:null,rev:1});
 const again=await callTool('create_question_group',p,linked);assert.equal(again.id,g.id);assert.equal(again.created,false);
 await assert.rejects(()=>callTool('create_question_group',{...p,title:'Autre'},linked),/request_id/);
 for(const bad of [{title:' '},{questions:[' ']},{questions:[1]},{questions:['x'.repeat(2001)]}])await assert.rejects(()=>callTool('create_question_group',{...p,request_id:'questions-2',...bad},linked));
 map.set('question_groups/ben',{...row,id:'ben',owner_id:'ben-uid',owner_role:'ben'});
 assert.deepEqual((await callTool('list_question_groups',{},linked)).map(x=>x.id),[g.id]);
 await assert.rejects(()=>callTool('get_question_group',{id:'ben'},linked),/introuvable/);
 map.set('question_groups/'+g.id,{...row,answers:'["Bleu",""]',rev:2});
 let read=await callTool('get_question_group',{id:g.id},linked);assert.equal(read.status,'in_progress');assert.deepEqual(read.questions,[{question:'Couleur ?'},{question:'Taille ?'}]);
 map.set('question_groups/'+g.id,{...row,answers:'["Bleu","Grande"]',completed_at:5,rev:3});
 read=await callTool('get_question_group',{id:g.id},linked);assert.equal(read.status,'completed');assert.equal(read.questions[1].answer,'Grande');
 assert.equal((await callTool('list_question_groups',{status:'pending'},linked)).length,0);
 assert.equal((await rpc('create_question_group',p,'journal')).status,403);
 assert.ok((await (await rpc('delete_question_group',{id:g.id})).json()).error);
});

test('MCP can create a linked lore idea without modifying the parent',async()=>{const p=await callTool('create_lore',{request_id:'linked-root',category:'monsters',title:'Origin',rating:4},muse);const c=await callTool('create_lore',{request_id:'linked-child',category:'monsters',title:'Linked',rating:5,parent_id:p.id},muse);const l=await callTool('list_lore',{category:'monsters'},muse);assert.equal(l.ideas.find(i=>i.id===c.id).parent_id,p.id);assert.equal(l.ideas.find(i=>i.id===p.id).rev,1);await assert.rejects(()=>callTool('create_lore',{request_id:'linked-wrong',category:'scenarios',title:'Wrong',rating:3,parent_id:p.id},muse));});

test('MCP can store long lore descriptions with no old 4000-character cap',async()=>{
 const details='Ancient fantasy prose. '.repeat(350).trim();
 const idea=await callTool('create_lore',{request_id:'long-lore-test',category:'world',title:'Long lore',details,rating:5},muse);
 const updated=await callTool('update_lore',{id:idea.id,rev:1,details:details+' Added.'},muse);
 assert.equal(updated.changed,true);assert.equal((await callTool('list_lore',{},muse)).ideas.find(i=>i.id===idea.id).details,details+' Added.');
});
