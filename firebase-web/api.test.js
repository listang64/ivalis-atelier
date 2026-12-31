import {test} from 'node:test';import assert from 'node:assert/strict';import {createAPI} from './api.js';
function memory(){const map=new Map();const key=(c,id)=>c+'/'+id;const get=async(c,id)=>structuredClone(map.get(key(c,id))??null);const store={get,list:async(c,f)=>[...map.entries()].filter(([k,d])=>k.startsWith(c+'/')&&k.split('/').length===2&&(!f||d[f[0]]===f[2])).map(([,d])=>structuredClone(d)),chunks:async id=>structuredClone(map.get('chunks/'+id)??[]),transaction:async fn=>{const batch=[];const r=await fn({get,set:(c,id,v)=>batch.push([key(c,id),structuredClone(v)]),delete:(c,id)=>batch.push([key(c,id),null])});for(const [k,v] of batch){if(v===null)map.delete(k);else map.set(k,v);}return r;}};return {map,store};}
const {map,store}=memory();let time=1798350000000;const api=role=>createAPI(store,{role,uid:role+'-new-uid',now:()=>++time,release:async()=> '12345678901234567890'});const n=api('nico'),b=api('ben');const call=(a,p,m='GET',body)=>a(p,{method:m,...(body?{body:JSON.stringify(body)}:{})});const get=async(...args)=>(await call(...args)).json();const task={title:'Test',description:'Note rouge',sector:'rp',space:'core',owner:'both',priority:'high',status:'todo',due:'2026-12-28',link:'',note_red:[[0,4]]};let id,sheetId,loreId;
map.set('task_recap_seen/nico',{viewer_role:'nico',viewer_id:'old-nico',through_seq:0,through_validation_seq:0,through_patch_version:609});map.set('task_recap_seen/ben',{viewer_role:'ben',viewer_id:'old-ben',through_seq:0,through_validation_seq:0,through_patch_version:609});map.set('prompt_notebook/1',{id:1,rev:1,contents:JSON.stringify({groups:[],bubbles:[]})});map.set('patch_notes/666',{version:666,title:'Patch',date:'2026-12-27',changes:['Exemple']});
test('task creation, linked data, revision conflict and recaps',async()=>{const r=await call(n,'/api/tasks','POST',task);assert.equal(r.status,201);id=(await r.json()).id;const rows=await get(b,'/api/tasks');assert.equal(rows.length,1);assert.deepEqual(JSON.parse(rows[0].note_red),[[0,4]]);const recap=await get(b,'/api/task-recap');assert.equal(recap.items[0].title,'Test');assert.equal(recap.patches[0].version,666);assert.equal((await get(n,'/api/task-recap')).items.length,0);assert.equal((await call(b,'/api/tasks/'+id,'PUT',{...task,status:'done',rev:1})).status,200);assert.equal((await call(n,'/api/tasks/'+id,'PUT',{...task,rev:1})).status,409);assert.equal((await get(n,'/api/task-recap')).validated.length,1);assert.equal((await call(b,'/api/task-recap','POST',{through:recap.through,patchThrough:666})).status,200);assert.equal((await get(b,'/api/task-recap')).items.length,0);});
test('task notes and sheets preserve data and prevent stale edits',async()=>{assert.equal((await call(n,'/api/tasks/'+id,'PATCH',{rev:2,description:'Note suivante',note_red:[[0,4]]})).status,200);const row=(await get(b,'/api/tasks'))[0];assert.equal(row.rev,3);assert.equal(row.description,'Note suivante');const s={title:'Feuille',rows:3,cols:3,cells:{A1:'Cellule'},headings:['A1'],layout:{merges:[],widths:{},heights:{}}};let r=await call(n,'/api/tasks/'+id+'/sheets','POST',s);assert.equal(r.status,201);sheetId=(await r.json()).id;assert.equal((await get(b,'/api/tasks'))[0].has_sheets,1);assert.equal((await get(b,'/api/tasks/'+id+'/sheets/'+sheetId)).cells.A1,'Cellule');assert.equal((await call(b,'/api/tasks/'+id+'/sheets/'+sheetId,'PUT',{...s,title:'Nouveau',rev:1})).status,200);assert.equal((await call(n,'/api/tasks/'+id+'/sheets/'+sheetId,'DELETE',{rev:1})).status,409);assert.equal((await call(n,'/api/tasks/'+id+'/sheets/'+sheetId,'DELETE',{rev:2})).status,200);});
test('prompt notebook edit and stale revision',async()=>{const i=crypto.randomUUID();const p={rev:1,groups:[],bubbles:[{id:i,space:'nico',text:'Prompt exemple',group:null}]};assert.equal((await call(n,'/api/prompts','PUT',p)).status,200);assert.equal((await get(b,'/api/prompts')).bubbles[0].text,'Prompt exemple');assert.equal((await call(b,'/api/prompts','PUT',p)).status,409);});
test('lore: vote required, two separate votes, archive and restore',async()=>{let r=await call(n,'/api/lore','POST',{category:'world',title:'Monde',details:'Détail',rating:5});assert.equal(r.status,201);loreId=(await r.json()).id;assert.equal((await get(b,'/api/lore')).ideas[0].own_rating,null);assert.equal((await call(b,'/api/lore/'+loreId,'PATCH',{action:'vote',rating:3})).status,200);const rows=await get(n,'/api/lore');assert.equal(rows.ideas[0].average,4);assert.equal(rows.ideas[0].own_rating,5);assert.equal((await call(n,'/api/lore/'+loreId,'PATCH',{action:'archive'})).status,200);assert.equal((await call(b,'/api/lore/'+loreId,'PATCH',{action:'vote',rating:1})).status,409);assert.equal((await call(n,'/api/lore/'+loreId,'PATCH',{action:'restore'})).status,200);});
test('private question groups scoped to owner and revision',async()=>{const r=await call(n,'/api/questions','POST',{title:'Question',questions:['Oui ?']});assert.equal(r.status,201);const id=(await r.json()).id;assert.deepEqual(await get(b,'/api/questions'),[]);assert.equal((await call(b,'/api/questions/'+id)).status,404);assert.equal((await call(n,'/api/questions/'+id,'PUT',{rev:1,answers:['Oui'],complete:true})).status,200);assert.equal((await call(n,'/api/questions/'+id,'DELETE',{rev:2})).status,200);});
test('reports list and bytes reconstructed; MCP unavailable without server',async()=>{const bytes=new TextEncoder().encode('%PDF-1.0\n%%EOF');map.set('reports/journal_2026-12-27',{date:'2026-12-27',source:'journal',chunk_count:1,size:bytes.length});map.set('chunks/journal_2026-12-27',[{index:0,bytes}]);assert.equal((await get(n,'/api/news'))[0].date,'2026-12-27');const pdf=await call(b,'/api/news/2026-12-27.pdf');assert.equal(pdf.status,200);assert.equal(await pdf.text(),'%PDF-1.0\n%%EOF');assert.equal((await call(n,'/api/muse/keys')).status,403);});
test('Monster type retains its own category and votes',async()=>{
 const r=await call(n,'/api/lore','POST',{category:'monsters',title:'Créature fictive',details:'Test',rating:4});
 assert.equal(r.status,201);const {id}=await r.json();
 const item=(await get(b,'/api/lore')).ideas.find(x=>x.id===id);
 assert.equal(item.category,'monsters');assert.equal(item.own_rating,null);
 assert.equal((await call(b,'/api/lore/'+id,'PATCH',{action:'vote',rating:2})).status,200);
 assert.equal((await get(n,'/api/lore')).ideas.find(x=>x.id===id).average,3);
 assert.equal((await call(n,'/api/lore/'+id,'PATCH',{action:'archive'})).status,200);
 assert.equal((await get(b,'/api/lore')).ideas.find(x=>x.id===id).state,'archived');
 assert.equal((await call(n,'/api/lore/'+id,'PATCH',{action:'restore'})).status,200);
 assert.equal((await call(n,'/api/lore','POST',{category:'invalid',title:'Non',details:'',rating:4})).status,400);
});

