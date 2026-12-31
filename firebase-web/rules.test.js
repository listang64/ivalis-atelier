import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';import {doc,collection,getDoc,getDocs,query,where,setDoc,deleteDoc,runTransaction,serverTimestamp,Timestamp,getAggregateFromServer,count,sum} from 'firebase/firestore';import {copiedCollections} from './lore-copy.js';import {createAPI} from './api.js';
if(!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Tests à exécuter uniquement sur un émulateur');
const env=await initializeTestEnvironment({projectId:'demo-ivalis-atelier',firestore:{host:'127.0.0.1',port:8183,rules:readFileSync(new URL('./firestore.rules.template',import.meta.url),'utf8')}});
const claims=email=>({email,email_verified:true,firebase:{sign_in_provider:'google.com'}});
const n=env.authenticatedContext('nico-uid',claims('nico@example.test')).firestore(),b=env.authenticatedContext('ben-uid',claims('ben@example.test')).firestore(),x=env.authenticatedContext('outsider',claims('other@example.test')).firestore(),anon=env.unauthenticatedContext().firestore();
const unverified=env.authenticatedContext('false-nico',{...claims('nico@example.test'),email_verified:false}).firestore();
const unpack=s=>s.exists()?s.data():null;const fakeStore=db=>({get:async(c,i)=>unpack(await getDoc(doc(db,c,i))),list:async(c,f)=>(await getDocs(f?query(collection(db,c),where(...f)):collection(db,c))).docs.map(s=>s.data()),chunks:async()=>[],transaction:fn=>runTransaction(db,async tr=>{const lines=[];const done=await fn({get:async(c,i)=>unpack(await tr.get(doc(db,c,i))),set:(c,i,d)=>{tr.set(doc(db,c,i),d);lines.push([c,i]);},delete:(c,i)=>{tr.delete(doc(db,c,i));lines.push([c,i]);}});for(const [c,i] of lines)if(copiedCollections.includes(c))tr.set(doc(db,'lore_changes',c+'~'+i),{c,id:i,at:serverTimestamp()});return done;})});
const aa=(db,role,uid)=>createAPI(fakeStore(db),{role,uid,release:async()=> 'release'});const a=aa(n,'nico','nico-uid'),c=aa(b,'ben','ben-uid');const call=(api,path,method='GET',p)=>api(path,{method,...(p?{body:JSON.stringify(p)}:{})});
await env.clearFirestore();
await env.withSecurityRulesDisabled(async context=>{const db=context.firestore();for(const role of ['nico','ben'])await setDoc(doc(db,'task_recap_seen',role),{viewer_id:'old-'+role,viewer_role:role,through_seq:0,through_validation_seq:0,through_patch_version:609});await setDoc(doc(db,'prompt_notebook','1'),{id:1,rev:1,contents:JSON.stringify({groups:[],bubbles:[]})});await setDoc(doc(db,'migration_meta','snapshot'),{private:true});});
test('deny outsiders and unverified users; role docs private',async()=>{await assertFails(getDocs(collection(anon,'tasks')));await assertFails(getDocs(collection(x,'tasks')));await assertFails(getDocs(collection(unverified,'tasks')));await assertSucceeds(getDoc(doc(n,'task_recap_seen','nico')));await assertFails(getDoc(doc(n,'task_recap_seen','ben')));await assertFails(getDoc(doc(n,'migration_meta','snapshot')));});
let id,loreId,sheetId;
const task={title:'New',description:'Note',space:'core',sector:'rp',owner:'both',priority:'high',status:'todo',due:'',link:'',note_red:[]};
test('authenticated task creation, reassign, validation and recap using real rules',async()=>{let r=await call(a,'/api/tasks','POST',task);assert.equal(r.status,201,await r.clone().text());id=(await r.json()).id;assert.equal((await call(c,'/api/tasks')).status,200);r=await call(c,'/api/tasks/'+id,'PUT',{...task,owner:'ben',status:'done',rev:1});assert.equal(r.status,200,await r.clone().text());assert.equal((await call(a,'/api/tasks/'+id,'PUT',{...task,rev:1})).status,409);const rec=await (await call(a,'/api/task-recap')).json();assert.equal(rec.validated[0].title,'New');assert.equal((await call(a,'/api/task-recap','POST',{validationThrough:rec.validationThrough})).status,200);});
test('prompts, sheets and lore with isolated votes',async()=>{let r=await call(a,'/api/prompts','PUT',{rev:1,bubbles:[{id:crypto.randomUUID(),space:'nico',group:null,text:'Prompt'}],groups:[]});assert.equal(r.status,200,await r.clone().text());r=await call(a,'/api/tasks/'+id+'/sheets','POST',{title:'Feuille',rows:2,cols:2,cells:{A1:'Test'},headings:['A1'],layout:{merges:[],widths:{},heights:{}}});assert.equal(r.status,201,await r.clone().text());sheetId=(await r.json()).id;r=await call(a,'/api/lore','POST',{title:'Lore',details:'Détail',category:'world',rating:5});assert.equal(r.status,201,await r.clone().text());loreId=(await r.json()).id;r=await call(c,'/api/lore/'+loreId,'PATCH',{action:'vote',rating:3});assert.equal(r.status,200,await r.clone().text());await assertFails(setDoc(doc(b,'lore_votes',loreId+'_nico'),{idea_id:loreId,voter_role:'nico',voter_id:'nico-uid',rating:1}));assert.equal((await (await call(a,'/api/lore')).json()).ideas[0].average,4);});
test('questions private and no write access to reports',async()=>{const r=await call(a,'/api/questions','POST',{title:'Question',questions:['Test ?']});assert.equal(r.status,201,await r.clone().text());const id=(await r.json()).id;await assertFails(getDoc(doc(b,'question_groups',id)));const qs=await (await call(c,'/api/questions')).json();assert.deepEqual(qs,[]);await assertFails(setDoc(doc(n,'reports','foo'),{date:'2026-12-27'}));});
test('new Lore relationship works with existing private Firestore rules',async()=>{const p=await call(a,'/api/lore','POST',{category:'monsters',title:'Parent',details:'',rating:4});assert.equal(p.status,201,await p.clone().text());const parent_id=(await p.json()).id;const r=await call(c,'/api/lore','POST',{category:'monsters',title:'Child',details:'',rating:5,parent_id});assert.equal(r.status,201,await r.clone().text());const id=(await r.json()).id;assert.equal((await getDoc(doc(n,'lore_ideas',id))).data().parent_id,parent_id);await assertFails(getDoc(doc(x,'lore_ideas',id)));await assertFails(getDoc(doc(anon,'lore_ideas',id)));assert.equal((await call(a,'/api/lore/'+id,'PATCH',{action:'vote',rating:3})).status,200);assert.equal((await call(c,'/api/lore/'+id,'PATCH',{action:'archive'})).status,200);assert.equal((await getDoc(doc(n,'lore_ideas',id))).data().parent_id,parent_id);});
test('private shared lore links and round reset enforced in real rules',async()=>{const p=await call(a,'/api/lore','POST',{category:'monsters',title:'A',details:'',rating:5});const id=(await p.json()).id;const q=await call(c,'/api/lore','POST',{category:'monsters',title:'B',details:'',rating:4});const other=(await q.json()).id;const r=await call(a,'/api/lore/'+id,'PATCH',{action:'link',target_id:other});assert.equal(r.status,201,await r.clone().text());const linkId=(await r.json()).id;await assertSucceeds(getDoc(doc(b,'lore_links',linkId)));await assertFails(getDoc(doc(x,'lore_links',linkId)));await assertFails(getDoc(doc(anon,'lore_links',linkId)));await assertFails(setDoc(doc(x,'lore_links',id+'_'+id),{from:id,to:id,created_at:1}));assert.equal((await call(c,'/api/lore/'+id,'PATCH',{action:'vote',rating:2})).status,200);let res=await call(c,'/api/lore/'+id,'PUT',{title:'New version',details:'',rev:1});assert.equal(res.status,200,await res.clone().text());assert.equal((await (await call(a,'/api/lore')).json()).ideas.find(i=>i.id===id).vote_count,1);await assertFails(setDoc(doc(n,'lore_votes',id+'_nico'),{idea_id:id,voter_id:'nico-uid',voter_role:'nico',rating:5}));res=await call(a,'/api/lore/'+id,'PATCH',{action:'vote',rating:5,vote_round:1});assert.equal(res.status,200,await res.clone().text());assert.equal((await (await call(c,'/api/lore')).json()).ideas.find(i=>i.id===id).own_rating,2);await assertSucceeds(getDoc(doc(b,'lore_links',linkId)));});
test('mixed world links obey real rules and preserve isolation across other maps',async()=>{const p=await call(a,'/api/lore','POST',{category:'world',title:'Monde',details:'',rating:5});assert.equal(p.status,201);const root=(await p.json()).id;const m=await call(c,'/api/lore','POST',{category:'monsters',title:'M',details:'',rating:4,parent_id:root});assert.equal(m.status,201);const monster=(await m.json()).id;const q=await call(a,'/api/lore','POST',{category:'characters',title:'P',details:'',rating:4});const person=(await q.json()).id;const r=await call(c,'/api/lore/'+monster,'PATCH',{action:'link',target_id:person});assert.equal(r.status,201,await r.clone().text());const linkId=(await r.json()).id;await assertSucceeds(getDoc(doc(n,'lore_links',linkId)));await assertFails(getDoc(doc(x,'lore_links',linkId)));const s=await call(a,'/api/lore','POST',{category:'scenarios',title:'S',details:'',rating:4});const scenario=(await s.json()).id;await assertFails(setDoc(doc(n,'lore_links',[root,scenario].sort().join('_')),{from:root,to:scenario,created_at:1}));});
test('spacing-only edits are authorised for members but preserve votes under real rules',async()=>{const p=await call(a,'/api/lore','POST',{category:'world',title:'Spacing',details:'Text',rating:5});assert.equal(p.status,201);const id=(await p.json()).id;assert.equal((await call(c,'/api/lore/'+id,'PATCH',{action:'vote',rating:3})).status,200);const r=await call(a,'/api/lore/'+id,'PUT',{title:'Spacing',details:'Text',rev:1,space_extra:true});assert.equal(r.status,200,await r.clone().text());const row=(await getDoc(doc(b,'lore_ideas',id))).data();assert.equal(row.space_extra,true);assert.equal(row.vote_round??0,0);const data=await (await call(c,'/api/lore')).json();assert.equal(data.ideas.find(i=>i.id===id).vote_count,2);await assertFails(setDoc(doc(x,'lore_ideas',id),{...row,space_extra:false,edit_rev:3}));await assertFails(setDoc(doc(n,'lore_ideas',id),{...row,space_extra:false,edit_rev:3,vote_round:1}));assert.equal((await call(c,'/api/lore/'+id,'PUT',{title:'Spacing',details:'Text',rev:2,space_extra:false})).status,200);});
await test.after(async()=>await env.cleanup());

test('members replace a single lore parent without changing votes; outsiders and invalid targets refused',async()=>{
 const make=async(title,parent_id)=>{const r=await call(a,'/api/lore','POST',{category:'world',title,details:'',rating:5,...(parent_id?{parent_id}:{})});assert.equal(r.status,201);return (await r.json()).id;};
 const first=await make('First'),second=await make('Second'),child=await make('Child',first);
 const r=await call(c,'/api/lore/'+child,'PATCH',{action:'reparent',target_id:second,rev:1});assert.equal(r.status,200,await r.clone().text());
 const row=(await getDoc(doc(n,'lore_ideas',child))).data();assert.equal(row.parent_id,second);assert.equal(row.edit_rev,2);
 await assertFails(setDoc(doc(x,'lore_ideas',child),{...row,parent_id:first,edit_rev:3}));
 await assertFails(setDoc(doc(n,'lore_ideas',child),{...row,parent_id:child,edit_rev:3}));
 await assertFails(setDoc(doc(n,'lore_ideas',child),{...row,parent_id:first,edit_rev:3,vote_round:1}));
 assert.equal((await call(a,'/api/lore/'+child,'PATCH',{action:'reparent',target_id:null,rev:2})).status,200);
 assert.equal((await getDoc(doc(n,'lore_ideas',child))).data().parent_id,null);
});
test('private Lore images preserve votes; only members attach and owner configures',async()=>{
 const r=await call(a,'/api/lore','POST',{title:'Illustrated',details:'',category:'world',rating:5});const id=(await r.json()).id;
 const ref=doc(n,'lore_ideas',id),original=(await getDoc(ref)).data(),image_asset=crypto.randomUUID();
 await assertSucceeds(setDoc(doc(b,'lore_ideas',id),{...original,image_asset,edit_rev:2}));
 await assertFails(setDoc(doc(n,'lore_ideas',id),{...original,image_asset:'not-an-id',edit_rev:3}));
 await assertFails(setDoc(doc(x,'lore_ideas',id),{...original,image_asset,edit_rev:3}));
 assert.equal((await getDoc(ref)).data().vote_round??0,original.vote_round??0);
 const config={sealed:'a'.repeat(80)};
 await assertFails(setDoc(doc(b,'lore_image_settings','cloudinary'),config));
 await assertFails(setDoc(doc(n,'lore_image_settings','cloudinary'),{...config,secret:'plaintext'}));
 await assertSucceeds(setDoc(doc(n,'lore_image_settings','cloudinary'),config));
 await assertSucceeds(getDoc(doc(b,'lore_image_settings','cloudinary')));
 await assertFails(getDoc(doc(x,'lore_image_settings','cloudinary')));
 await assertFails(getDoc(doc(anon,'lore_image_settings','cloudinary')));
});

test('review metadata persists while each member votes separately and outsiders cannot edit',async()=>{
 const p=await call(a,'/api/lore','POST',{category:'world',title:'Review',details:'Ancien texte.',rating:4});const id=(await p.json()).id,path='/api/lore/'+id;
 await call(c,path,'PATCH',{action:'vote',rating:5});
 const r=await call(c,path,'PUT',{title:'Review',details:'Nouveau texte.',rev:1});assert.equal(r.status,200,await r.clone().text());
 const row=(await getDoc(doc(n,'lore_ideas',id))).data();assert.equal(row.review_changes.nico.details,'11111110000000');
 await assertFails(setDoc(doc(x,'lore_ideas',id),{...row,title:'Other',edit_rev:3,vote_round:2}));
 await assertFails(setDoc(doc(n,'lore_ideas',id),{...row,title:'Other',edit_rev:3,vote_round:2,review_changes:{...row.review_changes,round:2,ben:{...row.review_changes.ben,details:'bad'}}}));
 const read=async who=>(await (await call(who,'/api/lore')).json()).ideas.find(i=>i.id===id);
 assert.ok((await read(a)).review);assert.equal((await read(c)).review,null);
 assert.equal((await call(a,path,'PATCH',{action:'vote',rating:4,vote_round:1})).status,200);assert.equal((await read(a)).review,null);
});

test('recursive archive and restoration use existing member-only rules, detach children atomically and preserve votes',async()=>{
 const {loreBranch,loreBranchSnapshot}=await import('./lore-types.js');
 const make=async(title,parent_id,category='world')=>{const r=await call(a,'/api/lore','POST',{title,category,details:'Test',rating:5,...(parent_id?{parent_id}:{})});assert.equal(r.status,201,await r.clone().text());return (await r.json()).id;};
 const root=await make('Archive root'),child=await make('Archive child',root,'monsters'),grand=await make('Archive grandchild',child,'characters');
 const plan=async(action,scope)=>{const model=await (await call(a,'/api/lore')).json(),branch=loreBranch(model.ideas,root);return {action,scope,rev:branch[0].edit_rev,expected:loreBranchSnapshot(branch)};};
 let res=await call(c,'/api/lore/'+root,'PATCH',await plan('archive','branch'));assert.equal(res.status,200,await res.clone().text());assert.equal((await res.json()).count,3);
 for(const id of [root,child,grand])assert.equal((await getDoc(doc(n,'lore_ideas',id))).data().state,'archived');
 res=await call(a,'/api/lore/'+root,'PATCH',await plan('restore','branch'));assert.equal(res.status,200,await res.clone().text());for(const id of [root,child,grand])assert.equal((await getDoc(doc(n,'lore_ideas',id))).data().state,'active');
 res=await call(c,'/api/lore/'+root,'PATCH',await plan('archive','single'));assert.equal(res.status,200,await res.clone().text());assert.equal((await getDoc(doc(n,'lore_ideas',root))).data().state,'archived');assert.equal((await getDoc(doc(n,'lore_ideas',child))).data().parent_id,null);assert.equal((await getDoc(doc(n,'lore_ideas',child))).data().state,'active');assert.equal((await getDoc(doc(n,'lore_ideas',grand))).data().parent_id,child);
 assert.equal((await getDoc(doc(n,'lore_votes',grand+'_nico'))).data().rating,5);await assertFails(getDoc(doc(x,'lore_ideas',root)));
});

test('a large recursive archive moves 31 ideas in one authorised transaction',async()=>{
 const {loreBranch,loreBranchSnapshot}=await import('./lore-types.js'),ids=Array.from({length:31},()=>crypto.randomUUID());
 await env.withSecurityRulesDisabled(async context=>{const db=context.firestore();await Promise.all(ids.map((id,i)=>setDoc(doc(db,'lore_ideas',id),{id,category:'world',title:'Large branch '+i,details:'Test',author:'Nico',created_at:100+i,state:'active',edit_rev:1,...(i?{parent_id:ids[Math.floor((i-1)/3)]}:{})})));});
 const action=async(action)=>{const model=await (await call(a,'/api/lore')).json(),branch=loreBranch(model.ideas,ids[0]);assert.equal(branch.length,31);return call(a,'/api/lore/'+ids[0],'PATCH',{action,scope:'branch',rev:branch[0].edit_rev,expected:loreBranchSnapshot(branch)});};
 let r=await action('archive');assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).count,31);
 r=await action('restore');assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).count,31);
});

