import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from './dist/server/index.js';
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const name of ['0000_tasks','0001_task_additions','0002_task_recap_seen','0003_tasks_deleted_at','0004_prompt_notebook','0005_prompt_media','0006_task_sheets','0007_sheet_layout','0008_question_groups','0009_task_note_red','0010_task_validated_at','0011_task_spaces','0012_recap_activity','0013_lore','0014_muse'])
  db.exec(readFileSync('drizzle/'+name+'.sql','utf8'));
const env={DB:{
  prepare(q){const stmt=db.prepare(q);const use=(values)=>({
    all:async()=>({results:stmt.all(...values)}),
    run:async()=>stmt.columns().length?{results:stmt.all(...values)}:{meta:{changes:Number(stmt.run(...values).changes)}}
  });return {...use([]),bind:(...values)=>use(values)};},
  async batch(statements){db.exec('BEGIN');try{const outcomes=[];for(const stmt of statements)outcomes.push(await stmt.run());db.exec('COMMIT');return outcomes;}catch(e){db.exec('ROLLBACK');throw e;}}
}};
const origin='https://atelier.test';
function call(path,{user='nico',method='GET',body,site=origin}={}){
  const headers={};if(user){
    headers['oai-authenticated-user-id']=user;
    headers['oai-authenticated-user-email']=({nico:'nico@example.test',ben:'ben@example.test'})[user]??'other@example.test';
  }
  if(method!=='GET')headers.Origin=site;
  if(body)headers['Content-Type']='application/json';
  return worker.fetch(new Request(origin+path,{method,headers,body:body?JSON.stringify(body):undefined}),env);
}
const task={title:'Vérifier la carte',description:'Critères',sector:'rp',owner:'ben',priority:'high',status:'todo',due:'2026-12-19',link:'https://example.test/fiche'};
test('private board: shared data, valid writes, and conflicting updates',async()=>{
  assert.equal((await call('/api/tasks',{user:null})).status,401);
  assert.equal((await call('/api/tasks',{user:null,method:'POST',body:task})).status,401);
  assert.equal((await call('/api/tasks',{method:'POST',body:task,site:'https://other.test'})).status,403);
  assert.equal((await call('/api/tasks',{method:'POST',body:{...task,link:'javascript:alert(1)'}})).status,400);
  assert.equal((await call('/api/tasks',{method:'POST',body:{...task,due:'2026-02-31'}})).status,400);
  assert.deepEqual(await (await call('/api/tasks')).json(),[]);
  const created=await call('/api/tasks',{method:'POST',body:task});assert.equal(created.status,201);
  const {id}=await created.json();
  const [fromBen]=await (await call('/api/tasks',{user:'ben'})).json();assert.equal(fromBen.owner,'ben');assert.equal(fromBen.id,id);
  const path='/api/tasks/'+id;
  assert.equal((await call(path,{user:'ben',method:'PUT',body:{...task,status:'done',rev:1}})).status,200);
  assert.equal((await call(path,{method:'PUT',body:{...task,status:'testing',rev:1}})).status,409);
  const [fromNico]=await (await call('/api/tasks')).json();assert.equal(fromNico.status,'done');assert.equal(fromNico.rev,2);
});
test('serves HTML, CSS and JavaScript with no caching',async()=>{
  for(const path of ['/','/app.js','/style.css']){const r=await call(path);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.ok((await r.text()).length>100);}
  assert.equal((await call('/missing')).status,404);
});

test('release endpoint matches versioned page and forbids caching',async()=>{
  const v=await call('/api/version');
  const {release}=await v.json();
  assert.match(release,/^[a-f0-9]{20}$/);
  assert.equal(v.headers.get('cache-control'),'no-store');
  const page=await (await call('/')).text();
  for(const name of ['app.js','style.css','updates.js']) assert.ok(page.includes('/'+name+'?v='+release));
  assert.ok(page.includes('name="atelier-release" content="'+release+'"'));
  assert.equal((await call('/updates.js?v='+release)).status,200);
});

test('updates on return, defers during editing, ignores failures and does not loop',async()=>{
  const {createUpdater}=await import('./web/updates.js');
  const from='a'.repeat(20), to='b'.repeat(20), url='https://atelier.test/?keep=yes#tableau';
  let remote=from, editable=false, failed=false;const nav=[];
  const opts={current:from,load:async()=>{if(failed)throw Error('offline');return remote;},readURL:()=>url,navigate:x=>nav.push(x),canRefresh:()=>!editable};
  const u=createUpdater(opts);
  await u.check();assert.equal(nav.length,0);
  failed=true;await u.check();assert.equal(nav.length,0);failed=false;
  editable=true;remote=to;await u.check();assert.equal(nav.length,0);
  editable=false;await Promise.all([u.check(),u.check()]);assert.equal(nav.length,1);
  const target=new URL(nav[0]);assert.equal(target.searchParams.get('atelier-version'),to);
  assert.equal(target.searchParams.get('keep'),'yes');assert.equal(target.hash,'#tableau');
  await u.check();assert.equal(nav.length,1);
  await createUpdater({...opts,readURL:()=>nav[0]}).check();assert.equal(nav.length,1);
});