test('linked Lore idea retains its parent across users, votes and archives',async()=>{const p=await get(n,'/api/lore','POST',{category:'monsters',title:'Parent',details:'',rating:5});const r=await call(b,'/api/lore','POST',{category:'monsters',title:'Child',details:'',rating:3,parent_id:p.id});assert.equal(r.status,201);const child=(await r.json()).id;const row=(await get(n,'/api/lore')).ideas.find(i=>i.id===child);assert.equal(row.parent_id,p.id);assert.equal(row.own_rating,null);assert.equal((await call(n,'/api/lore/'+child,'PATCH',{action:'vote',rating:5})).status,200);assert.equal((await call(n,'/api/lore','POST',{category:'scenarios',title:'Wrong',details:'',rating:4,parent_id:p.id})).status,409);assert.equal((await call(n,'/api/lore/'+p.id,'PATCH',{action:'archive'})).status,200);assert.equal((await call(n,'/api/lore','POST',{category:'monsters',title:'Wrong',details:'',rating:4,parent_id:p.id})).status,409);assert.equal((await get(b,'/api/lore')).ideas.find(i=>i.id===child).state,'active');assert.equal((await call(n,'/api/lore/'+p.id,'PATCH',{action:'restore'})).status,200);assert.equal((await get(n,'/api/lore')).ideas.find(i=>i.id===child).parent_id,p.id);});

test('existing connections deduplicate; editing preserves the editor vote and invalidates the other without removing links',async()=>{const a=await get(n,'/api/lore','POST',{category:'monsters',title:'Existing A',details:'',rating:5}),b1=await get(b,'/api/lore','POST',{category:'monsters',title:'Existing B',details:'',rating:4});const path='/api/lore/'+a.id;const link=await call(n,path,'PATCH',{action:'link',target_id:b1.id});assert.equal(link.status,201);assert.equal((await get(b,'/api/lore/'+b1.id,'PATCH',{action:'link',target_id:a.id})).created,false);assert.equal((await call(n,path,'PATCH',{action:'link',target_id:a.id})).status,400);await call(b,path,'PATCH',{action:'vote',rating:3});const before=(await get(n,'/api/lore')).ideas.find(i=>i.id===a.id);assert.equal(before.vote_count,2);assert.equal((await call(n,path,'PUT',{title:'Existing A',details:'changed',rev:before.edit_rev})).status,200);const after=(await get(b,'/api/lore')).ideas.find(i=>i.id===a.id);assert.equal(after.vote_count,1);assert.equal(after.own_rating,null);assert.equal((await get(n,'/api/lore')).ideas.find(i=>i.id===a.id).own_rating,5);assert.equal((await get(n,'/api/lore')).links.filter(l=>l.from===a.id&&l.to===b1.id).length,1);assert.equal((await call(n,path,'PATCH',{action:'vote',rating:5,vote_round:0})).status,409);assert.equal((await call(b,path,'PATCH',{action:'vote',rating:2,vote_round:1})).status,200);assert.equal((await get(n,'/api/lore')).ideas.find(i=>i.id===a.id).average,3.5);assert.equal((await get(n,path,'PUT',{title:'Existing A',details:'changed',rev:after.edit_rev})).changed,false);assert.equal((await get(n,'/api/lore')).ideas.find(i=>i.id===a.id).vote_count,2);});

test('world, monster and character ideas can create cross-type links; other maps remain separate',async()=>{const p=await get(n,'/api/lore','POST',{category:'world',title:'Région',details:'',rating:5}),m=await get(b,'/api/lore','POST',{category:'monsters',title:'Créature',details:'',rating:3,parent_id:p.id}),c=await get(n,'/api/lore','POST',{category:'characters',title:'Héros',details:'',rating:4});assert.ok(m.id);assert.equal((await call(b,'/api/lore/'+m.id,'PATCH',{action:'link',target_id:c.id})).status,201);const data=await get(n,'/api/lore');assert.equal(data.ideas.find(x=>x.id===m.id).parent_id,p.id);assert.equal(data.ideas.find(x=>x.id===m.id).category,'monsters');assert.equal(data.ideas.find(x=>x.id===c.id).category,'characters');assert.ok(data.links.some(l=>l.from===m.id&&l.to===c.id));const other=await get(n,'/api/lore','POST',{category:'other',title:'Autre',details:'',rating:5});assert.equal((await call(n,'/api/lore/'+p.id,'PATCH',{action:'link',target_id:other.id})).status,409);});