test('place metadata is shared, boolean-only, and preserves votes under production-style rules',async()=>{
 const r=await call(a,'/api/lore','POST',{category:'world',title:'Place flag',details:'Text',rating:5,is_place:true});assert.equal(r.status,201,await r.clone().text());
 const id=(await r.json()).id,path='/api/lore/'+id;assert.equal((await call(c,path,'PATCH',{action:'vote',rating:3})).status,200);
 let row=(await getDoc(doc(b,'lore_ideas',id))).data();assert.equal(row.is_place,true);
 await assertFails(setDoc(doc(x,'lore_ideas',id),{...row,is_place:false,edit_rev:2}));
 await assertFails(setDoc(doc(b,'lore_ideas',id),{...row,is_place:'true',edit_rev:2}));
 const off=await call(c,path,'PUT',{title:'Place flag',details:'Text',rev:1,is_place:false,space_extra:true});assert.equal(off.status,200,await off.clone().text());
 let idea=(await (await call(a,'/api/lore')).json()).ideas.find(i=>i.id===id);assert.equal(idea.is_place,false);assert.equal(idea.vote_count,2);assert.equal(idea.average,4);
 const edit=await call(a,path,'PUT',{title:'Place flag updated',details:'Text',rev:2,is_place:true});assert.equal(edit.status,200,await edit.clone().text());
 idea=(await (await call(c,'/api/lore')).json()).ideas.find(i=>i.id===id);assert.equal(idea.is_place,true);assert.equal(idea.vote_count,1);assert.equal(idea.own_rating,null);
});

