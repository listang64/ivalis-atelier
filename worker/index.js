// Seule la liste de fichiers publics du build détermine les routes statiques.
const types={html:'text/html',css:'text/css',js:'text/javascript'};
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(value,status=200)=>Response.json(value,{status,headers});
const enums={sector:['rp','combat','interface','mecanique'],owner:['nico','ben','both','none'],priority:['urgent','high','normal','low'],status:['todo','doing','testing','done']};
function payload(input) {
  const clean={};
  if(!input || typeof input!=='object' || Array.isArray(input)) return null;
  for(const [k,max] of Object.entries({title:100,description:4000,due:10,link:600})){
    if(typeof input[k]!=='string'||input[k].length>max) return null;
    clean[k]=input[k].trim();
  }
  if(!clean.title) return null;
  if(Object.hasOwn(input,'note_red')){
    const note=notePayload(input);if(!note)return null;
    clean.note_red=JSON.stringify(note.note_red);
  }
  // Still accept requests from a tab that has not refreshed since the space split.
  const legacyIdea=input.sector==='idees'&&!Object.hasOwn(input,'space');
  if(Object.hasOwn(input,'space')&&!['core','ideas'].includes(input.space))return null;
  clean.space=legacyIdea?'ideas':(input.space??null);
  for(const [k,allowed] of Object.entries(enums)){
    const value=legacyIdea&&k==='sector'?'rp':input[k];
    if(!allowed.includes(value)) return null;
    clean[k]=value;
  }
  if(clean.due){
    const t=new Date(clean.due+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(clean.due)||!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==clean.due) return null;
  }
  if(clean.link){try{if(!['http:','https:'].includes(new URL(clean.link).protocol))return null;}catch{return null;}}
  return clean;
}
function notePayload(input){
  if(typeof input?.description!=='string'||input.description.length>4000)return null;
  const red=normalizeNoteRed(input.note_red,input.description.length);
  return red===null?null:trimNote(input.description,red);
}
function args(p){return [p.title,p.description,p.sector,p.owner,p.priority,p.status,p.due,p.link,Date.now()];}
const newsKey='journal-ia/';
const pdfLimit=10*1024*1024;
function validDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const d=new Date(value+'T00:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===value;
}
async function archiveRoute(request,u,env){
  const identified=!!request.headers.get('oai-authenticated-user-id');
  const readable=['GET','HEAD'].includes(request.method);
  const editorial=u.pathname.startsWith('/api/editorial/');
  // Hosted private dispatch allows requests without user identity only via its
  // validated, consumed Sites bearer. Never deploy this service route publicly.
  if(editorial?(identified||request.headers.has('Origin')||request.headers.has('Sec-Fetch-Site')):!identified)
    return json({error:editorial?'Publication réservée au journal.':'Connexion requise.'},403);
  const bucket=env.NEWS;
  if(!bucket)return json({error:'Archive temporairement indisponible.'},503);
  try{
    if(!editorial&&u.pathname==='/api/news'&&request.method==='GET'){
      let cursor;const entries=[];
      do{
        const list=await bucket.list({prefix:newsKey,limit:1000,cursor});
        for(const value of list.objects){
          const relative=value.key.slice(newsKey.length);
          const muse=relative.startsWith('muse/');
          const date=(muse?relative.slice(5):relative).replace(/\.pdf$/,'');
          if(value.key.endsWith('.pdf')&&validDate(date))entries.push(muse?{date,source:'muse'}:{date});
        }
        cursor=list.truncated?list.cursor:undefined;
      }while(cursor);
      entries.sort((a,b)=>b.date.localeCompare(a.date));
      return json(entries);
    }
    const match=u.pathname.match(/^\/api\/(news|editorial)\/(muse\/)?(\d{4}-\d{2}-\d{2})\.pdf$/);
    const probe=u.pathname==='/api/editorial/probe';
    if(!probe&&(!match||!validDate(match[3])))return json({error:'Édition introuvable.'},404);
    const file=probe?'':newsKey+(match[2]??'')+match[3]+'.pdf';
    if(!editorial&&readable){
      const object=await (request.method==='HEAD'?bucket.head(file):bucket.get(file));
      if(!object)return json({error:'Édition introuvable.'},404);
      const disposition=u.searchParams.get('download')==='1'?'attachment':'inline';
      return new Response(request.method==='HEAD'?null:object.body,{headers:{...headers,'Content-Type':'application/pdf','Content-Length':String(object.size),'Content-Disposition':disposition+'; filename="journal-ia-'+(match[2]?'muse-':'')+match[3]+'.pdf"','Content-Security-Policy':"script-src 'none'; base-uri 'none'; frame-ancestors 'self'"}});
    }
    if(!editorial || (request.method!=='PUT'&&(request.method!=='GET'||probe)))return json({error:'Action inconnue.'},405);
    if(request.method==='GET'){
      const object=await bucket.head(file);
      if(!object)return json({error:'Édition introuvable.'},404);
      return json({date:match[3],bytes:object.size,sha256:object.customMetadata?.sha256});
    }
    if(request.headers.get('Content-Type')!=='application/pdf')return json({error:'PDF attendu.'},415);
    if(Number(request.headers.get('Content-Length'))>pdfLimit)return json({error:'PDF trop volumineux.'},413);
    if(!request.body)return json({error:'PDF attendu.'},400);
    const reader=request.body.getReader();
    const chunks=[];let size=0;
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      size+=value.length;
      if(size>pdfLimit){await reader.cancel();return json({error:'PDF trop volumineux.'},413);}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);
    let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    const decode=new TextDecoder();
    if(!decode.decode(bytes.subarray(0,5)).startsWith('%PDF-')||!decode.decode(bytes.subarray(Math.max(0,size-1024))).trimEnd().endsWith('%%EOF'))
      return json({error:'PDF invalide.'},400);
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
    if(probe){
      const key='probe/'+crypto.randomUUID();
      try{
        await bucket.put(key,bytes);
        const obj=await bucket.get(key);
        if(!obj||obj.size!==size)return json({error:'Relecture impossible.'},503);
        return json({stored:true,bytes:size,sha256},201);
      }finally{await bucket.delete(key);}
    }
    const written=await bucket.put(file,bytes,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/pdf'},customMetadata:{sha256}});
    if(!written){
      const old=await bucket.head(file);
      if(old?.customMetadata?.sha256!==sha256)return json({error:'Une autre version existe déjà pour cette date.'},409);
    }
    return json({date:match[3],bytes:size,sha256},written?201:200);
  }catch{return json({error:'Archive temporairement indisponible.'},503);}
}
const recapLimit=150;
// Editions already published when the extended recap was introduced.
const recapPatchBaseline=609;
async function taskRecap(request,u,env){
  const user=request.headers.get('oai-authenticated-user-id');
  if(!user)return json({error:'Connexion requise.'},401);
  if(!env.DB)return json({error:'Base indisponible.'},503);
  try{
    if(request.method==='GET'){
      const [additions, validations, seen]=await env.DB.batch([
        env.DB.prepare(
          'SELECT a.seq,a.created_at,t.title,t.sector,t.space FROM task_additions a JOIN tasks t ON t.id=a.task_id '+
          'WHERE t.deleted_at IS NULL AND a.actor_id<>? AND a.seq>COALESCE((SELECT through_seq FROM task_recap_seen WHERE viewer_id=?),0) '+
          'ORDER BY a.seq ASC LIMIT ?'
        ).bind(user,user,recapLimit+1),
        env.DB.prepare(
          "SELECT v.seq,v.created_at,t.title,t.sector,t.space FROM task_validations v JOIN tasks t ON t.id=v.task_id "+
          "WHERE t.deleted_at IS NULL AND t.status='done' AND v.seq=(SELECT MAX(seq) FROM task_validations WHERE task_id=t.id) "+
          'AND v.actor_id<>? AND v.seq>COALESCE((SELECT through_validation_seq FROM task_recap_seen WHERE viewer_id=?),0) '+
          'ORDER BY v.seq ASC LIMIT ?'
        ).bind(user,user,recapLimit+1),
        env.DB.prepare('SELECT through_patch_version FROM task_recap_seen WHERE viewer_id=?').bind(user)
      ]);
      const unseen=recapPatches.filter(p=>p.version>(seen.results[0]?.through_patch_version??recapPatchBaseline));
      const items=additions.results.slice(0,recapLimit), validated=validations.results.slice(0,recapLimit), patches=unseen.slice(0,recapLimit);
      const through=items.at(-1)?.seq??0, validationThrough=validated.at(-1)?.seq??0, patchThrough=patches.at(-1)?.version??0;
      return json({items:items.reverse(),validated:validated.reverse(),patches:patches.reverse(),through,validationThrough,patchThrough,
        more:[additions.results,validations.results,unseen].some(rows=>rows.length>recapLimit)});
    }
    if(request.method!=='POST')return json({error:'Action inconnue.'},405);
    if(request.headers.get('Origin')!==u.origin)return json({error:'Origine inattendue.'},403);
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return json({error:'Format inattendu.'},415);
    if(Number(request.headers.get('Content-Length'))>128)return json({error:'Requête trop longue.'},413);
    let input;
    try{const raw=await request.text();if(raw.length>128)return json({error:'Requête trop longue.'},413);input=JSON.parse(raw);}
    catch{return json({error:'Format invalide.'},400);}
    const through=input?.through??0, validationThrough=input?.validationThrough??0, patchThrough=input?.patchThrough??0;
    if(![through,validationThrough,patchThrough].every(n=>Number.isSafeInteger(n)&&n>=0)||
       !(through||validationThrough||patchThrough)||
       (patchThrough&&(!recapPatches.some(p=>p.version===patchThrough)||patchThrough<=recapPatchBaseline)))
      return json({error:'Repère invalide.'},400);
    // Each cursor advances only to an event eligible for this viewer, never backwards.
    const result=await env.DB.prepare(
      'INSERT INTO task_recap_seen (viewer_id,through_seq,through_validation_seq,through_patch_version) SELECT ?,?,?,? '+
      'WHERE (?=0 OR EXISTS(SELECT 1 FROM task_additions WHERE seq=? AND actor_id<>?)) '+
      'AND (?=0 OR EXISTS(SELECT 1 FROM task_validations WHERE seq=? AND actor_id<>?)) '+
      'ON CONFLICT(viewer_id) DO UPDATE SET through_seq=MAX(task_recap_seen.through_seq,excluded.through_seq), '+
      'through_validation_seq=MAX(task_recap_seen.through_validation_seq,excluded.through_validation_seq), '+
      'through_patch_version=MAX(task_recap_seen.through_patch_version,excluded.through_patch_version)'
    ).bind(user,through,validationThrough,patchThrough||recapPatchBaseline,through,through,user,validationThrough,validationThrough,user).run();
    return result.meta.changes?json({seen:true}):json({error:'Repère introuvable.'},400);
  }catch{return json({error:'Récapitulatif temporairement indisponible.'},503);}
}
const promptId=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
function promptPayload(input){
  if(!Number.isSafeInteger(input?.rev)||input.rev<1||!Array.isArray(input.groups)||!Array.isArray(input.bubbles)||
      input.groups.length>120||input.bubbles.length>250)return null;
  const ids=new Map(),groups=[],bubbles=[];
  const base=x=>x&&promptId(x.id)&&!ids.has(x.id)&&['nico','ben'].includes(x.space);
  for(const x of input.groups){
    if(!base(x)||typeof x.name!=='string'||x.name.length>80||!x.name.trim())return null;
    ids.set(x.id,x.space);
    groups.push({id:x.id,space:x.space,name:x.name.trim()});
  }
  const groupCount=new Set();
  for(const x of input.bubbles){
    if(!base(x)||typeof x.text!=='string'||x.text.length>4000||!x.text.trim())return null;
    if(x.group!==null&&!groups.some(g=>g.id===x.group&&g.space===x.space))return null;
    if(x.group)groupCount.add(x.group);
    ids.set(x.id,x.space);
    bubbles.push({id:x.id,space:x.space,text:x.text.trim(),group:x.group});
  }
  if(groups.some(g=>!groupCount.has(g.id)))return null;
  return {groups,bubbles};
}
async function promptRoute(request,u,env){
  if(!request.headers.get('oai-authenticated-user-id'))return json({error:'Connexion requise.'},401);
  if(!env.DB)return json({error:'Carnet temporairement indisponible.'},503);
  const statement=env.DB;
  try{
    if(request.method==='GET'){
      const {results}=await statement.prepare('SELECT rev,contents FROM prompt_notebook WHERE id=1').all();
      if(!results.length)return json({error:'Carnet temporairement indisponible.'},503);
      return json({rev:results[0].rev,...JSON.parse(results[0].contents)});
    }
    if(request.method!=='PUT')return json({error:'Action inconnue.'},405);
    if(request.headers.get('Origin')!==u.origin)return json({error:'Origine inattendue.'},403);
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return json({error:'Format inattendu.'},415);
    const limit=700000;
    if(Number(request.headers.get('Content-Length'))>limit||!request.body)return json({error:'Carnet trop volumineux.'},413);
    const reader=request.body.getReader(), decoder=new TextDecoder();
    let size=0,raw='';
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.length;
      if(size>limit){await reader.cancel();return json({error:'Carnet trop volumineux.'},413);}
      raw+=decoder.decode(value,{stream:true});
    }
    let input;try{input=JSON.parse(raw+decoder.decode());}catch{return json({error:'Format invalide.'},400);}
    const contents=promptPayload(input);
    if(!contents)return json({error:'Vérifie les champs ou le nombre de prompts (250 max.).'},400);
    const result=await statement.prepare('UPDATE prompt_notebook SET rev=rev+1, contents=? WHERE id=1 AND rev=?').bind(JSON.stringify(contents),input.rev).run();
    return result.meta.changes?json({rev:input.rev+1,...contents}):json({error:'Le carnet a changé depuis ton ouverture. Rien n’a été écrasé.'},409);
  }catch{return json({error:'Carnet temporairement indisponible.'},503);}
}
async function atelierFetch(request,env,internal={}) {
  const u=new URL(request.url), method=request.method;
  if(u.pathname==='/api/muse/keys')return museKeys(request,u,env);
  if(u.pathname==='/api/muse/mcp')return museMCP(request,u,env);
  const museReport=u.pathname.match(/^\/api\/muse\/reports\/(\d{4}-\d{2}-\d{2})\.pdf$/);
  if(museReport)return museReportUpload(request,u,env,museReport[1]);
  if(u.pathname==='/mcp')return questionMCP(request,env);
  const qPath=u.pathname.match(/^\/api\/questions(?:\/([a-f0-9-]{36}))?$/);
  if(qPath)return questionAPI(request,u,env,qPath[1]);
  const sheetPath=u.pathname.match(sheetRoutePattern);
  if(sheetPath)return taskSheets(request,u,env,sheetPath);
  const lore=u.pathname.match(lorePath);
  if(lore)return loreRoute(request,u,env,lore[1],internal);
  if(u.pathname==='/api/prompts')return promptRoute(request,u,env);
  if(u.pathname==='/api/task-recap')return taskRecap(request,u,env);
  if(u.pathname==='/api/news'||u.pathname.startsWith('/api/news/')||u.pathname.startsWith('/api/editorial/'))return archiveRoute(request,u,env);
  if(u.pathname==='/api/version' && method==='GET')return json({release});
  if(u.pathname==='/api/tasks' || u.pathname.startsWith('/api/tasks/')){
    const user=request.headers.get('oai-authenticated-user-id');
    if(!user)return json({error:'Connecte-toi au Site avec ton compte ChatGPT.'},401);
    if(!env.DB)return json({error:'Base indisponible.'},503);
    if(method==='GET' && u.pathname==='/api/tasks'){
      // Legacy blocked tasks stay open, without treating them as ready to test.
      try{const rows=await env.DB.prepare('SELECT id,title,description,note_red,sector,space,owner,priority,CASE WHEN status=\'blocked\' THEN \'doing\' ELSE status END AS status,due,link,updated_at,validated_at,rev,EXISTS(SELECT 1 FROM task_sheets s WHERE s.task_id=tasks.id AND s.deleted_at IS NULL) AS has_sheets FROM tasks WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 2000').all();return json(rows.results);}catch{return json({error:'Impossible de charger le tableau.'},503);}
    }
    const match=u.pathname.match(/^\/api\/tasks\/([0-9a-f-]{36})$/);
    if(!(method==='POST' && u.pathname==='/api/tasks') && !(['PUT','PATCH','DELETE'].includes(method) && match))return json({error:'Action inconnue.'},404);
    if(request.headers.get('Origin')!==u.origin)return json({error:'Origine inattendue.'},403);
    if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Format inattendu.'},415);
    try {
      const raw=await request.text(); if(raw.length>60000)return json({error:'Tâche trop longue.'},413);
      let input;try{input=JSON.parse(raw);}catch{return json({error:'Format invalide.'},400);}
      if(method==='DELETE'){
        if(!Number.isSafeInteger(input?.rev)||input.rev<1)return json({error:'Version invalide.'},400);
        const result=await env.DB.prepare('UPDATE tasks SET deleted_at=?, rev=rev+1 WHERE id=? AND rev=? AND deleted_at IS NULL')
          .bind(Date.now(),match[1],input.rev).run();
        return result.meta.changes?json({id:match[1],deleted:true}):json({error:'Cette tâche a été modifiée ou supprimée. Ferme la fiche pour actualiser le tableau.'},409);
      }
      if(method==='PATCH'){
        if(!Number.isSafeInteger(input?.rev)||input.rev<1)return json({error:'Version invalide.'},400);
        const note=notePayload(input);if(!note)return json({error:'Vérifie le texte de la note.'},400);
        const result=await env.DB.prepare('UPDATE tasks SET description=?, note_red=?, updated_at=?, rev=rev+1 WHERE id=? AND rev=? AND deleted_at IS NULL')
          .bind(note.description,JSON.stringify(note.note_red),Date.now(),match[1],input.rev).run();
        return result.meta.changes?json({id:match[1]}):json({error:'Cette tâche a changé depuis son ouverture. Copie tes modifications puis rouvre la note.'},409);
      }
      const p=payload(input);if(!p)return json({error:'Vérifie les champs de la tâche.'},400);
      if(method==='POST'){
        const id=internal.createId??crypto.randomUUID();
        const fields=args(p);
        if(internal.createId){
          const {results}=await env.DB.prepare('SELECT id FROM tasks WHERE id=?').bind(id).all();
          if(results.length)return json({error:'Cette référence de création a déjà été utilisée.',id},409);
        }
        await env.DB.batch([
          env.DB.prepare('INSERT INTO tasks (title, description, sector, owner, priority, status, due, link, updated_at, id, note_red, validated_at, space) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...fields,id,p.note_red??"[]",p.status==='done'?fields[8]:null,p.space??'core'),
          env.DB.prepare('INSERT INTO task_additions (task_id,actor_id,created_at) VALUES (?,?,?)').bind(id,user,fields[8]),
          ...(p.status==='done'?[env.DB.prepare('INSERT INTO task_validations (task_id,actor_id,created_at) VALUES (?,?,?)').bind(id,user,fields[8])]:[])
        ]);
        return json({id},201);
      }
      if(!Number.isSafeInteger(input.rev)||input.rev<1)return json({error:'Version invalide.'},400);
      const fields=args(p);
      const update=env.DB.prepare(`UPDATE tasks SET title=?, description=?, sector=?, owner=?, priority=?, status=?, due=?, link=?, updated_at=?, space=COALESCE(?,space), note_red=COALESCE(?,CASE WHEN description=? THEN note_red ELSE '[]' END), validated_at=CASE WHEN ?<>'done' THEN NULL WHEN status='done' THEN validated_at ELSE ? END, rev=rev+1 WHERE id=? AND rev=? AND deleted_at IS NULL`).bind(...fields,p.space,p.note_red??null,p.description,p.status,fields[8],match[1],input.rev);
      const result=p.status!=='done'?await update.run():(await env.DB.batch([
        env.DB.prepare("INSERT INTO task_validations (task_id,actor_id,created_at) SELECT id,?,? FROM tasks WHERE id=? AND rev=? AND status<>'done' AND deleted_at IS NULL")
          .bind(user,fields[8],match[1],input.rev),
        update
      ]))[1];
      return result.meta.changes ? json({id:match[1]}) : json({error:'Cette tâche a changé depuis son ouverture. Copie tes notes si besoin, puis ferme et rouvre la fiche.'},409);
    } catch {return json({error:method==='DELETE'?'Suppression impossible. Réessaie.':'Enregistrement impossible. Réessaie.'},503);}
  }
  const route=u.pathname==='/'?'/index.html':u.pathname;
  if(!Object.hasOwn(assets,route)||!['GET','HEAD'].includes(method))return new Response('Introuvable',{status:404,headers});
  return new Response(method==='HEAD'?null:assets[route],{headers:{...headers,'Content-Type':types[route.split('.').pop()]+'; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"}});
}
export default {fetch:(request,env)=>atelierFetch(request,env)};