test('extra spacing is reversible without vote reset or link loss; text edit only resets the other vote',async()=>{const p=await get(n,'/api/lore','POST',{category:'world',title:'Pivot',details:'Détail',rating:5}),c=await get(n,'/api/lore','POST',{category:'monsters',title:'Child',details:'',rating:4,parent_id:p.id});const path='/api/lore/'+p.id;assert.equal((await call(b,path,'PATCH',{action:'vote',rating:3})).status,200);const r=await get(n,path,'PUT',{title:'Pivot',details:'Détail',rev:1,space_extra:true});assert.equal(r.changed,true);assert.equal(r.votes_reset,false);let data=await get(b,'/api/lore'),row=data.ideas.find(i=>i.id===p.id);assert.equal(row.space_extra,true);assert.equal(row.vote_count,2);assert.equal(row.average,4);assert.equal(row.own_rating,3);assert.equal(data.ideas.find(i=>i.id===c.id).parent_id,p.id);assert.equal((await call(n,path,'PUT',{title:'Pivot',details:'Détail',rev:1,space_extra:false})).status,409);assert.equal((await get(b,path,'PUT',{title:'Pivot',details:'Détail',rev:2,space_extra:false})).votes_reset,false);row=(await get(n,'/api/lore')).ideas.find(i=>i.id===p.id);assert.equal(row.space_extra,false);assert.equal(row.vote_count,2);assert.equal((await get(n,path,'PUT',{title:'Pivot modifié',details:'Détail',rev:3,space_extra:true})).votes_reset,true);row=(await get(b,'/api/lore')).ideas.find(i=>i.id===p.id);assert.equal(row.space_extra,true);assert.equal(row.vote_count,1);assert.equal(row.own_rating,null);});

test('reparent replaces the old link and keeps descendants, prior votes, and revision protection',async()=>{
 const make=(title,parent_id)=>get(n,'/api/lore','POST',{category:'world',title,details:'',rating:5,...(parent_id?{parent_id}:{})});
 const a=await make('First'),b1=await make('Second'),child=await make('Child',a.id),leaf=await make('Leaf',child.id),root=await make('IVALIS');
 const path='/api/lore/'+child.id;await call(b,path,'PATCH',{action:'vote',rating:3});
 assert.equal((await call(n,path,'PATCH',{action:'reparent',target_id:b1.id,rev:1})).status,200);
 let data=await get(b,'/api/lore'),row=data.ideas.find(x=>x.id===child.id);
 assert.equal(row.parent_id,b1.id);assert.equal(row.average,4);assert.equal(row.vote_count,2);assert.equal(data.ideas.find(x=>x.id===leaf.id).parent_id,child.id);
 assert.equal((await call(n,path,'PATCH',{action:'reparent',target_id:a.id,rev:1})).status,409);
 assert.equal((await call(n,path,'PATCH',{action:'reparent',target_id:leaf.id,rev:2})).status,409);
 assert.equal((await call(n,'/api/lore/'+root.id,'PATCH',{action:'reparent',target_id:b1.id,rev:1})).status,409);
 assert.equal((await call(n,path,'PATCH',{action:'reparent',target_id:null,rev:2})).status,200);
 row=(await get(n,'/api/lore')).ideas.find(x=>x.id===child.id);assert.equal(row.parent_id,null);assert.equal(row.average,4);
 // Old link documents are preserved, but never resurrect a superseded parent.
 const x=await make('Historical parent'),y=await make('Historical child');
 await call(n,'/api/lore/'+x.id,'PATCH',{action:'link',target_id:y.id});
 assert.equal((await get(n,'/api/lore')).ideas.find(i=>i.id===y.id).parent_id,x.id);
 await call(n,'/api/lore/'+y.id,'PATCH',{action:'reparent',target_id:b1.id,rev:1});
 data=await get(n,'/api/lore');assert.equal(data.ideas.find(i=>i.id===y.id).parent_id,b1.id);assert.equal(data.ideas.find(i=>i.id===x.id).parent_id,null);assert.equal(data.links.some(l=>l.from===x.id&&l.to===y.id),false);
});

test('lore reviews accumulate per viewer, survive own edits and clear only on that viewer’s vote',async()=>{
 const p=await get(n,'/api/lore','POST',{category:'world',title:'Khatarn',details:'Ville froide. Commerce de fer.',rating:5}),path='/api/lore/'+p.id;
 const read=async who=>(await get(who,'/api/lore')).ideas.find(i=>i.id===p.id);
 const marked=(row,field)=>Array.from(row[field].matchAll(/[\p{L}\p{M}\p{N}]+/gu)).filter(m=>row.review?.[field].slice(m.index,m.index+m[0].length).includes('1')).map(m=>m[0]);
 assert.equal((await read(b)).review,null);
 await get(b,path,'PATCH',{action:'vote',rating:4});
 await get(b,path,'PUT',{title:'Khatarn',details:'Ville immense. Commerce de fer.',rev:1});
 assert.deepEqual(marked(await read(n),'details'),['immense']);assert.equal((await read(b)).review,null);
 await get(b,path,'PUT',{title:'Khatarn',details:'Ville immense. Commerce de fer et de laine.',rev:2});
 assert.deepEqual(marked(await read(n),'details'),['immense','et','de','laine']);
 await get(n,path,'PUT',{title:'Khatarn',details:'Ville immense. Commerce de fer et de laine. Fortifiée.',rev:3});
 assert.deepEqual(marked(await read(n),'details'),['immense','et','de','laine']);assert.deepEqual(marked(await read(b),'details'),['Fortifiée']);
 await get(n,path,'PATCH',{action:'vote',rating:5,vote_round:3});
 assert.equal((await read(n)).review,null);assert.deepEqual(marked(await read(b),'details'),['Fortifiée']);
 await get(b,path,'PUT',{title:'Khatarn royale',details:'Ville immense. Commerce de fer et de laine.',rev:4});
 assert.deepEqual(marked(await read(n),'title'),['royale']);assert.equal((await read(n)).review.removed,true);
 await get(n,path,'PUT',{title:'Khatarn royale',details:'Ville immense. Commerce de fer et de laine.',rev:5,space_extra:true});
 assert.deepEqual(marked(await read(n),'title'),['royale']);assert.equal((await read(n)).vote_round,4);
 await get(n,path,'PATCH',{action:'vote',rating:3,vote_round:4});assert.equal((await read(n)).review,null);
});