test('private vote comments and unread receipts are role-bound in real rules',async()=>{
 const p=await call(a,'/api/lore','POST',{category:'world',title:'Feedback',details:'',rating:4});assert.equal(p.status,201);const id=(await p.json()).id,path='/api/lore/'+id;
 const comment={idea_id:id,author_role:'nico',text:'Good',rev:1,vote_round:0,rating:4},ref=doc(n,'lore_comments',id+'_nico');
 await assertFails(setDoc(doc(b,'lore_comments',id+'_nico'),comment));
 await assertFails(setDoc(doc(x,'lore_comments',id+'_nico'),comment));
 await assertFails(setDoc(ref,{...comment,text:'x'.repeat(1001)}));
 await assertFails(setDoc(ref,{...comment,rating:5}));
 await assertFails(setDoc(doc(b,'lore_comments',id+'_ben'),{...comment,author_role:'ben'}));
 let r=await call(a,path,'PATCH',{action:'comment',comment:'Good',comment_rev:0,vote_round:0,rating:4});assert.equal(r.status,200,await r.clone().text());
 await assertSucceeds(getDoc(doc(b,'lore_comments',id+'_nico')));await assertFails(getDoc(doc(x,'lore_comments',id+'_nico')));await assertFails(getDoc(doc(anon,'lore_comments',id+'_nico')));
 const find=async api=>(await (await call(api,'/api/lore')).json()).ideas.find(i=>i.id===id);
 assert.equal((await find(c)).unread_comment,true);assert.equal((await find(a)).unread_comment,false);
 await assertFails(setDoc(doc(b,'lore_comment_reads',id+'_nico'),{idea_id:id,viewer_role:'nico',rev:1}));
 await assertFails(setDoc(doc(b,'lore_comment_reads',id+'_ben'),{idea_id:id,viewer_role:'ben',rev:2}));
 r=await call(c,path,'PATCH',{action:'comment_seen',comment_rev:1});assert.equal(r.status,200,await r.clone().text());
 assert.equal((await find(c)).unread_comment,false);await assertFails(getDoc(doc(n,'lore_comment_reads',id+'_ben')));
 r=await call(a,path,'PATCH',{action:'comment',comment:'Update',comment_rev:1,vote_round:0,rating:4});assert.equal(r.status,200,await r.clone().text());
 assert.equal((await find(c)).unread_comment,true);assert.equal((await find(c)).comments.nico.text,'Update');
 await assertFails(setDoc(ref,{...comment,text:'Invalid revision',rev:4}));
 r=await call(a,path,'PUT',{title:'Feedback changed',details:'',rev:1});assert.equal(r.status,200,await r.clone().text());
 assert.equal((await find(c)).comments.nico.previous,true);await assertFails(setDoc(ref,{...comment,text:'Old version',rev:3}));
});