test('moves existing ideas to RP without changing their identity, note, status or validation date',()=>{
  const legacy=new DatabaseSync(':memory:');
  try{
    legacy.exec('PRAGMA foreign_keys=ON');
    for(const name of ['0000_tasks','0006_task_sheets','0009_task_note_red','0010_task_validated_at'])
      legacy.exec(readFileSync('drizzle/'+name+'.sql','utf8'));
    legacy.exec(`INSERT INTO tasks (id,title,sector,owner,priority,status,description,updated_at,validated_at)
      VALUES ('old','Idée historique','idees','ben','high','done','Note originale',800,700),
             ('core','Tâche existante','combat','nico','normal','todo','',600,NULL)`);
    legacy.exec(readFileSync('drizzle/0011_task_spaces.sql','utf8'));
    const idea=legacy.prepare('SELECT * FROM tasks WHERE id=?').get('old');
    assert.deepEqual([idea.id,idea.space,idea.sector,idea.owner,idea.priority,idea.status,idea.description,idea.updated_at,idea.validated_at,idea.rev],
      ['old','ideas','rp','ben','high','done','Note originale',800,700,2]);
    assert.deepEqual(Object.values(legacy.prepare('SELECT space,sector,rev FROM tasks WHERE id=?').get('core')),['core','combat',1]);
  } finally {legacy.close();}
});
test('can classify an idea in any sector and promote it in place',async()=>{
  const page=await (await call('/')).text();
  assert.match(page,/data-space="ideas">Idées en vrac/);
  assert.match(page,/<select name="space">/);
  const read=async id=>(await (await call('/api/tasks')).json()).find(x=>x.id===id);
  for(const sector of ['rp','combat','interface','mecanique']){
    const body={...task,title:'Une idée à creuser',space:'ideas',sector,owner:'none'};
    const created=await call('/api/tasks',{method:'POST',body});
    assert.equal(created.status,201);
    const {id}=await created.json();
    assert.equal((await read(id)).space,'ideas');
    assert.equal((await read(id)).sector,sector);
    // Saving from an older tab must not implicitly promote a task.
    const {space,...olderBody}=body;
    assert.equal((await call('/api/tasks/'+id,{method:'PUT',body:{...olderBody,rev:1}})).status,200);
    assert.equal((await read(id)).space,'ideas');
    assert.equal((await call('/api/tasks/'+id,{method:'PUT',body:{...body,space:'core',rev:2}})).status,200);
    const moved=await read(id);
    assert.deepEqual([moved.id,moved.space,moved.sector,moved.description,moved.status],[id,'core',sector,body.description,body.status]);
  }
  assert.equal((await call('/api/tasks',{method:'POST',body:{...task,space:'invalid'}})).status,400);
});
test('private news: existing editions stay private, ordered and immutable, with a working download',async()=>{
  const files=new Map();
  const bucket={
    async put(key,data,options){if(options?.onlyIf&&files.has(key))return null;const item={key,size:data.length,body:data,customMetadata:options?.customMetadata};files.set(key,item);return item;},
    async delete(key){files.delete(key);},
    async list({prefix}){return {objects:[...files.values()].filter(x=>x.key.startsWith(prefix)),truncated:false};},
    async get(key){return files.get(key);},async head(key){return files.get(key);}
  };
  const doc='%PDF-1.4\n%%EOF\n';
  const req=(path,method='GET',user='',body,extra={})=>{
    const headers={...extra};if(user)headers['oai-authenticated-user-id']=user;
    if(body)headers['Content-Type']='application/pdf';
    return worker.fetch(new Request(origin+path,{method,headers,body}),{...env,NEWS:bucket});
  };
  const path='/api/editorial/2026-12-13.pdf';
  assert.equal((await req('/api/news')).status,403);
  assert.equal((await req(path,'PUT','ben',doc)).status,403);
  assert.equal((await req(path,'PUT','',doc,{Origin:origin})).status,403);
  assert.equal((await req(path,'PUT','','not a pdf')).status,400);
  assert.equal((await req('/api/editorial/probe','PUT','',doc)).status,201);
  assert.equal(files.size,0);
  assert.equal((await req(path,'PUT','',doc)).status,201);
  assert.equal((await req(path,'PUT','',doc)).status,200);
  assert.equal((await req(path,'PUT','',doc.replace('1.4','1.5'))).status,409);
  assert.equal((await req('/api/editorial/2026-12-20.pdf','PUT','',doc)).status,201);
  assert.deepEqual(await (await req('/api/news','GET','ben')).json(),[{date:'2026-12-20'},{date:'2026-12-13'}]);
  assert.equal((await req('/api/news/2026-12-13.pdf')).status,403);
  assert.equal((await req('/api/news/2026-12-13.pdf?download=1')).status,403);
  const inline=await req('/api/news/2026-12-13.pdf','GET','ben');
  assert.equal(inline.status,200);assert.equal(await inline.text(),doc);
  assert.match(inline.headers.get('content-disposition'),/^inline;/);
  assert.equal(inline.headers.get('content-type'),'application/pdf');
  assert.equal(inline.headers.get('x-content-type-options'),'nosniff');
  assert.doesNotMatch(inline.headers.get('content-security-policy'),/sandbox/);
  const read=await req('/api/news/2026-12-13.pdf?download=1','GET','ben');
  assert.equal(read.status,200);assert.equal(await read.text(),doc);
  assert.match(read.headers.get('content-disposition'),/^attachment; filename="journal-ia-2026-12-13\.pdf"$/);
  assert.doesNotMatch(read.headers.get('content-security-policy'),/sandbox/);
  assert.equal((await req(path)).status,200);
});
test('recap tracks additions by real account, dismisses only shown sequence and syncs across sessions',async()=>{
  const path='/api/task-recap', create=(title,user,owner)=>call('/api/tasks',{method:'POST',user,body:{...task,title,owner}});
  const read=async user=>{const r=await call(path,{user});assert.equal(r.status,200);return r.json();};
  const ack=(user,through,site=origin)=>call(path,{user,method:'POST',site,body:{through}});
  assert.equal((await call(path,{user:null})).status,401);
  assert.equal((await ack(null,1)).status,401);
  db.prepare("INSERT INTO tasks (id,title,sector,owner,priority,status,updated_at) VALUES ('old','Avant le récap','rp','ben','normal','todo',0)").run();
  const benExisting=await read('ben'); if(benExisting.through)await ack('ben',benExisting.through);
  const nicoExisting=await read('nico'); if(nicoExisting.through)await ack('nico',nicoExisting.through);
  assert.deepEqual((await read('ben')).items,[]);

  const first=await create('Nico ajoute pour Ben','nico','ben');assert.equal(first.status,201);
  const {id}=await first.json();
  assert.equal((await create('Ben ajoute pour lui-même','ben','ben')).status,201);
  assert.deepEqual((await read('nico')).items.map(x=>x.title),['Ben ajoute pour lui-même']);
  const initial=await read('ben');
  assert.deepEqual(initial.items.map(x=>x.title),['Nico ajoute pour Ben']);
  assert.ok(initial.items.every(x=>!Object.hasOwn(x,'actor_id')));
  assert.equal((await ack('ben',initial.through,'https://different.test')).status,403);
  assert.equal((await ack('ben',initial.through+10000)).status,400);
  const update=await call('/api/tasks/'+id,{method:'PUT',body:{...task,title:'Nico corrige le titre',rev:1}});
  assert.equal(update.status,200);
  assert.equal((await read('ben')).items.length,1);
  assert.equal((await create('Nico ajoute après ouverture','nico','none')).status,201);
  const both=await read('ben');assert.deepEqual(both.items.map(x=>x.title),['Nico ajoute après ouverture','Nico corrige le titre']);
  assert.equal((await ack('ben',initial.through)).status,200);
  assert.deepEqual((await read('ben')).items.map(x=>x.title),['Nico ajoute après ouverture']);
  assert.equal((await ack('ben',both.through)).status,200);
  assert.equal((await ack('ben',initial.through)).status,200);
  // Acknowledging tasks alone must leave every unread patch untouched.
  assert.deepEqual(await read('ben'),{items:[],validated:[],patches:benExisting.patches,through:0,validationThrough:0,patchThrough:benExisting.patchThrough,more:false});
  assert.deepEqual((await read('nico')).items.map(x=>x.title),['Ben ajoute pour lui-même']);
});
test('recap tracks the other account’s validations and published patches independently',async()=>{
  const path='/api/task-recap', ben='recap-ben', nico='recap-nico';
  const build=readFileSync('dist/server/index.js','utf8');
  const simulated=v=>({version:v,date:'2026-12-15',title:'Patch '+v});
  const fixture=build.replace(/^const recapPatches = .*;$/m,
    'const recapPatches = '+JSON.stringify([simulated(609),simulated(700),simulated(701)])+';');
  const {default:preview}=await import('data:text/javascript;base64,'+Buffer.from(fixture).toString('base64'));
  const read=async user=>{
    const r=await preview.fetch(new Request(origin+path,{headers:{'oai-authenticated-user-id':user}}),env);
    assert.equal(r.status,200);return r.json();
  };
  const ack=(user,body)=>preview.fetch(new Request(origin+path,{method:'POST',
    headers:{'oai-authenticated-user-id':user,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
  const original=await read(ben);
  if(original.through||original.validationThrough)assert.equal((await ack(ben,{through:original.through,validationThrough:original.validationThrough})).status,200);
  const created=await call('/api/tasks',{method:'POST',user:nico,body:{...task,title:'Tester le voyage à deux'}});
  const {id}=await created.json();
  const update=(status,rev,user=nico)=>call('/api/tasks/'+id,{method:'PUT',user,body:{...task,title:'Tester le voyage à deux',status,rev}});
  assert.equal((await update('done',1)).status,200);
  assert.equal((await update('done',1,ben)).status,409);
  assert.equal((await update('done',2)).status,200);
  const first=await read(ben);
  assert.deepEqual(first.items.map(x=>x.title),['Tester le voyage à deux']);
  assert.deepEqual(first.validated.map(x=>x.title),['Tester le voyage à deux']);
  assert.deepEqual(first.patches.map(x=>x.version),[701,700]);
  assert.ok(!(await read(nico)).validated.some(x=>x.seq===first.validationThrough));
  assert.equal((await ack(nico,{validationThrough:first.validationThrough})).status,400);
  assert.equal((await ack(ben,{patchThrough:702})).status,400);
  assert.equal((await ack(ben,{through:first.through,validationThrough:first.validationThrough,patchThrough:700})).status,200);
  assert.ok((await read(nico)).patches.some(x=>x.version===700));
  assert.deepEqual((await read(ben)).patches.map(x=>x.version),[701]);
  assert.deepEqual((await read(ben)).validated,[]);
  assert.equal((await update('testing',3)).status,200);
  assert.equal((await update('done',4)).status,200);
  const reopened=await read(ben);
  assert.equal(reopened.validated.length,1);
  assert.ok(reopened.validationThrough>first.validationThrough);
  assert.equal((await ack(ben,{validationThrough:first.validationThrough,patchThrough:701})).status,200);
  assert.equal((await read(ben)).validated.length,1);
  assert.deepEqual((await read(ben)).patches,[]);
  assert.equal((await ack(ben,{validationThrough:reopened.validationThrough})).status,200);
});
test('task deletion requires an authenticated current revision and removes it for both accounts',async()=>{
  const created=await call('/api/tasks',{method:'POST',body:{...task,title:'À supprimer dans le test'}});
  assert.equal(created.status,201);const {id}=await created.json();
  const path='/api/tasks/'+id, url='/api/task-recap';
  const afterCreate=await (await call(url,{user:'ben'})).json();
  assert.ok(afterCreate.items.some(x=>x.title==='À supprimer dans le test'));
  assert.equal((await call(path,{user:null,method:'DELETE',body:{rev:1}})).status,401);
  assert.equal((await call(path,{method:'DELETE',body:{rev:1},site:'https://other.test'})).status,403);
  assert.equal((await call(path,{method:'DELETE',body:{rev:0}})).status,400);
  assert.equal((await call(path,{method:'PUT',body:{...task,rev:1,title:'Tâche révisée'}})).status,200);
  assert.equal((await call(path,{user:'ben',method:'DELETE',body:{rev:1}})).status,409);
  assert.equal((await call(path,{user:'ben',method:'DELETE',body:{rev:2}})).status,200);
  for(const user of ['nico','ben']){
    const rows=await (await call('/api/tasks',{user})).json();
    assert.ok(!rows.some(t=>t.id===id));
    const recap=await (await call(url,{user})).json();
    assert.ok(!recap.items.some(x=>x.title==='Tâche révisée'));
  }
  assert.equal((await call(url,{method:'POST',user:'ben',body:{through:afterCreate.through}})).status,200);
  assert.equal((await call(path,{method:'PUT',body:{...task,rev:3}})).status,409);
});

test('private shared prompts: create, group, cut and preserve independent sections with optimistic locking',async()=>{
  const path='/api/prompts';
  const n={id:'a85fff81-862e-4e8e-aab7-95b78d0681df',space:'nico',group:null,text:'Corriger la carte'};
  const n2={id:'c85fff81-862e-4e8e-aab7-95b78d0681df',space:'nico',group:null,text:'Tester sur mobile'};
  const b={id:'b85fff81-862e-4e8e-aab7-95b78d0681df',space:'ben',group:null,text:'  <b>Écrire le scénario</b>  '};
  const g={id:'d85fff81-862e-4e8e-aab7-95b78d0681df',space:'nico',name:'Carte'};
  const raw={rev:1,groups:[],bubbles:[n,n2,b]};
  assert.equal((await call(path,{user:null})).status,401);
  assert.equal((await call(path,{user:null,method:'PUT',body:raw})).status,401);
  assert.equal((await call(path,{method:'PUT',body:raw,site:'https://other.test'})).status,403);
  assert.deepEqual(await (await call(path)).json(),{rev:1,groups:[],bubbles:[]});
  assert.equal((await call(path,{method:'PUT',body:raw})).status,200);
  const fromBen=await (await call(path,{user:'ben'})).json();
  assert.equal(fromBen.bubbles[2].text,'<b>Écrire le scénario</b>');
  assert.equal((await call(path,{method:'PUT',body:raw})).status,409);
  const grouped={...fromBen,groups:[g],bubbles:fromBen.bubbles.map(x=>x.space==='nico'?{...x,group:g.id}:x)};
  assert.equal((await call(path,{method:'PUT',body:{...grouped,bubbles:grouped.bubbles.map(x=>({...x,group:g.id}))}})).status,400);
  const groupedResult=await (await call(path,{user:'ben',method:'PUT',body:grouped})).json();
  assert.deepEqual(groupedResult.groups,[g]);
  assert.equal(groupedResult.bubbles.filter(x=>x.group===g.id).length,2);
  assert.equal((await call(path,{method:'PUT',body:{...groupedResult,bubbles:[groupedResult.bubbles[2]]}})).status,400);
  const cut={...groupedResult,groups:[],bubbles:[groupedResult.bubbles[2]]};
  assert.equal((await call(path,{method:'PUT',body:cut})).status,200);
  assert.deepEqual(await (await call(path,{user:'ben'})).json(),{...cut,rev:4});
});

test('prompt clipboard titles group blocks and keeps two empty lines between blocks',async()=>{
  const {promptList}=await import('./web/prompts.js');
  const loose={text:'Seul',group:null}, other={text:'Autre prompt'};
  const a={text:'Première ligne\r\nSuite',group:'g'}, b={text:'Même groupe',group:'g'};
  const c={text:'Deuxième groupe',group:'h'};
  const groups=[{id:'g',name:'Carte du monde'},{id:'h',name:'Combat'}];
  assert.equal(promptList([loose,other,a,b,c,other],groups),'- Seul\n- Autre prompt\n\n\nCarte du monde :\n- Première ligne\n  Suite\n- Même groupe\n\n\nCombat :\n- Deuxième groupe\n\n\n- Autre prompt');
  assert.equal(promptList([a,b],groups),'Carte du monde :\n- Première ligne\n  Suite\n- Même groupe');
  assert.equal(promptList([b],groups),'Carte du monde :\n- Même groupe');
  assert.equal(promptList([loose,other],groups),'- Seul\n- Autre prompt');
  assert.equal(promptList([],groups),'');
});

test('the prompt form and API no longer accept or return image attachments',async()=>{
  const html=await (await call('/')).text();
  assert.ok(html.includes('id="promptText"'));
  for(const marker of ['id="promptImages"','id="promptCloudConnect"','type="file"'])assert.ok(!html.includes(marker));
  for(const path of ['/api/prompt-media','/api/prompt-media/setup']){
    assert.equal((await call(path)).status,404);
    assert.equal((await call(path,{method:'POST',body:{unused:true}})).status,404);
  }
  const base=await (await call('/api/prompts')).json();
  const id='aa5fff81-862e-4e8e-aab7-95b78d0681df';
  const bubble={id,space:'nico',group:null,text:'Prompt en texte seul'};
  const r=await call('/api/prompts',{method:'PUT',body:{...base,bubbles:[...base.bubbles,{...bubble,images:['old-reference']}] }});
  assert.equal(r.status,200);
  assert.deepEqual((await r.json()).bubbles.find(x=>x.id===id),bubble);
});

test('four workflow statuses: legacy blocked remains in progress; only validated tasks close',async()=>{
  const html=await (await call('/')).text();
  const status=html.match(/<select name="status">([\s\S]*?)<\/select>/u)?.[1];
  assert.ok(status);
  assert.deepEqual([...status.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map(x=>x.slice(1)),
    [['todo','À faire'],['doing','En cours'],['testing','À tester'],['done','Validé']]);
  assert.ok(html.includes('Masquer les tâches validées'));
  const r=await call('/api/tasks',{method:'POST',body:{...task,status:'testing'}});
  assert.equal(r.status,201);
  const {id}=await r.json();
  const byId=async()=> (await (await call('/api/tasks')).json()).find(x=>x.id===id);
  assert.equal((await byId()).status,'testing');
  assert.equal((await call('/api/tasks/'+id,{method:'PUT',body:{...task,status:'done',rev:1}})).status,200);
  assert.equal((await byId()).status,'done');
  assert.equal((await call('/api/tasks',{method:'POST',body:{...task,status:'blocked'}})).status,400);
  db.prepare("UPDATE tasks SET status='blocked' WHERE id=?").run(id);
  assert.equal((await byId()).status,'doing');
  assert.equal(db.prepare('SELECT status FROM tasks WHERE id=?').get(id).status,'blocked');
});

test('multiple shared spreadsheets per task, headings, revisions and parent isolation',async()=>{
  const make=async title=>(await (await call('/api/tasks',{method:'POST',body:{...task,title}})).json()).id;
  const a=await make('Tâche avec tableurs'),b=await make('Autre tâche');
  const path='/api/tasks/'+a+'/sheets', other='/api/tasks/'+b+'/sheets';
  const flags=async()=>Object.fromEntries((await (await call('/api/tasks',{user:'ben'})).json()).map(t=>[t.id,t.has_sheets]));
  assert.equal((await flags())[a],0);
  const base={title:' Combat ',rows:4,cols:3,cells:{A1:'Zone',A2:'=SOMME(B1:C1)'},headings:['A1','B1']};
  assert.equal((await call(path,{user:null})).status,401);
  assert.equal((await call(path,{method:'POST',body:base,site:'https://other.test'})).status,403);
  assert.equal((await call(path,{method:'POST',body:{...base,headings:['Z2']}})).status,400);
  assert.equal((await call(path,{method:'POST',body:{...base,cells:{A101:'A'}}})).status,400);
  const created=await call(path,{method:'POST',body:base});
  assert.equal(created.status,201);
  const doc=await created.json(), item=path+'/'+doc.id;
  assert.equal(doc.title,'Combat');
  assert.equal((await call(path,{method:'POST',body:{...base,title:'Dialogue'}})).status,201);
  assert.equal((await (await call(path,{user:'ben'})).json()).length,2);
  assert.deepEqual(await (await call(other)).json(),[]);
  assert.equal((await flags())[a],1);assert.equal((await flags())[b],0);
  assert.equal((await call(other+'/'+doc.id)).status,404);
  assert.deepEqual((await (await call(item,{user:'ben'})).json()).headings,['A1','B1']);
  const patch={...doc,title:'Combat · ajusté',rows:5,cols:4,cells:{...doc.cells,D5:'3'},headings:['A1','D5']};
  assert.equal((await call(item,{user:'ben',method:'PUT',body:patch})).status,200);
  assert.equal((await call(item,{method:'PUT',body:patch})).status,409);
  assert.equal((await call(item,{method:'DELETE',body:{rev:1}})).status,409);
  const {rev,cells}=await (await call(item)).json();assert.equal(cells.D5,'3');
  assert.equal((await call(item,{method:'DELETE',body:{rev}})).status,200);
  assert.equal((await call(item)).status,404);
  assert.equal((await (await call(path)).json()).length,1);
  const [last]=await (await call(path)).json();
  assert.equal((await call(path+'/'+last.id,{method:'DELETE',body:{rev:last.rev}})).status,200);
  assert.equal((await flags())[a],0);

  assert.equal((await call('/api/tasks/'+a,{method:'DELETE',body:{rev:1}})).status,200);
  assert.equal((await call(path)).status,404);
  assert.equal((await call(path,{method:'POST',body:base})).status,409);
  assert.ok((await (await call('/')).text()).includes('Exporter Excel'));
});
test('sheet calculator understands simple formulas, avoids unsafe expressions and preserves data on paste',async()=>{
  const {sheetValues,pasteCells,parseFormula}=await import('./web/sheet-math.js');
  const get=sheetValues({A1:'2,5',A2:'5',A3:'France',B1:'=SOMME(A1:A3)',B2:'=MOYENNE(A1;A2)',B3:'=B1*(A2-1)',B4:'=A2/0',C1:'=C2',C2:'=C1',D1:'=WEBSERVICE("https://example.test")',D2:'00123'});
  assert.equal(get('B1').value,7.5);assert.equal(get('B1').excel,'SUM(A1:A3)');
  assert.equal(get('B2').value,3.75);assert.equal(get('B3').value,30);
  assert.equal(get('B4').error,'#DIV/0!');assert.equal(get('C1').error,'#CYCLE!');
  assert.equal(get('D1').error,'#FORMULE!');assert.equal(get('D2').value,'00123');
  assert.equal(parseFormula('=A1!B2'),null);
  assert.deepEqual(pasteCells('a\tb\r\n"c\nd"\te\r\n'),[['a','b'],['c\nd','e']]);
  assert.deepEqual(pasteCells('ligne\t'),[['ligne','']]);
});

import {renderPatchNotes} from './patch-notes.mjs';
test('patch notes: latest version first, even on the same day, one note per release', () => {
  const note={version:572,title:'A & B',date:'2026-12-12',changes:['<test>']};
  const page=renderPatchNotes([note,{...note,version:1000},{...note,version:999}]);
  assert.deepEqual([...page.matchAll(/<strong>v(\d+)/g)].map(m=>m[1]),['1000','999','572']);
  assert.equal(page.match(/Dernière version/g).length,1);
  assert.match(page, /A &amp; B/);
  assert.match(page, /<li>&lt;test&gt;<\/li>/);
  assert.throws(()=>renderPatchNotes([note,note]));
  assert.throws(()=>renderPatchNotes([{...note,changes:[]}]));
});
test('patch notes: tab and v572 are included in the published HTML',async()=>{
  const page=await (await call('/')).text();
  assert.match(page,/href="#patch-note" id="patchNav">Patch note/);
  assert.match(page,/id="patchView"/);
  assert.match(page,/<strong>v572<\/strong>/);
  assert.doesNotMatch(page,/<!-- PATCH_NOTES -->/);
});

test('sheet layouts persist across users; overlaps, hidden data and stale clients are rejected',async()=>{
  const {id}=await (await call('/api/tasks',{method:'POST',body:{...task,title:'Dimensions et fusion'}})).json();
  const path='/api/tasks/'+id+'/sheets';
  const base={title:'Plan',rows:4,cols:3,cells:{A1:'Titre',C1:'Autre'},headings:['A1']};
  const layout={merges:[[0,0,1,1]],widths:{0:200},heights:{0:75}};
  const created=await call(path,{method:'POST',body:{...base,layout}});
  assert.equal(created.status,201);
  const doc=await created.json(),item=path+'/'+doc.id;
  assert.deepEqual((await (await call(item,{user:'ben'})).json()).layout,layout);
  assert.equal((await call(item,{method:'PUT',body:{...base,rev:1}})).status,409);
  for(const input of [
    {...base,layout:{...layout,widths:{0:481}}},
    {...base,layout:{...layout,merges:[...layout.merges,[1,1,1,2]]}},
    {...base,cells:{...base.cells,B1:'Ne pas masquer'},layout},
  ])assert.equal((await call(item,{method:'PUT',body:{...input,rev:1}})).status,400);
  assert.equal((await call(item,{method:'PUT',body:{...base,rev:1,layout:{}}})).status,200);

  const {excelFile}=await import('./web/sheet-export.js');
  const bytes=await excelFile({...base,layout}).text();
  for(const snippet of ['<mergeCell ref="A1:B2"/>','ht="56.25"','width="27.86"','horizontal="center" vertical="center"'])assert.ok(bytes.includes(snippet),snippet);
});

test('deleting a row or column shifts content, ranges, formatting and dimensions without touching other data',async()=>{
  const {removeSheetAxis,sheetValues}=await import('./web/sheet-math.js');
  const {sheetLayout}=await import('./web/sheet-layout.js');
  const layout={name:'Carte intérieure',merges:[[0,2,2,3]],widths:{2:200},heights:{2:80}};
  const original={title:'Plan',rows:4,cols:5,cells:{A1:'2',A2:'3',A3:'4',B3:'=SOMME(A1:A3)',B4:'=A2+1E10',C1:'Titre',E4:'=C1'},headings:['A3','C1'],layout};
  const removed=removeSheetAxis(original,'rows',1);
  assert.deepEqual(removed.cells,{A1:'2',A2:'4',B2:'=SOMME(A1:A2)',B3:'=#REF!+1E10',C1:'Titre',E3:'=C1'});
  assert.equal(sheetValues(removed.cells)('B2').value,6);
  assert.equal(sheetValues(removed.cells)('B3').error,'#REF!');
  assert.deepEqual(removed.layout,{...layout,merges:[[0,2,1,3]],heights:{1:80}});
  const col=removeSheetAxis(removed,'cols',1);
  assert.deepEqual(col.layout,{...layout,merges:[[0,1,1,2]],widths:{1:200},heights:{1:80}});
  assert.deepEqual(col.headings,['A2','B1']);
  assert.deepEqual(sheetLayout(col.layout,col.rows,col.cols,col.cells),col.layout);
  assert.equal(removeSheetAxis({...col,rows:1},'rows',0),null);
  const {excelFile}=await import('./web/sheet-export.js');
  assert.match(await excelFile(col).text(),/name="Plan"/);
});
test('every page script and its imports are served as JavaScript, including the sheet layout',async()=>{
  const html=await (await call('/')).text();
  const scripts=new Set([...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>new URL(m[1],origin).pathname));
  for(const path of scripts){
    const res=await call(path);
    assert.equal(res.status,200,path);
    assert.match(res.headers.get('content-type'),/^text\/javascript/,path);
    for(const [,name] of (await res.text()).matchAll(/(?:from\s*|import\s*\()['"](\.\/?[^'"]+\.js)['"]/g))
      scripts.add(new URL(name,origin+path).pathname);
  }
  assert.ok(scripts.has('/sheet-layout.js'));
  assert.equal((await call('/worker/index.js')).status,404);
});

const questionGroup={title:'Plan du camp',questions:["Quel éclairage ?", "Quelle heure ?"]};
async function mcp(name,args={},user='nico'){
  const res=await call('/mcp',{user,method:'POST',body:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}});
  if(!res.ok)return {status:res.status};
  const {result}=await res.json();
  return {error:result.isError,value:JSON.parse(result.content[0].text)};
}
test('Questions: agent posts once, same account resumes, validates, exports, deletes',async()=>{
  for(const method of ['server/discover','tools/list']){
    const result=(await (await call('/mcp',{method:'POST',body:{jsonrpc:'2.0',id:1,method}})).json()).result;
    if(method==='tools/list')assert.deepEqual(result.tools.map(t=>t.name),['ivalis_poser_questions','ivalis_lister_questions','ivalis_lire_reponses']);
    else assert.ok(result.supportedVersions.includes('2026-07-28'));
  }
  const created=await mcp('ivalis_poser_questions',questionGroup);
  assert.equal(created.error,false);
  const {id}=created.value;
  const path='/api/questions/'+id;
  assert.equal((await mcp('ivalis_poser_questions',questionGroup)).value.id,id);
  assert.equal((await mcp('ivalis_lister_questions')).value.length,1);
  assert.deepEqual((await (await call('/api/questions',{user:'ben'})).json()),[]);
  assert.equal((await call(path,{user:'ben'})).status,404);
  assert.equal((await mcp('ivalis_lire_reponses',{id},'ben')).error,true);
  assert.equal((await call(path,{method:'DELETE',body:{rev:1}})).status,409);
  const draft={answers:['Feu de bois',''],complete:false,rev:1};
  assert.equal((await call(path,{method:'PUT',body:draft})).status,200);
  assert.equal((await call(path,{method:'PUT',body:draft})).status,409);
  assert.deepEqual((await (await call(path)).json()).answers,draft.answers);
  assert.equal((await mcp('ivalis_lire_reponses',{id})).value.answers,undefined);
  assert.equal((await call(path,{method:'PUT',body:{...draft,rev:2,complete:true}})).status,400);
  const answers=['Feu de bois','À la tombée de la nuit.\nLueurs bleues.'];
  const final={rev:2,answers,complete:true};
  const res=await call(path,{method:'PUT',body:final});
  assert.equal(res.status,200);
  const done=await res.json();
  assert.ok(done.completed_at);
  assert.equal((await (await call('/api/questions')).json())[0].answered,2);
  assert.deepEqual((await mcp('ivalis_lire_reponses',{id})).value.answers,answers);
  const {questionText}=await import('./web/questions.js');
  assert.equal(questionText(done),"Plan du camp\n\n1. Quel éclairage ?\nRéponse\nFeu de bois\n\n2. Quelle heure ?\nRéponse\nÀ la tombée de la nuit.\nLueurs bleues.");
  assert.equal((await call(path,{method:'PUT',body:{...draft,rev:3}})).status,409);
  assert.equal((await call(path,{method:'DELETE',body:{rev:2}})).status,409);
  assert.equal((await call(path,{method:'DELETE',body:{rev:3},user:'ben'})).status,404);
  assert.equal((await call(path,{method:'DELETE',body:{rev:3}})).status,200);
  assert.equal((await call(path)).status,404);
  assert.deepEqual((await mcp('ivalis_lister_questions')).value,[]);
});
test('Questions: authenticated owner, same-origin writes, bounded entries',async()=>{
  const path='/api/questions',post={method:'POST',body:questionGroup};
  assert.equal((await call(path,{user:null})).status,401);
  assert.equal((await mcp('ivalis_poser_questions',questionGroup,null)).status,401);
  assert.equal((await call(path,{...post,site:'https://other.test'})).status,403);
  for(const questions of [[],[' '],[{}],['a'.repeat(2001)],Array(31).fill('X')]){
    assert.equal((await call(path,{...post,body:{...questionGroup,questions}})).status,400);
  }
  assert.equal((await call(path,post)).status,201);
  assert.equal((await call(path,post)).status,200);
  assert.equal((await call(path,{...post,user:'ben'})).status,201);
});

test('sheet styling survives saving, sharing, moving cells and Excel export',async()=>{
  const {id}=await (await call('/api/tasks',{method:'POST',body:task})).json();
  const path='/api/tasks/'+id+'/sheets';
  const style={fill:'#ff9345',color:'#111322',bold:true,italic:true,underline:true};
  const layout={styles:{B2:style,A3:{fill:'#64cf95'}},name:'Ancien nom'};
  const data={title:'Trésor',rows:3,cols:2,cells:{B2:'Une phrase longue\nsur deux lignes'},headings:[],layout};
  for(const styles of [{C2:style},{B4:style},{A1:{fill:'red'}},{A1:{bold:'non'}},{A1:{extra:1}},{A1:{color:'url(a)'}}]){
    assert.equal((await call(path,{method:'POST',body:{...data,layout:{styles}}})).status,400);
  }
  const created=await (await call(path,{method:'POST',body:data})).json();
  const doc=await (await call(path+'/'+created.id,{user:'ben'})).json();
  assert.deepEqual(doc.layout.styles,layout.styles);
  const {removeSheetAxis,sheetInk}=await import('./web/sheet-math.js');
  const moved=removeSheetAxis(removeSheetAxis(doc,'rows',0),'cols',0);
  assert.deepEqual(moved.layout.styles,{A1:style});
  assert.equal(sheetInk('#ffffff'),'#10121d');
  assert.equal(sheetInk('#111322'),'#ffffff');
  const {excelFile}=await import('./web/sheet-export.js');
  const bytes=await excelFile(doc).text();
  for(const snippet of ['name="Trésor"','<b/><i/><u/>','FF111322','FFFF9345','FF64CF95','wrapText="1"','<c r="A3" s='])assert.ok(bytes.includes(snippet),snippet);
  assert.ok(!bytes.includes('Ancien nom'));
  const html=await (await call('/')).text();
  assert.doesNotMatch(html,/sheetPageName|Nom de la feuille/);
  for(const id of ['sheetPaint','sheetPalette','sheetSizeAuto'])assert.ok(html.includes('id="'+id+'"'));
  for(const prop of ['bold','italic','underline'])assert.ok(html.includes('data-format="'+prop+'"'));
});

test('note-only updates persist red ranges, are revision guarded and leave other task fields intact',async()=>{
  const text='  <b> texte rouge  ';
  const made=await call('/api/tasks',{method:'POST',body:{...task,description:text,note_red:[[3,5],[2,4]]}});
  assert.equal(made.status,201);
  const {id}=await made.json();const path='/api/tasks/'+id;
  const get=async()=> (await (await call('/api/tasks',{user:'ben'})).json()).find(x=>x.id===id);
  let row=await get();
  assert.equal(row.description,'<b> texte rouge');assert.deepEqual(JSON.parse(row.note_red),[[0,3]]);
  assert.equal((await call(path,{user:null,method:'PATCH',body:{rev:1,description:'z',note_red:[]}})).status,401);
  assert.equal((await call(path,{method:'PATCH',site:'https://other.test',body:{rev:1,description:'z',note_red:[]}})).status,403);
  assert.equal((await call(path,{method:'PATCH',body:{rev:1,description:'z',note_red:[[0,2]]}})).status,400);
  assert.equal((await call(path,{method:'PATCH',body:{rev:1,description:'Deux\nlignes',note_red:[[3,7]],title:'Ignorer'}})).status,200);
  assert.equal((await call(path,{method:'PATCH',body:{rev:1,description:'z',note_red:[]}})).status,409);
  row=await get();
  assert.equal(row.title,task.title);assert.equal(row.owner,task.owner);assert.equal(row.status,task.status);
  assert.equal(row.description,'Deux\nlignes');assert.deepEqual(JSON.parse(row.note_red),[[3,7]]);
  assert.equal((await call(path,{method:'PUT',body:{...task,title:'Renommée',description:row.description,rev:2}})).status,200);
  assert.deepEqual(JSON.parse((await get()).note_red),[[3,7]]);
  assert.equal((await call(path,{method:'PUT',body:{...task,description:'Sans rouge',rev:3}})).status,200);
  assert.deepEqual(JSON.parse((await get()).note_red),[]);
});

test('note red follows the original text across ordinary typing, deletion and repeated strings',async()=>{
  const {shiftNoteRed,trimNote}=await import('./web/note-colors.js');
  assert.deepEqual(shiftNoteRed('aaaa','aaaaa',[[0,2]],[0,0,'insertText']),[[1,3]]);
  assert.deepEqual(shiftNoteRed('abcde','abXcde',[[1,4]],[2,2,'insertText']),[[1,2],[3,5]]);
  assert.deepEqual(shiftNoteRed('abcde','abe',[[1,4]],[4,4,'deleteContentBackward']),[[1,2]]);
  assert.deepEqual(trimNote('  rouge \n',[[1,8]]),{description:'rouge',note_red:[[0,5]]});
});

test('archive stamps validation once, preserves it on edits, restamps upon revalidation, and leaves legacy dates unknown',async()=>{
  const read=async id=>(await (await call('/api/tasks',{user:'ben'})).json()).find(x=>x.id===id);
  const post=async status=>(await (await call('/api/tasks',{method:'POST',body:{...task,status}})).json()).id;
  const id=await post('todo');
  const put=async (status,rev)=>await call('/api/tasks/'+id,{method:'PUT',body:{...task,status,rev,validated_at:1}});
  assert.equal((await read(id)).validated_at,null);
  assert.equal((await put('done',1)).status,200);
  assert.ok(Math.abs((await read(id)).validated_at-Date.now())<10000);
  const old=Date.UTC(2026,11,12,23,30);
  db.prepare('UPDATE tasks SET validated_at=? WHERE id=?').run(old,id);
  assert.equal((await put('done',2)).status,200);
  assert.equal((await read(id)).validated_at,old);
  assert.equal((await call('/api/tasks/'+id,{method:'PATCH',body:{description:'Note modifiée',note_red:[],rev:3}})).status,200);
  assert.equal((await read(id)).validated_at,old);
  assert.equal((await put('doing',4)).status,200);
  assert.equal((await read(id)).validated_at,null);
  assert.equal((await put('done',5)).status,200);
  assert.ok((await read(id)).validated_at>old);
  assert.ok(Math.abs((await read(await post('done'))).validated_at-Date.now())<10000);
  db.prepare('UPDATE tasks SET validated_at=NULL WHERE id=?').run(id);
  assert.equal((await put('done',6)).status,200);
  assert.equal((await read(id)).validated_at,null);
});

test('task form places a dedicated non-submit magnifier alongside the red action',async()=>{
  const html=await (await call('/')).text();
  const taskForm=html.split('<form id="form">')[1].split('</form>')[0];
  assert.match(taskForm,/<div class="note-tool-actions"><button id="taskNoteRed"[^]*?<\/button><button id="taskNoteExpand" type="button"[^>]+aria-controls="noteDialog"/);
});

test('tasks can be assigned to both collaborators and reassigned without changing status', async()=>{
  const page=await (await call('/')).text();
  assert.match(page,/data-owner="both">À deux<\/button>/);
  assert.match(page,/<option value="both">À deux<\/option>/);
  const created=await call('/api/tasks',{method:'POST',body:{...task,title:'À partager',owner:'both'}});
  assert.equal(created.status,201);
  const {id}=await created.json();
  const read=async user=>(await (await call('/api/tasks',{user})).json()).find(x=>x.id===id);
  assert.equal((await read('nico')).owner,'both');
  assert.equal((await read('ben')).owner,'both');
  assert.equal((await call('/api/tasks/'+id,{user:'ben',method:'PUT',body:{...task,owner:'ben',rev:1}})).status,200);
  assert.equal((await read('nico')).owner,'ben');
  assert.equal((await call('/api/tasks/'+id,{method:'PUT',body:{...task,owner:'both',rev:2}})).status,200);
  assert.equal((await read('ben')).owner,'both');
  assert.equal((await read('ben')).status,task.status);
});

test('LORE: required self-rating, two independent updatable votes, ranking and archives',async()=>{
  const base='/api/lore';
  const page=await (await call('/')).text();
  assert.match(page,/href="#lore" id="loreNav">LORE/);
  assert.match(page,/\/lore\.js\?v=[a-f0-9]{20}/);
  assert.equal((await call('/lore.js')).status,200);
  assert.equal((await call(base,{user:null})).status,401);
  assert.equal((await call(base,{user:'unknown'})).status,403);
  const input={category:'world',title:'Cités suspendues',details:'Au-dessus des falaises',rating:5,author:'Ben'};
  const create=(body,user='nico',site=origin)=>call(base,{method:'POST',body,user,site});
  assert.equal((await create(input,'nico','https://other.test')).status,403);
  assert.equal((await create({...input,rating:undefined})).status,400);
  assert.equal((await create({...input,rating:3.5})).status,400);
  assert.equal((await create({...input,category:'x'})).status,400);
  const first=await create(input);assert.equal(first.status,201);
  const {id}=await first.json();
  const other=await create({...input,title:'Îles flottantes',rating:4},'ben');
  assert.equal(other.status,201);
  const otherId=(await other.json()).id;
  const list=async(user)=>(await (await call(base,{user})).json()).ideas;
  assert.deepEqual((await list('ben')).map(i=>[i.id,i.author,i.average,i.own_rating]),[[id,'Nico',5,null],[otherId,'Ben',4,4]]);
  const patch=(user,action,rating)=>call(base+'/'+id,{user,method:'PATCH',body:{action,rating}});
  assert.equal((await patch('ben','vote',1)).status,200);
  assert.deepEqual((await list('nico')).map(i=>[i.id,i.average,i.vote_count,i.own_rating]),[[otherId,4,1,null],[id,3,2,5]]);
  assert.equal((await patch('ben','vote',2)).status,200);
  assert.deepEqual((await list('ben')).at(-1).own_rating,2);
  assert.equal((await list('ben')).at(-1).vote_count,2);
  assert.equal((await patch('nico','archive')).status,200);
  assert.equal((await patch('ben','vote',5)).status,409);
  assert.equal((await list('ben')).find(i=>i.id===id).state,'archived');
  assert.equal((await patch('ben','restore')).status,200);
  assert.equal((await list('nico')).find(i=>i.id===id).average,3.5);
  assert.equal((await call(base+'/'+id,{user:'ben',method:'DELETE',site:'https://other.test'})).status,403);
  assert.equal((await call(base+'/'+id,{user:'ben',method:'DELETE'})).status,200);
  assert.equal((await call(base+'/'+id,{user:'ben',method:'DELETE'})).status,404);
  assert.deepEqual((await list('nico')).map(i=>i.id),[otherId]);
});

test('LORE animation is personal: only active ideas the viewer has not voted on',async()=>{
  const {isLoreAwaitingVote}=await import('./web/lore.js');
  assert.equal(isLoreAwaitingVote({state:'active',vote_count:1,own_rating:4}),false);
  assert.equal(isLoreAwaitingVote({state:'active',vote_count:1,own_rating:null}),true);
  assert.equal(isLoreAwaitingVote({state:'active',vote_count:2,own_rating:5}),false);
  assert.equal(isLoreAwaitingVote({state:'archived',vote_count:1,own_rating:null}),false);
  const css=await (await call('/style.css')).text();
  assert.match(css,/stroke-dasharray:3 5/);
  assert.match(css,/prefers-reduced-motion:reduce\)\{\.lore-outline rect\{animation:none/);
});

test('LORE bubbles default to folded except for the viewer who still needs to vote',async()=>{
  const {isLoreExpanded}=await import('./web/lore.js');
  const opened=new Set();
  const idea={id:'same',state:'active',own_rating:null};
  assert.equal(isLoreExpanded(idea,opened),true);
  assert.equal(isLoreExpanded({...idea,own_rating:4},opened),false);
  assert.equal(isLoreExpanded({...idea,state:'archived'},opened),false);
  opened.add(idea.id);
  assert.equal(isLoreExpanded({...idea,own_rating:4},opened),true);
  opened.delete(idea.id);
  assert.equal(isLoreExpanded({...idea,own_rating:4},opened),false);
  const script=await (await call('/lore.js')).text();
  assert.match(script,/head.setAttribute\('aria-expanded'/);
  assert.match(script,/body.hidden=!open/);
});

test('reassigning a task preserves the selected owner filter and updates its visible tasks',async()=>{
  const {runInNewContext}=await import('node:vm');
  const source=readFileSync('web/app.js','utf8');
  const elements=new Map();
  const element=()=>({children:[],attrs:{},style:{setProperty(){}},dataset:{},classList:{toggle(){}},setAttribute(k,v){this.attrs[k]=v},append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a}});
  const by=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  by('search').value='';by('statusFilter').value='all';by('deleteCheck').hidden=true;
  const buttons=['all','nico','ben','both','none'].map(owner=>({...element(),dataset:{owner}}));
  by('owners').querySelectorAll=()=>buttons;
  const task={id:'one',rev:1,space:'core',sector:'rp',owner:'both',title:'À réattribuer',status:'todo',priority:'normal',updated_at:1};
  const form={body:{...task,owner:'ben'}};
  const ctx={by,form,rows:[task,{...task,id:'two',title:'Toujours à deux'}],owner:'all',spaces:{core:'Noyau du projet'},boardSpace:'core',loaded:true,rank:['urgent','normal'],priorities:{normal:'Normale'},normalize:s=>s,owners:{nico:'Nico',ben:'Ben',both:'À deux'},urgentOnly:false,hideDone:false,priorityMode:true,closeTaskPreview(){},renderDoneDock(){},syncView(){},card:t=>t.title,mk:element,requestAnimationFrame(){},wires(){},saving:false,loading:false,selected:task,FormData:class{constructor(f){return Object.entries(f.body)}},noteField:{get:()=>({})},dialog:{close(){}},request:async(_,options)=>{const body=JSON.parse(options.body);ctx.rows=ctx.rows.map(t=>t.id===task.id?{...t,...body}:t);},reload:async()=>ctx.render()};
  by('boardSpaces').querySelectorAll=()=>[];
  runInNewContext(source.slice(source.indexOf('function pickOwner('),source.indexOf('function renderDoneDock('))+
    source.slice(source.indexOf('form.onsubmit=async'),source.indexOf('new ResizeObserver(wires)')),ctx);
  const titles=()=>by('branches').children.flatMap(g=>g.children[1]?.children??[]);
  ctx.pickOwner('both');
  assert.deepEqual(titles(),['À réattribuer','Toujours à deux']);
  await form.onsubmit({preventDefault(){}});
  assert.equal(ctx.owner,'both');
  assert.equal(buttons.find(b=>b.dataset.owner==='both').attrs['aria-pressed'],'true');
  assert.equal(buttons.find(b=>b.dataset.owner==='all').attrs['aria-pressed'],'false');
  assert.deepEqual(titles(),['Toujours à deux']);
  assert.equal(by('openCount').textContent,1);
  ctx.pickOwner('ben');
  assert.deepEqual(titles(),['À réattribuer']);
});

test('Muse keys are owner-only, hashed, individually revocable and enforce a narrow MCP',async()=>{
  for(const user of [null,'ben','other']){
    assert.equal((await call('/api/muse/keys',{user})).status,403);
    assert.equal((await call('/api/muse/keys',{user,method:'POST',body:{label:'Muse'}})).status,403);
  }
  assert.equal((await call('/api/muse/keys',{method:'POST',body:{label:'Muse'},site:'https://other.test'})).status,403);
  const added=await call('/api/muse/keys',{method:'POST',body:{label:'Test Muse'}});
  assert.equal(added.status,201);const {key,id}=await added.json();
  assert.match(key,/^ivalis_mcp_[a-f0-9]{64}$/);
  const stored=db.prepare('SELECT * FROM muse_keys WHERE id=?').get(id);assert.notEqual(stored.key_hash,key);assert.ok(!JSON.stringify(stored).includes(key));
  const listing=await (await call('/api/muse/keys')).json();assert.ok(listing.keys.some(k=>k.id===id));assert.ok(!JSON.stringify(listing).includes(key));assert.ok(!JSON.stringify(listing).includes(stored.key_hash));
  const rpc=(method,params={},secret=key,extra={})=>worker.fetch(new Request(origin+'/api/muse/mcp',{method:'POST',headers:{'Content-Type':'application/json',...(secret?{Authorization:'Bearer '+secret}:{}),...extra},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}),env);
  assert.equal((await rpc('tools/list',{},'')).status,401);
  assert.equal((await rpc('tools/list',{},'ivalis_mcp_'+'1'.repeat(64))).status,401);
  assert.equal((await rpc('tools/list',{},key,{Origin:origin})).status,403);
  const i=await (await rpc('initialize',{protocolVersion:'2025-11-25'})).json();assert.equal(i.result.protocolVersion,'2025-11-25');
  const tools=(await (await rpc('tools/list')).json()).result.tools;assert.equal(tools.length,18);
  assert.ok(!tools.some(x=>/delete|remove|revoke|vote/i.test(x.name)));
  const c=async(name,args={})=>{const r=await rpc('tools/call',{name,arguments:args});assert.equal(r.status,200);return (await r.json()).result;};
  assert.ok((await c('list_tasks')).structuredContent.items.length>0);
  assert.equal((await rpc('tools/call',{name:'delete_task',arguments:{}}).then(r=>r.json())).error.code,-32602);
  const created=(await c('create_task',{request_id:'fixture-task-1',title:'Muse fixture task',sector:'rp',owner:'nico'})).structuredContent;
  assert.ok(created.id);
  const taskID=created.id;
  assert.ok((await c('create_task',{request_id:'fixture-task-1',title:'duplicate',sector:'rp'})).isError);
  const rows=(await c('list_tasks',{owner:'nico'})).structuredContent.items;
  const before=rows.find(t=>t.id===taskID);assert.equal(before.status,'todo');
  assert.ok(!(await c('update_task',{id:taskID,rev:before.rev,priority:'high',description:'new note'})).isError);
  assert.ok((await c('update_task',{id:taskID,rev:before.rev,title:'stale'})).isError);
  const updated=(await (await call('/api/tasks',{user:'ben'})).json()).find(x=>x.id===taskID);assert.equal(updated.title,'Muse fixture task');assert.equal(updated.description,'new note');assert.equal(updated.priority,'high');
  const prompts=(await c('list_prompts')).structuredContent;
  const g=(await c('create_prompt_group',{request_id:'fixture-group-1',rev:prompts.rev,space:'nico',name:'Muse fixture group',texts:['A','B']})).structuredContent;
  const p1=(await c('list_prompts')).structuredContent;assert.ok(p1.groups.some(x=>x.id===g.id));
  const bubble=p1.bubbles.find(x=>x.group===g.id);
  assert.ok(!(await c('update_prompt',{id:bubble.id,rev:p1.rev,text:'Changed A'})).isError);
  assert.ok((await c('update_prompt',{id:bubble.id,rev:p1.rev,text:'stale'})).isError);
  const p2=(await c('list_prompts')).structuredContent;assert.equal(p2.bubbles.find(x=>x.id===bubble.id).text,'Changed A');
  const lore=(await c('create_lore',{request_id:'fixture-lore-1',category:'world',title:'Muse fixture lore',rating:4})).structuredContent;
  assert.ok(lore.id);
  const lr=(await c('list_lore')).structuredContent.ideas.find(x=>x.id===lore.id);assert.equal(lr.own_rating,4);
  assert.ok(!(await c('update_lore',{id:lore.id,rev:lr.rev,details:'Test lore update'})).isError);
  assert.ok((await c('update_lore',{id:lore.id,rev:lr.rev,title:'stale'})).isError);
  const lrb=(await (await call('/api/lore',{user:'ben'})).json()).ideas.find(x=>x.id===lore.id);assert.equal(lrb.author,'Nico');assert.equal(lrb.vote_count,1);assert.equal(lrb.details,'Test lore update');
  const sh=(await c('create_sheet',{task_id:taskID,title:'Muse table',rows:2,cols:2,cells:{A1:'Test'},headings:[]})).structuredContent;
  assert.ok(sh.id);const sheet=(await c('get_sheet',{task_id:taskID,id:sh.id})).structuredContent;
  assert.ok(!(await c('update_sheet',{task_id:taskID,id:sh.id,rev:sheet.rev,title:'Renamed sheet'})).isError);
  assert.equal((await c('get_sheet',{task_id:taskID,id:sh.id})).structuredContent.cells.A1,'Test');
  // One private R2 fixture, both sources can coexist for the same date.
  const files=new Map();env.NEWS={
    async put(key,data,options){if(options?.onlyIf&&files.has(key))return null;const item={key,size:data.length,body:data,customMetadata:options?.customMetadata};files.set(key,item);return item;},
    async list({prefix}){return {objects:[...files.values()].filter(x=>x.key.startsWith(prefix)),truncated:false};},
    async get(k){return files.get(k)},async head(k){return files.get(k)}
  };
  const doc='%PDF-1.4\nmock test\n%%EOF';
  const date='2026-12-27';
  const archive=await worker.fetch(new Request(origin+'/api/editorial/'+date+'.pdf',{method:'PUT',headers:{'Content-Type':'application/pdf'},body:doc}),env);assert.equal(archive.status,201);
  const report=await c('publish_report',{date,pdf_base64:Buffer.from(doc+'\n').toString('base64')});assert.equal(report.structuredContent.source,'muse');
  assert.ok((await c('publish_report',{date,pdf_base64:Buffer.from('%PDF-1.4\nDifferent\n%%EOF').toString('base64')})).isError);
  assert.equal((await c('list_reports')).structuredContent.items.length,2);
  assert.equal((await call('/api/news/muse/'+date+'.pdf',{user:null})).status,403);
  assert.equal((await call('/api/news/muse/'+date+'.pdf',{user:'ben'})).status,200);
  const upload=(secret,d)=>worker.fetch(new Request(origin+'/api/muse/reports/'+d+'.pdf',{method:'PUT',headers:{'Content-Type':'application/pdf',Authorization:'Bearer '+secret},body:doc}),env);
  assert.equal((await upload(key,'2027-01-03')).status,201);
  assert.equal((await upload('wrong','2027-01-10')).status,401);
  assert.equal((await call('/api/muse/keys',{method:'DELETE',body:{id}})).status,200);
  assert.equal((await rpc('tools/list')).status,401);assert.equal((await upload(key,'2027-01-10')).status,401);
  delete env.NEWS;
});