test('explicit archive scopes keep only the chosen idea or transfer the complete recursive branch; restore returns the branch',async()=>{
 const {loreBranch,loreBranchSnapshot}=await import('./lore-types.js');
 const make=(title,parent_id,category='world')=>get(n,'/api/lore','POST',{title,category,details:'Conserver',rating:5,...(parent_id?{parent_id}:{})});
 const ancestor=await make('Ancestor'),root=await make('Root',ancestor.id),child=await make('Child',root.id,'monsters'),grand=await make('Grandchild',child.id,'characters'),great=await make('Great-grandchild',grand.id),sibling=await make('Unrelated sibling',ancestor.id);
 const read=async()=> (await get(n,'/api/lore')).ideas;
 const plan=async(id,action,scope)=>{const branch=loreBranch(await read(),id);return {action,scope,rev:branch[0].edit_rev,expected:loreBranchSnapshot(branch)};};
 let stale=await plan(root.id,'archive','branch');const other=await make('New descendant',grand.id);assert.equal((await call(n,'/api/lore/'+root.id,'PATCH',stale)).status,409);
 let before=await read();assert.equal(before.find(i=>i.id===root.id).state,'active');
 let res=await call(n,'/api/lore/'+root.id,'PATCH',await plan(root.id,'archive','branch'));assert.equal(res.status,200);assert.equal((await res.json()).count,5);
 let rows=await read(),p=id=>rows.find(i=>i.id===id);for(const id of [root,child,grand,great,other])assert.equal(p(id.id).state,'archived');assert.equal(p(child.id).parent_id,root.id);assert.equal(p(grand.id).parent_id,child.id);assert.equal(p(great.id).parent_id,grand.id);assert.equal(p(ancestor.id).state,'active');assert.equal(p(sibling.id).state,'active');
 res=await call(n,'/api/lore/'+root.id,'PATCH',await plan(root.id,'restore','branch'));assert.equal(res.status,200);assert.equal((await res.json()).count,5);rows=await read();
 for(const id of [root,child,grand,great,other]){assert.equal(p(id.id).state,'active');assert.equal(p(id.id).average,5);assert.equal(p(id.id).details,'Conserver');}assert.equal(p(root.id).parent_id,ancestor.id);
 res=await call(n,'/api/lore/'+root.id,'PATCH',await plan(root.id,'archive','single'));assert.equal(res.status,200);assert.deepEqual(await res.json(),{id:root.id,count:1,detached:1});
 rows=await read();assert.equal(p(root.id).state,'archived');assert.equal(p(child.id).state,'active');assert.equal(p(child.id).parent_id,null);assert.equal(p(grand.id).parent_id,child.id);assert.equal(p(great.id).parent_id,grand.id);
 res=await call(n,'/api/lore/'+root.id,'PATCH',await plan(root.id,'restore','single'));assert.equal(res.status,200);rows=await read();assert.equal(p(root.id).state,'active');assert.equal(p(child.id).parent_id,null);
});

test('place flag is optional, shared, reversible and does not reset votes or links',async()=>{
 const p=await get(n,'/api/lore','POST',{category:'world',title:'Map place',details:'Text',rating:5,is_place:true});
 const path='/api/lore/'+p.id;
 await get(b,path,'PATCH',{action:'vote',rating:4});
 const child=await get(n,'/api/lore','POST',{category:'world',title:'Child place',details:'',rating:4,parent_id:p.id});
 let row=(await get(b,'/api/lore')).ideas.find(i=>i.id===p.id);assert.equal(row.is_place,true);assert.equal(row.vote_count,2);
 const r=await get(b,path,'PUT',{title:'Map place',details:'Text',rev:1,is_place:false,space_extra:true});
 assert.equal(r.changed,true);assert.equal(r.votes_reset,false);
 let data=await get(n,'/api/lore');row=data.ideas.find(i=>i.id===p.id);assert.equal(row.is_place,false);assert.equal(row.vote_count,2);assert.equal(row.space_extra,true);assert.equal(data.ideas.find(i=>i.id===child.id).parent_id,p.id);
 assert.equal((await call(n,path,'PUT',{title:'Map place',details:'Text',rev:2,is_place:'true'})).status,400);
 await get(n,path,'PUT',{title:'Map place updated',details:'Text',rev:2,is_place:true});
 row=(await get(b,'/api/lore')).ideas.find(i=>i.id===p.id);assert.equal(row.is_place,true);assert.equal(row.vote_count,1);assert.equal(row.own_rating,null);
});