test('private append-only discussion: atomic sequence, author, receipt and legacy access',async()=>{
 const p=await call(a,'/api/lore','POST',{category:'world',title:'Private conversation',details:'Test',rating:5}),id=(await p.json()).id,path='/api/lore/'+id;
 const msg1=crypto.randomUUID(),msg2=crypto.randomUUID();
 let r=await call(c,path,'PATCH',{action:'chat_send',message:'Bonjour',message_id:msg1});assert.equal(r.status,201,await r.clone().text());
 r=await call(a,path,'PATCH',{action:'chat_send',message:'Salut',message_id:msg2});assert.equal(r.status,201,await r.clone().text());
 const row=(await getDoc(doc(n,'lore_chat_messages',msg1))).data(),thread=(await getDoc(doc(n,'lore_chat_threads',id))).data();
 assert.equal(thread.seq,2);assert.equal(thread.last_ben,1);assert.equal(thread.last_nico,2);
 for(const db of [x,anon,unverified]){await assertFails(getDoc(doc(db,'lore_chat_messages',msg1)));await assertFails(getDoc(doc(db,'lore_chat_threads',id)));}
 await assertFails(setDoc(doc(b,'lore_chat_messages',msg1),{...row,text:'Edited'}));
 const fake=crypto.randomUUID();await assertFails(setDoc(doc(n,'lore_chat_messages',fake),{...row,id:fake,author_role:'nico',seq:3}));
 await assertFails(setDoc(doc(b,'lore_chat_threads',id),{...thread,seq:3,last_ben:3,last_id:fake}));
 r=await call(a,path,'PATCH',{action:'chat_seen',message_id:msg1});assert.equal(r.status,200,await r.clone().text());
 await assertFails(getDoc(doc(b,'lore_chat_reads',id+'_nico')));
 await assertFails(setDoc(doc(b,'lore_chat_reads',id+'_nico'),{idea_id:id,viewer_role:'nico',seq:1,message_id:msg1}));
 const data=await (await call(c,path)).json();assert.deepEqual(data.messages.map(m=>m.unread),[false,true]);
 r=await call(c,path,'PATCH',{action:'chat_seen',message_id:msg2});assert.equal(r.status,200,await r.clone().text());
 assert.equal((await (await call(c,'/api/lore')).json()).ideas.find(i=>i.id===id).unread_comment,false);
});