test('structured lore text round-trips with headings and no schema migration, while old metadata-only edits keep votes',async()=>{
 const {serializeLoreRows,isStructuredLore,loreRows}=await import('./lore-editor.js');
 const {id:legacy}=await get(n,'/api/lore','POST',{title:'Fiche ancienne',category:'world',details:'ARCHITECTURE\n- Ancien texte',rating:5});
 await get(b,'/api/lore/'+legacy,'PATCH',{action:'vote',rating:4});
 const edited=await get(n,'/api/lore/'+legacy,'PUT',{title:'Fiche ancienne',details:'ARCHITECTURE\n- Ancien texte',rev:1,space_extra:true});
 assert.equal(edited.votes_reset,false);
 let item=(await get(n,'/api/lore')).ideas.find(i=>i.id===legacy);assert.equal(item.details,'ARCHITECTURE\n- Ancien texte');assert.equal(item.vote_count,2);assert.equal(isStructuredLore(item.details),false);
 const details=serializeLoreRows([{kind:'heading',text:'Architecture'},{kind:'bullet',text:'Ancien texte'},{kind:'bullet',text:'Nouveau texte'}]);
 const creation=await call(n,'/api/lore','POST',{title:'Nouvelle fiche',category:'world',details,rating:5});assert.equal(creation.status,201);
 const {id:newId}=await creation.json();assert.equal((await get(b,'/api/lore')).ideas.find(i=>i.id===newId).details,details);
 const r=await get(n,'/api/lore/'+legacy,'PUT',{title:'Fiche ancienne',details,rev:2});assert.equal(r.votes_reset,true);
 item=(await get(b,'/api/lore')).ideas.find(i=>i.id===legacy);assert.equal(item.details,details);assert.equal(item.vote_count,1);assert.equal(item.own_rating,null);
 const last=loreRows(item.details).at(-1);assert.ok(item.review.details.slice(last.offset,last.offset+last.text.length).includes('1'));
});

test('vote comments are personal shared feedback, with independent unread revisions',async()=>{
 const r=await call(n,'/api/lore','POST',{title:'Feedback test',details:'Text',category:'world',rating:5}),id=(await r.json()).id,path='/api/lore/'+id;
 const read=async api=>(await get(api,'/api/lore')).ideas.find(i=>i.id===id);
 assert.equal((await read(n)).unread_comment,false);
 assert.equal((await call(b,path,'PATCH',{action:'comment',comment:'No vote',comment_rev:0,vote_round:0,rating:3})).status,409);
 assert.equal((await call(n,path,'PATCH',{action:'comment',comment:'Très bonne idée',comment_rev:0,vote_round:0,rating:5})).status,200);
 assert.equal((await read(n)).unread_comment,false);assert.equal((await read(b)).unread_comment,true);
 assert.equal((await read(b)).comments.nico.text,'Très bonne idée');assert.equal((await read(b)).comments.nico.comment_rating,5);
 assert.equal((await call(b,path,'PATCH',{action:'comment_seen',comment_rev:1})).status,200);assert.equal((await read(b)).unread_comment,false);
 assert.equal((await call(n,path,'PATCH',{action:'vote',rating:4})).status,200);assert.equal((await read(b)).unread_comment,false);assert.equal((await read(b)).comments.nico.rev,1);
 assert.equal((await call(n,path,'PATCH',{action:'vote',rating:5})).status,200);assert.equal((await read(b)).unread_comment,false);
 assert.equal((await call(b,path,'PATCH',{action:'vote',rating:3})).status,200);
 assert.equal((await call(b,path,'PATCH',{action:'comment',comment:'À détailler',comment_rev:0,vote_round:0,rating:3})).status,200);
 assert.equal((await read(n)).unread_comment,true);assert.equal((await read(b)).unread_comment,false);
 assert.equal((await read(n)).average,4);assert.equal((await read(n)).edit_rev,1);
 assert.equal((await call(n,path,'PATCH',{action:'comment',comment:'Modifié',comment_rev:1,vote_round:0,rating:5})).status,200);
 assert.equal((await call(n,path,'PATCH',{action:'comment',comment:'Concurrent',comment_rev:1,vote_round:0,rating:5})).status,409);
 assert.equal((await call(b,path,'PATCH',{action:'comment_seen',comment_rev:1})).status,409);assert.equal((await read(b)).unread_comment,true);
 assert.equal((await call(b,path,'PATCH',{action:'comment_seen',comment_rev:2})).status,200);assert.equal((await read(b)).unread_comment,false);
 assert.equal((await call(n,path,'PUT',{title:'Feedback test',details:'New',rev:1})).status,200);
 assert.equal((await read(n)).vote_count,1);assert.equal((await read(n)).own_rating,5);assert.equal((await read(n)).comments.ben.text,'À détailler');assert.equal((await read(n)).comments.ben.previous,true);
 assert.equal((await call(n,path,'PATCH',{action:'comment',comment:'Old',comment_rev:2,vote_round:0,rating:5})).status,409);
 assert.equal((await call(n,path,'PATCH',{action:'vote',rating:4,vote_round:1})).status,200);
 assert.equal((await call(n,path,'PATCH',{action:'comment',comment:'',comment_rev:2,vote_round:1,rating:4})).status,200);
 assert.equal((await read(b)).unread_comment,false);
 const m=createAPI(store,{role:'nico',uid:'muse-uid',includeComments:false,release:async()=>''});
 assert.equal((await read(m)).comments,undefined);assert.equal((await call(m,path,'PATCH',{action:'comment_seen',comment_rev:1})).status,404);
});

test('lore chat preserves legacy comments, appends messages, and tracks each reader independently',async()=>{
 const p=await call(n,'/api/lore','POST',{category:'world',title:'Discussion',details:'',rating:5}),id=(await p.json()).id,path='/api/lore/'+id;
 const read=async who=>(await get(who,'/api/lore')).ideas.find(i=>i.id===id);
 await call(n,path,'PATCH',{action:'comment',comment:'Ancien commentaire',comment_rev:0,vote_round:0,rating:5});
 const send=async(who,message,message_id=crypto.randomUUID())=>{const r=await call(who,path,'PATCH',{action:'chat_send',message,message_id});assert.ok(r.ok,await r.clone().text());return message_id;};
 const first=await send(b,'Message sans avoir voté'),second=await send(n,'Réponse'),third=await send(b,'Autre message');
 await send(b,'Autre message',third);
 const chat=await get(n,path);
 assert.deepEqual(chat.messages.map(m=>m.text),['Ancien commentaire','Message sans avoir voté','Réponse','Autre message']);
 assert.deepEqual(chat.messages.map(m=>m.unread),[false,true,false,true]);assert.equal((await read(n)).unread_comment,true);assert.equal((await read(b)).unread_comment,true);
 assert.equal((await call(n,path,'PATCH',{action:'chat_seen',message_id:second})).status,404);
 await call(n,path,'PATCH',{action:'chat_seen',message_id:first});assert.equal((await read(n)).unread_comment,true);
 await call(n,path,'PATCH',{action:'chat_seen',message_id:third});assert.equal((await read(n)).unread_comment,false);
 await call(n,path,'PATCH',{action:'chat_seen',message_id:first});assert.equal((await read(n)).unread_comment,false);
 await call(b,path,'PATCH',{action:'chat_seen',message_id:second});assert.equal((await read(b)).unread_comment,true);
 await call(b,path,'PATCH',{action:'comment_seen',comment_rev:1});assert.equal((await read(b)).unread_comment,false);
 await call(b,path,'PATCH',{action:'vote',rating:3});assert.equal((await read(n)).unread_comment,false);assert.equal((await read(n)).vote_count,2);
 const m=createAPI(store,{role:'nico',uid:'muse',includeComments:false,release:async()=>''});
 assert.equal((await call(m,path)).status,404);assert.equal((await call(m,path,'PATCH',{action:'chat_send',message:'Blocked',message_id:crypto.randomUUID()})).status,404);assert.equal((await read(m)).unread_comment,undefined);
 await call(n,path,'PATCH',{action:'archive'});assert.equal((await get(b,path)).messages.length,4);assert.equal((await call(b,path,'PATCH',{action:'chat_send',message:'Archived',message_id:crypto.randomUUID()})).status,404);
});

test('thumb reactions are per-person and do not send a message or change votes',async()=>{
 const p=await call(n,'/api/lore','POST',{category:'world',title:'Réactions',details:'',rating:3}),id=(await p.json()).id,path='/api/lore/'+id;
 await call(b,path,'PATCH',{action:'vote',rating:2});await call(b,path,'PATCH',{action:'comment',comment:'Ancien',comment_rev:0,vote_round:0,rating:2});
 const msg=crypto.randomUUID();await call(b,path,'PATCH',{action:'chat_send',message:'👍',message_id:msg});
 const react=(who,message_id,liked)=>call(who,path,'PATCH',{action:'chat_react',message_id,liked});
 assert.equal((await react(n,msg,true)).status,200);assert.equal((await react(n,msg,true)).status,200);
 assert.equal((await react(b,msg,true)).status,200);assert.equal((await react(n,'legacy-ben',true)).status,200);
 let data=await get(n,path);assert.equal(data.messages.length,2);assert.deepEqual(data.messages[1].reactions,['ben','nico']);assert.deepEqual(data.messages[0].reactions,['nico']);
 await react(n,msg,false);data=await get(b,path);assert.deepEqual(data.messages[1].reactions,['ben']);
 assert.equal((await react(n,crypto.randomUUID(),true)).status,404);
 assert.equal((await react(n,msg,'yes')).status,400);
 const rows=(await get(n,'/api/lore')).ideas.find(i=>i.id===id);assert.equal(rows.comments.nico.rating,3);assert.equal(rows.comments.ben.rating,2);assert.equal(rows.average,2.5);
 const muse=createAPI(store,{role:'nico',uid:'muse',includeComments:false,release:async()=>''});assert.equal((await react(muse,msg,true)).status,404);
 await call(n,path,'PATCH',{action:'archive'});assert.equal((await react(n,msg,true)).status,404);
});

test('open lore fiche fetches current peer changes and real vote round, not only chat',async()=>{
 const p=await call(n,'/api/lore','POST',{category:'world',title:'Review fresh',details:'\u2063## Histoire\n• Première ligne.',rating:4}),id=(await p.json()).id,path='/api/lore/'+id;
 await call(b,path,'PATCH',{action:'vote',rating:5});
 const next='\u2063## Histoire\n• Première ligne étendue.\n• Nouvelle idée de Ben.';
 const before=await get(n,path);assert.equal(before.idea.review,null);
 assert.equal((await call(b,path,'PUT',{title:'Review fresh',details:next,rev:1})).status,200);
 const after=await get(n,path);assert.equal(after.idea.details,next);assert.equal(after.idea.own_rating,null);assert.equal(after.idea.vote_round,1);
 const start=next.indexOf('Nouvelle idée de Ben');assert.equal(after.idea.review.details.slice(start,start+'Nouvelle idée de Ben'.length),'1'.repeat('Nouvelle idée de Ben'.length));
 assert.equal((await get(b,path)).idea.review,null);
 await call(n,path,'PATCH',{action:'vote',rating:3,vote_round:1});
 assert.equal((await get(n,path)).idea.review,null);
 assert.equal((await get(n,path)).idea.comments.nico.rating,3);
});

test('unread idea is personal, exact round, cleared by opening not by a global refresh',async()=>{
 const p=await call(b,'/api/lore','POST',{category:'world',title:'Unseen',details:'Ancienne idée.',rating:4}),id=(await p.json()).id,path='/api/lore/'+id;
 const read=async who=>(await get(who,'/api/lore')).ideas.find(i=>i.id===id);
 const seen=(who,vote_round)=>call(who,path,'PATCH',{action:'idea_seen',vote_round});
 assert.equal((await read(n)).unread_idea,true);assert.equal((await read(b)).unread_idea,false);
 assert.equal((await get(n,path)).idea.unread_idea,true);assert.equal((await read(n)).unread_idea,true);
 assert.equal((await seen(n,0)).status,200);assert.equal((await read(n)).unread_idea,false);assert.equal((await read(n)).own_rating,null);
 await call(n,path,'PATCH',{action:'vote',rating:5});
 await call(b,path,'PUT',{title:'Unseen',details:'Ancienne idée. Nouvelle idée.',rev:1});
 assert.equal((await read(n)).unread_idea,true);assert.equal((await read(b)).unread_idea,false);assert.ok((await read(n)).review);
 assert.equal((await seen(n,0)).status,409);assert.equal((await read(n)).unread_idea,true);
 assert.equal((await seen(n,1)).status,200);assert.equal((await read(n)).unread_idea,false);assert.ok((await read(n)).review);
 // Another revision after opening must be unseen again.
 await call(b,path,'PUT',{title:'Unseen',details:'Ancienne idée. Nouvelle idée. Autre ajout.',rev:2});
 assert.equal((await read(n)).unread_idea,true);
 // A normal vote by Ben does not create an additional unread event.
 await call(b,path,'PATCH',{action:'vote',rating:5,vote_round:2});assert.equal((await read(n)).unread_idea,true);
 await seen(n,2);await call(b,path,'PATCH',{action:'vote',rating:3,vote_round:2});assert.equal((await read(n)).unread_idea,false);
 // Author identity is the actual latest editor rather than the original proposer.
 await call(n,path,'PUT',{title:'Unseen',details:'Modification Nico.',rev:3});
 assert.equal((await read(n)).unread_idea,false);assert.equal((await read(b)).unread_idea,true);
 const muse=createAPI(store,{role:'nico',uid:'muse',includeComments:false,release:async()=>''});assert.equal((await seen(muse,3)).status,404);assert.equal((await read(muse)).unread_idea,undefined);
});