test('reaction documents require an actual message and the authenticated author role',async()=>{
 const p=await call(a,'/api/lore','POST',{category:'world',title:'Réagir',details:'',rating:3}),id=(await p.json()).id,path='/api/lore/'+id;
 const msg=crypto.randomUUID(),send=await call(c,path,'PATCH',{action:'chat_send',message:'👍',message_id:msg});assert.equal(send.status,201,await send.clone().text());
 let r=await call(a,path,'PATCH',{action:'chat_react',message_id:msg,liked:true});assert.equal(r.status,200,await r.clone().text());
 r=await call(c,path,'PATCH',{action:'chat_react',message_id:msg,liked:true});assert.equal(r.status,200,await r.clone().text());
 const ref=doc(n,'lore_chat_reactions',id+'_'+msg+'_nico'),row=(await getDoc(ref)).data();
 await assertFails(setDoc(doc(b,'lore_chat_reactions',id+'_'+msg+'_nico'),{...row,liked:false}));
 await assertFails(getDoc(doc(x,'lore_chat_reactions',id+'_'+msg+'_nico')));await assertFails(getDoc(doc(anon,'lore_chat_reactions',id+'_'+msg+'_nico')));
 const fake=crypto.randomUUID();await assertFails(setDoc(doc(n,'lore_chat_reactions',id+'_'+fake+'_nico'),{...row,message_id:fake}));
 r=await call(a,path,'PATCH',{action:'chat_react',message_id:msg,liked:false});assert.equal(r.status,200,await r.clone().text());
 assert.deepEqual((await (await call(c,path)).json()).messages[0].reactions,['ben']);
 await call(a,path,'PATCH',{action:'comment',comment:'Ancien',comment_rev:0,vote_round:0,rating:3});
 r=await call(c,path,'PATCH',{action:'chat_react',message_id:'legacy-nico',liked:true});assert.equal(r.status,200,await r.clone().text());
});