test('lore titles capitalize the first letter without changing the rest or disturbing old votes',async()=>{
 const p=await call(n,'/api/lore','POST',{category:'world',title:'éclat de Khatarn',details:'',rating:5}),id=(await p.json()).id,path='/api/lore/'+id;
 assert.equal((await get(n,path)).idea.title,'Éclat de Khatarn');
 await call(b,path,'PATCH',{action:'vote',rating:3});
 let updated=await call(n,path,'PUT',{title:'étude de Khatarn',details:'',rev:1});
 assert.equal((await updated.json()).votes_reset,true);
 assert.equal((await get(n,path)).idea.title,'Étude de Khatarn');
 // Simulate historical lowercase data; displaying or saving unchanged
 // title capitalization must not rewrite this historical record or reset votes.
 const old=map.get('lore_ideas/'+id);map.set('lore_ideas/'+id,{...old,title:'étude de Khatarn'});
 await call(n,path,'PATCH',{action:'vote',rating:4,vote_round:1});
 updated=await call(n,path,'PUT',{title:'Étude de Khatarn',details:'',rev:2,space_extra:true});
 const result=await updated.json();assert.equal(result.votes_reset,false);assert.equal(result.changed,true);
 assert.equal((await get(n,path)).idea.title,'étude de Khatarn');
 assert.equal((await get(n,path)).idea.own_rating,4);
});

test('editor carries only a valid current rating; stale or assistant ratings are never invented',async()=>{
 const p=await get(n,'/api/lore','POST',{category:'world',title:'Carry rating',details:'First',rating:5}),path='/api/lore/'+p.id;
 await call(b,path,'PATCH',{action:'vote',rating:3});
 let r=await get(b,path,'PUT',{title:'Carry rating',details:'Ben edit',rev:1});assert.equal(r.vote_preserved,true);
 let nView=(await get(n,path)).idea,bView=(await get(b,path)).idea;
 assert.equal(nView.own_rating,null);assert.equal(bView.own_rating,3);assert.equal(bView.vote_count,1);assert.equal(nView.average,3);
 assert.equal((await call(n,path,'PATCH',{action:'vote',rating:2,vote_round:0})).status,409);
 assert.equal((await call(n,path,'PATCH',{action:'vote',rating:4,vote_round:1})).status,200);
 r=await get(n,path,'PUT',{title:'Carry rating',details:'Nico edit',rev:2});assert.equal(r.vote_preserved,true);
 assert.equal((await get(n,path)).idea.own_rating,4);assert.equal((await get(b,path)).idea.own_rating,null);
 r=await get(b,path,'PUT',{title:'Carry rating',details:'Ben unvoted edit',rev:3});assert.equal(r.vote_preserved,false);
 assert.equal((await get(b,path)).idea.vote_count,0);
 await call(n,path,'PATCH',{action:'vote',rating:4,vote_round:3});
 const m=createAPI(store,{role:'nico',uid:'muse',includeComments:false,release:async()=>''});
 r=await get(m,path,'PUT',{title:'Carry rating',details:'Assistant edit',rev:4});assert.equal(r.vote_preserved,false);
 assert.equal((await get(n,path)).idea.vote_count,0);
});

test('existing world idea changes type without losing its identity, image, descendants or editor vote',async()=>{
 const make=(title,category,parent_id)=>get(n,'/api/lore','POST',{title,category,details:'Test',rating:5,...(parent_id?{parent_id}:{})});
 const root=await make('Region type','world'),idea=await make('Idea type','monsters',root.id),child=await make('Child type','world',idea.id);
 const path='/api/lore/'+idea.id,doc='lore_ideas/'+idea.id,asset=crypto.randomUUID();
 map.set(doc,{...map.get(doc),image_asset:asset});
 await call(b,path,'PATCH',{action:'vote',rating:3});
 const update=await get(n,path,'PUT',{title:'Idea type',details:'Test',category:'characters',rev:1});
 assert.equal(update.changed,true);assert.equal(update.votes_reset,true);assert.equal(update.vote_preserved,true);
 let row=(await get(n,'/api/lore')).ideas.find(i=>i.id===idea.id);
 assert.equal(row.category,'characters');assert.equal(row.parent_id,root.id);assert.equal(row.image_asset,asset);assert.equal(row.own_rating,5);
 const peer=await get(b,'/api/lore');assert.equal(peer.ideas.find(i=>i.id===child.id).parent_id,idea.id);assert.equal(peer.ideas.find(i=>i.id===idea.id).own_rating,null);assert.equal(peer.ideas.find(i=>i.id===idea.id).unread_idea,true);
 assert.equal((await call(n,path,'PUT',{title:'Idea type',details:'Test',category:'other',rev:2})).status,400);
 assert.equal((await call(n,path,'PUT',{title:'Idea type',details:'Test',category:'invalid',rev:2})).status,400);
 assert.equal((await call(n,path,'PUT',{title:'Idea type',details:'Test',category:'world',rev:1})).status,409);
 assert.equal((await get(n,path,'PUT',{title:'Idea type',details:'Test',category:'characters',rev:2})).changed,false);
 assert.equal((await get(n,path,'PUT',{title:'Idea type',details:'Test',category:'world',rev:2})).changed,true);
 const nucleus=await make('IVALIS','world');assert.equal((await call(n,'/api/lore/'+nucleus.id,'PUT',{title:'IVALIS',details:'Test',category:'monsters',rev:1})).status,400);
});

test('long Lore text creates and edits without the old character ceiling; storage constraint never truncates',async()=>{
 const original='Une longue légende ancienne. '.repeat(700).trim(),changed=original+' Une nouvelle phrase.';
 assert.ok(original.length>4000);
 const created=await call(n,'/api/lore','POST',{title:'Long lore',category:'world',details:original,rating:5});assert.equal(created.status,201);
 const {id}=await created.json(),path='/api/lore/'+id;
 await call(b,path,'PATCH',{action:'vote',rating:4});
 const edit=await call(n,path,'PUT',{title:'Long lore',details:changed,rev:1});assert.equal(edit.status,200);assert.equal((await edit.json()).vote_preserved,true);
 const peer=(await get(b,'/api/lore')).ideas.find(i=>i.id===id);assert.equal(peer.details,changed);assert.equal(peer.review.details.length,changed.length);assert.equal(peer.own_rating,null);
 assert.equal((await call(n,path,'PUT',{title:'Long lore',details:'é'.repeat(300000),rev:2})).status,413);
 assert.equal((await get(n,'/api/lore')).ideas.find(i=>i.id===id).details,changed);
});

test('race prompt descriptions are shared, isolated by sex, and revision-protected',async()=>{
 const male='/api/lore-races/vargen_male',female='/api/lore-races/vargen_femelle';
 const baseline=await get(n,male);assert.equal(baseline.rev,0);assert.match(baseline.description,/Vargens/);
 const saved=await get(n,male,'PUT',{rev:0,description:'Descriptif mâle personnalisé.'});assert.equal(saved.rev,1);
 assert.equal((await get(b,male)).description,saved.description);assert.equal((await get(b,female)).rev,0);
 assert.equal((await call(b,male,'PUT',{rev:0,description:'Obsolète'})).status,409);
 assert.equal((await get(b,female,'PUT',{rev:0,description:'Descriptif femelle.'})).rev,1);
 assert.equal((await get(n,female)).description,'Descriptif femelle.');assert.equal((await get(n,male)).description,saved.description);
 assert.equal((await call(n,'/api/lore-races/invalid_male')).status,404);
 assert.equal((await call(n,male,'PUT',{rev:1,description:42})).status,400);
 const nonmember=createAPI(store,{role:'nico',uid:'muse',includeComments:false,release:async()=>''});assert.equal((await call(nonmember,male)).status,404);
});

test('Ophior age descriptions have four independent shared revisions and legacy profile stays unchanged',async()=>{
 const path=age=>'/api/lore-races/ophior_age_'+age;
 const first=await get(n,path('un')),second=await get(n,path('deux'));
 assert.notEqual(first.description,second.description);
 const old=await get(n,'/api/lore-races/ophior_male');
 assert.equal((await get(n,path('un'),'PUT',{rev:0,description:'Premier âge personnalisé'})).rev,1);
 assert.equal((await get(b,path('un'))).description,'Premier âge personnalisé');
 assert.deepEqual(await get(b,path('deux')),second);
 assert.deepEqual(await get(b,'/api/lore-races/ophior_male'),old);
 assert.equal((await call(b,path('un'),'PUT',{rev:0,description:'stale'})).status,409);
 assert.equal((await call(n,path('cinq'))).status,404);
});

test('delete confirmation scopes remove only the selected idea or its entire recursive branch, including archives',async()=>{
 const {loreBranch,loreBranchSnapshot}=await import('./lore-types.js');
 const make=(title,parent_id,category='world')=>get(n,'/api/lore','POST',{title,category,details:'Keep unrelated ideas',rating:5,...(parent_id?{parent_id}:{})});
 const ancestor=await make('Delete ancestor'),root=await make('Delete root',ancestor.id),child=await make('Delete child',root.id,'monsters'),grand=await make('Delete grandchild',child.id,'characters'),sibling=await make('Delete sibling',ancestor.id);
 const read=async()=> (await get(b,'/api/lore')).ideas;
 const plan=async(id,action,scope)=>{const branch=loreBranch(await read(),id);return {action,scope,rev:branch[0].edit_rev,expected:loreBranchSnapshot(branch)};};
 const stale=await plan(root.id,'delete','branch'),newChild=await make('New delete descendant',grand.id);
 assert.equal((await call(b,'/api/lore/'+root.id,'PATCH',stale)).status,409);
 assert.ok((await read()).some(i=>i.id===root.id));
 assert.equal((await call(b,'/api/lore/'+root.id,'PATCH',{action:'delete',scope:'branch'})).status,400);
 let res=await call(b,'/api/lore/'+root.id,'PATCH',await plan(root.id,'delete','single'));
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{id:root.id,count:1,detached:1});
 let rows=await read(),p=id=>rows.find(i=>i.id===id);assert.equal(p(root.id),undefined);assert.equal(p(child.id).parent_id,null);assert.equal(p(grand.id).parent_id,child.id);assert.equal(p(newChild.id).parent_id,grand.id);
 assert.equal(p(child.id).average,5);assert.equal(p(ancestor.id).state,'active');assert.equal(p(sibling.id).parent_id,ancestor.id);
 res=await call(b,'/api/lore/'+child.id,'PATCH',await plan(child.id,'archive','branch'));assert.equal(res.status,200);
 res=await call(n,'/api/lore/'+child.id,'PATCH',await plan(child.id,'delete','branch'));assert.equal(res.status,200);assert.equal((await res.json()).count,3);
 rows=await read();for(const id of [child,grand,newChild])assert.equal(p(id.id),undefined);assert.ok(p(ancestor.id));assert.ok(p(sibling.id));
 const leaf=await make('Leaf to delete',ancestor.id);
 res=await call(n,'/api/lore/'+leaf.id,'PATCH',await plan(leaf.id,'delete','single'));assert.equal(res.status,200);assert.equal((await res.json()).count,1);
});