test('two authenticated members receive the latest review in a single open idea',async()=>{
 const p=await call(a,'/api/lore','POST',{category:'world',title:'Review fresh',details:'\u2063• Ancienne idée.',rating:4}),id=(await p.json()).id,path='/api/lore/'+id;
 await call(c,path,'PATCH',{action:'vote',rating:5});
 const next='\u2063• Ancienne idée.\n• Ajout de Ben.';
 let r=await call(c,path,'PUT',{title:'Review fresh',details:next,rev:1});assert.equal(r.status,200,await r.clone().text());
 const ours=(await (await call(a,path)).json()).idea,theirs=(await (await call(c,path)).json()).idea;
 assert.equal(ours.details,next);assert.ok(ours.review.details.includes('1'));assert.equal(theirs.review,null);
 assert.equal(ours.own_rating,null);assert.equal(theirs.own_rating,5);assert.equal(theirs.vote_count,1);r=await call(a,path,'PATCH',{action:'vote',rating:3,vote_round:1});assert.equal(r.status,200,await r.clone().text());
 assert.equal((await (await call(a,path)).json()).idea.review,null);
});

test('idea read receipts belong to the viewer and acknowledge only the displayed content round',async()=>{
 const p=await call(c,'/api/lore','POST',{category:'world',title:'Unread',details:'Ancienne idée.',rating:4}),id=(await p.json()).id,path='/api/lore/'+id;
 const ref=doc(n,'lore_idea_reads',id+'_nico'),receipt={idea_id:id,viewer_role:'nico',round:0};
 assert.equal((await (await call(a,path)).json()).idea.unread_idea,true);
 await assertFails(setDoc(doc(b,'lore_idea_reads',id+'_nico'),receipt));await assertFails(setDoc(doc(x,'lore_idea_reads',id+'_nico'),receipt));
 let r=await call(a,path,'PATCH',{action:'idea_seen',vote_round:0});assert.equal(r.status,200,await r.clone().text());
 await assertFails(getDoc(doc(b,'lore_idea_reads',id+'_nico')));await assertFails(getDoc(doc(x,'lore_idea_reads',id+'_nico')));
 assert.equal((await getDoc(ref)).data().round,0);
 r=await call(c,path,'PUT',{title:'Unread',details:'Nouvelle idée de Ben.',rev:1});assert.equal(r.status,200,await r.clone().text());
 const row=(await getDoc(doc(n,'lore_ideas',id))).data();assert.equal(row.review_changes.actor,'ben');
 assert.equal((await (await call(a,path)).json()).idea.unread_idea,true);
 await assertFails(setDoc(ref,{...receipt,round:2}));
 await assertFails(setDoc(doc(n,'lore_ideas',id),{...row,title:'Forgery',edit_rev:3,vote_round:2,review_changes:{...row.review_changes,round:2,actor:'ben'}}));
 r=await call(a,path,'PATCH',{action:'idea_seen',vote_round:1});assert.equal(r.status,200,await r.clone().text());
 assert.equal((await (await call(a,path)).json()).idea.unread_idea,false);
 assert.ok((await (await call(a,path)).json()).idea.review);
});

test('chat retention waits for 30 and both readers; removes exactly ten and protects newer messages',async()=>{
 const p=await call(a,'/api/lore','POST',{category:'world',title:'Retention fictive',details:'Test',rating:5}),id=(await p.json()).id,path='/api/lore/'+id,ids=[];
 const send=async i=>{const message_id=crypto.randomUUID();ids.push(message_id);const r=await call(i%2?a:c,path,'PATCH',{action:'chat_send',message:'Message '+i,message_id});assert.equal(r.status,201,await r.clone().text());};
 const prune=async who=>{const r=await call(who,path,'PATCH',{action:'chat_prune'});assert.equal(r.status,200,await r.clone().text());return (await r.json()).removed;};
 for(let i=1;i<=29;i++)await send(i);
 assert.equal(await prune(a),0);
 await send(30);
 await call(a,path,'PATCH',{action:'chat_seen',message_id:ids[9]});
 assert.equal(await prune(a),0); // Ben has not read the oldest batch.
 assert.equal((await (await call(a,path)).json()).messages.length,30);
 await assertFails(runTransaction(n,async tr=>{tr.delete(doc(n,'lore_chat_messages',ids[0]));}));
 await assertFails(runTransaction(x,async tr=>{tr.delete(doc(x,'lore_chat_messages',ids[0]));}));
 await call(c,path,'PATCH',{action:'chat_seen',message_id:ids[8]});
 await call(c,path,'PATCH',{action:'chat_react',message_id:ids[0],liked:true});
 await call(a,path,'PATCH',{action:'chat_react',message_id:ids[0],liked:true});
 assert.equal(await prune(a),10);
 let data=await (await call(a,path)).json();
 assert.deepEqual(data.messages.map(m=>m.seq),Array.from({length:20},(_,i)=>i+11));
 assert.equal((await getDoc(doc(n,'lore_chat_reactions',id+'_'+ids[0]+'_nico'))).exists(),false);
 assert.equal((await getDoc(doc(n,'lore_chat_reactions',id+'_'+ids[0]+'_ben'))).exists(),false);
 assert.equal((await getDoc(doc(n,'lore_chat_retention',id))).data().through_seq,10);
 assert.equal(await prune(c),0);
 await assertFails(runTransaction(n,async tr=>{tr.delete(doc(n,'lore_chat_messages',ids[10]));}));
 await assertFails(getDoc(doc(x,'lore_chat_retention',id)));
 for(let i=31;i<=40;i++)await send(i);
 await call(a,path,'PATCH',{action:'chat_seen',message_id:ids[19]});
 await call(c,path,'PATCH',{action:'chat_seen',message_id:ids[18]});
 assert.equal(await prune(c),10);
 data=await (await call(c,path)).json();
 assert.deepEqual(data.messages.map(m=>m.seq),Array.from({length:20},(_,i)=>i+21));
 assert.equal((await getDoc(doc(b,'lore_chat_threads',id))).data().seq,40);
 const m=createAPI(fakeStore(n),{role:'nico',uid:'nico-uid',includeComments:false,release:async()=>''});
 assert.equal((await call(m,path,'PATCH',{action:'chat_prune'})).status,404);
});

test('world type changes are permitted only for members within the same map, preserving connected ideas and vote rules',async()=>{
 const make=async(title,category,parent_id)=>{const r=await call(a,'/api/lore','POST',{title,category,details:'Test',rating:5,...(parent_id?{parent_id}:{})});assert.equal(r.status,201,await r.clone().text());return (await r.json()).id;};
 const root=await make('Type region','world'),id=await make('Type creature','monsters',root),child=await make('Type child','world',id),path='/api/lore/'+id;
 await call(c,path,'PATCH',{action:'vote',rating:3});
 const old=(await getDoc(doc(n,'lore_ideas',id))).data(),image_asset=crypto.randomUUID();
 await assertSucceeds(setDoc(doc(n,'lore_ideas',id),{...old,image_asset,edit_rev:2}));
 const row=(await getDoc(doc(n,'lore_ideas',id))).data(),next={...row,category:'characters',edit_rev:3,vote_round:1};
 await assertFails(setDoc(doc(x,'lore_ideas',id),next));
 await assertFails(setDoc(doc(n,'lore_ideas',id),{...next,category:'scenarios'}));
 await assertFails(setDoc(doc(n,'lore_ideas',id),{...next,vote_round:0}));
 const response=await call(a,path,'PUT',{title:row.title,details:row.details,category:'characters',rev:2});
 assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).vote_preserved,true);
 const actual=(await getDoc(doc(b,'lore_ideas',id))).data();assert.equal(actual.category,'characters');assert.equal(actual.parent_id,root);assert.equal(actual.image_asset,image_asset);assert.equal((await getDoc(doc(b,'lore_ideas',child))).data().parent_id,id);
 const peer=(await (await call(c,'/api/lore')).json()).ideas.find(i=>i.id===id);assert.equal(peer.own_rating,null);assert.equal(peer.unread_idea,true);
 const own=(await (await call(a,'/api/lore')).json()).ideas.find(i=>i.id===id);assert.equal(own.own_rating,5);
 const nucleus=await make('IVALIS','world'),nr=(await getDoc(doc(n,'lore_ideas',nucleus))).data();
 await assertFails(setDoc(doc(n,'lore_ideas',nucleus),{...nr,category:'monsters',edit_rev:2,vote_round:1}));
});

test('long lore descriptions and review masks save under member rules, without opening access',async()=>{
 const details='Une légende avec de nombreux détails. '.repeat(700).trim(),changed=details+' Un autre paragraphe.';
 const created=await call(a,'/api/lore','POST',{title:'Long description',category:'world',details,rating:4});assert.equal(created.status,201,await created.clone().text());
 const {id}=await created.json(),path='/api/lore/'+id;await call(c,path,'PATCH',{action:'vote',rating:3});
 const edited=await call(c,path,'PUT',{title:'Long description',details:changed,rev:1});assert.equal(edited.status,200,await edited.clone().text());
 const row=(await getDoc(doc(n,'lore_ideas',id))).data();assert.equal(row.details,changed);assert.equal(row.review_changes.nico.details.length,changed.length);
 await assertFails(setDoc(doc(x,'lore_ideas',id),{...row,details:'Unauthorized',edit_rev:3,vote_round:2}));
});

test('shared race profiles preserve private member access, two sex records and revision safety',async()=>{
 const male='/api/lore-races/vargen_male',female='/api/lore-races/vargen_femelle';
 assert.equal((await (await call(a,male)).json()).rev,0);
 let r=await call(a,male,'PUT',{rev:0,description:'Mâle fictif'});assert.equal(r.status,200,await r.clone().text());
 assert.equal((await (await call(c,male)).json()).description,'Mâle fictif');
 assert.equal((await (await call(c,female)).json()).rev,0);
 r=await call(c,female,'PUT',{rev:0,description:'Femelle fictive'});assert.equal(r.status,200,await r.clone().text());
 assert.equal((await (await call(a,female)).json()).description,'Femelle fictive');assert.equal((await call(a,male,'PUT',{rev:0,description:'Stale'})).status,409);
 const row=(await getDoc(doc(n,'lore_race_profiles','vargen_male'))).data();
 await assertFails(getDoc(doc(x,'lore_race_profiles','vargen_male')));await assertFails(getDoc(doc(anon,'lore_race_profiles','vargen_male')));
 await assertFails(setDoc(doc(x,'lore_race_profiles','vargen_male'),{...row,rev:2,description:'Other'}));
 await assertFails(setDoc(doc(n,'lore_race_profiles','vargen_male'),{...row,rev:2,updated_by:'ben'}));
 await assertFails(setDoc(doc(n,'lore_race_profiles','bad_male'),{...row,id:'bad_male',rev:1}));
});

test('four age profiles accept member-only saving, reject invalid ages, and preserve independent revisions',async()=>{
 for(const age of ['un','deux','trois','quatre']){
  const id='ophior_age_'+age,path='/api/lore-races/'+id;
  assert.equal((await (await call(a,path)).json()).rev,0);
  const r=await call(a,path,'PUT',{rev:0,description:'Description '+age});assert.equal(r.status,200,await r.clone().text());
  assert.equal((await (await call(c,path)).json()).description,'Description '+age);
  await assertFails(getDoc(doc(x,'lore_race_profiles',id)));
 }
 const row=(await getDoc(doc(n,'lore_race_profiles','ophior_age_un'))).data();
 await assertFails(setDoc(doc(n,'lore_race_profiles','ophior_age_cinq'),{...row,id:'ophior_age_cinq'}));
 await assertFails(setDoc(doc(x,'lore_race_profiles','ophior_age_un'),{...row,rev:2,description:'Other'}));
});

test('recursive delete and single delete use member-only rules, preserve other branches, and detach surviving active children',async()=>{
 const {loreBranch,loreBranchSnapshot}=await import('./lore-types.js');
 const make=async(title,parent_id)=>{const r=await call(a,'/api/lore','POST',{title,category:'world',details:'Test',rating:5,...(parent_id?{parent_id}:{})});assert.equal(r.status,201);return (await r.json()).id;};
 const parent=await make('Delete parent'),root=await make('Delete root',parent),child=await make('Delete child',root),grand=await make('Delete grandchild',child),sibling=await make('Delete sibling',parent);
 const plan=async(id,action,scope)=>{const model=await (await call(a,'/api/lore')).json(),branch=loreBranch(model.ideas,id);return {action,scope,rev:branch[0].edit_rev,expected:loreBranchSnapshot(branch)};};
 let res=await call(c,'/api/lore/'+root,'PATCH',await plan(root,'delete','single'));assert.equal(res.status,200,await res.clone().text());assert.equal((await res.json()).count,1);
 const row=async id=>(await getDoc(doc(n,'lore_ideas',id))).data();
 assert.equal((await row(root)).state,'deleted');assert.equal((await row(child)).parent_id,null);assert.equal((await row(grand)).parent_id,child);assert.equal((await row(sibling)).parent_id,parent);
 res=await call(a,'/api/lore/'+child,'PATCH',await plan(child,'archive','branch'));assert.equal(res.status,200);
 res=await call(c,'/api/lore/'+child,'PATCH',await plan(child,'delete','branch'));assert.equal(res.status,200,await res.clone().text());assert.equal((await res.json()).count,2);assert.equal((await row(child)).state,'deleted');assert.equal((await row(grand)).state,'deleted');assert.equal((await row(parent)).state,'active');assert.equal((await row(sibling)).state,'active');assert.equal((await getDoc(doc(n,'lore_votes',sibling+'_nico'))).data().rating,5);
 const before=await row(sibling);await assertFails(setDoc(doc(x,'lore_ideas',sibling),{...before,state:'deleted',edit_rev:before.edit_rev+1}));
});

test('dated change lines: members read them, any writer dates them now, nobody forges or deletes them',async()=>{
 const line=(db,id,data)=>setDoc(doc(db,'lore_changes',id),data),good={c:'lore_votes',id:'x_nico',at:serverTimestamp()};
 await assertSucceeds(line(n,'lore_votes~x_nico',good));await assertSucceeds(line(b,'lore_votes~x_nico',good));await assertSucceeds(getDocs(collection(b,'lore_changes')));
 await assertFails(getDocs(collection(x,'lore_changes')));await assertFails(line(x,'lore_votes~x_nico',good));await assertFails(line(anon,'lore_votes~x_nico',good));
 await assertFails(line(n,'lore_votes~x_nico',{...good,at:Timestamp.fromMillis(1)}));await assertFails(line(n,'lore_votes~autre',good));await assertFails(line(n,'tasks~t',{c:'tasks',id:'t',at:serverTimestamp()}));await assertFails(line(n,'lore_votes~x_nico',{...good,more:1}));
 await assertFails(deleteDoc(doc(n,'lore_changes','lore_votes~x_nico')));
 const real=(await getAggregateFromServer(collection(n,'lore_ideas'),{count:count(),sum:sum('edit_rev')})).data();assert.equal(real.count,(await getDocs(collection(n,'lore_ideas'))).size);
});
test('both members share the name of a group; outsiders cannot read or change it',async()=>{
 const id=(await (await call(a,'/api/lore','POST',{category:'world',title:'Racine',details:'',rating:5})).json()).id;
 let r=await call(a,'/api/lore-groups/'+id,'PUT',{name:' Le Nord '});assert.equal(r.status,200,await r.clone().text());
 r=await call(c,'/api/lore-groups/'+id,'PUT',{name:'Le Grand Nord'});assert.equal(r.status,200,await r.clone().text());
 assert.equal((await (await call(a,'/api/lore')).json()).groups[id],'Le Grand Nord');
 for(const name of ['',' ','x'.repeat(61)])assert.equal((await call(a,'/api/lore-groups/'+id,'PUT',{name})).status,400);
 const row=(await getDoc(doc(n,'lore_group_names',id))).data();assert.equal(row.rev,2);assert.equal(row.updated_by,'ben');
 await assertFails(getDoc(doc(x,'lore_group_names',id)));await assertFails(setDoc(doc(x,'lore_group_names',id),{...row,rev:3}));await assertFails(setDoc(doc(n,'lore_group_names',id),{...row,rev:3,updated_by:'ben'}));await assertFails(setDoc(doc(n,'lore_group_names',id),{...row,rev:2,updated_by:'nico'}));
});
