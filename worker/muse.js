// A deliberately narrow external API. The public relay never owns Atelier data;
// the private Worker verifies a distinct, revocable key for every RPC.
const museOwner='nico@example.test';
const museScheme=/^ivalis_mcp_[a-f0-9]{64}$/;
const museID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const museHex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const museHash=async s=>museHex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
const museErr=(m,status=400)=>Object.assign(new Error(m),{muse:true,status});
const museAssert=(v,m,status=400)=>{if(!v)throw museErr(m,status);};
const museObj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const museText=(max,description)=>({type:'string',maxLength:max,description});
const museEnum=(values)=>({type:'string',enum:values});
const museRev={type:'integer',minimum:1,description:'Version retournée par la lecture précédente'};
const museId={type:'string',pattern:museID.source,description:'Identifiant exact retourné par une lecture'};
const museRequestId={type:'string',pattern:'^[A-Za-z0-9_-]{8,80}$',description:'Identifiant stable unique, conserver lors d’un réessai.'};
const museDate={type:'string',pattern:'^\\d{4}-\\d{2}-\\d{2}$'};
const museTaskFields={title:museText(100,'Titre'),description:museText(4000,'Notes'),space:museEnum(['core','ideas']),sector:museEnum(['rp','combat','interface','mecanique']),owner:museEnum(['nico','ben','both','none']),priority:museEnum(['urgent','high','normal','low']),status:museEnum(['todo','doing','testing','done']),due:museText(10,'Échéance AAAA-MM-JJ ou vide'),link:museText(600,'Lien HTTPS ou vide')};
const musePromptFields={space:museEnum(['nico','ben']),text:museText(4000,'Prompt en texte brut'),group:{anyOf:[museId,{type:'null'}],description:'ID du groupe ou null'}};
const museLoreFields={category:museEnum(['world','characters','scenarios','other']),title:museText(100,'Titre'),details:museText(4000,'Idée')};
const museSheetFields={title:museText(80,'Nom du tableau'),rows:{type:'integer',minimum:1,maximum:100},cols:{type:'integer',minimum:1,maximum:20},cells:{type:'object',additionalProperties:{type:'string',maxLength:500}},headings:{type:'array',items:{type:'string'}},layout:{type:'object',description:'Layout existant retourné par get_sheet ; conserver les mises en forme'}};
const museTool=(name,description,props={},required=[],readOnly=false)=>({name,description,inputSchema:{type:'object',properties:props,required,additionalProperties:false},annotations:{readOnlyHint:readOnly,destructiveHint:!readOnly,idempotentHint:readOnly||name==='publish_report',openWorldHint:false}});
const museTools=[
  museTool('list_tasks','Lire les tâches et notes des deux collaborateurs avec leurs versions. Filtres facultatifs.',{space:museTaskFields.space,sector:museTaskFields.sector,owner:museTaskFields.owner,status:museTaskFields.status,priority:museTaskFields.priority},[],true),
  museTool('create_task','Ajouter une tâche ou une idée en vrac. Vérifier les doublons avant de créer.',{request_id:museRequestId,...museTaskFields},['request_id','title','sector']),
  museTool('update_task','Modifier uniquement les champs fournis sur une tâche existante. Utiliser sa version rev ; ne pas valider une tâche sans demande de Nico.',{id:museId,rev:museRev,...museTaskFields},['id','rev']),
  museTool('list_prompts','Lire les prompts et groupes de Nico et Ben avec la version du carnet.',{},[],true),
  museTool('create_prompt','Ajouter un prompt, isolé ou dans un groupe existant.',{request_id:museRequestId,rev:museRev,...musePromptFields},['request_id','rev','space','text']),
  museTool('update_prompt','Modifier le texte ou déplacer un prompt, en préservant les autres entrées.',{id:museId,rev:museRev,...musePromptFields},['id','rev']),
  museTool('create_prompt_group','Créer un groupe nommé contenant au moins un prompt.',{request_id:museRequestId,rev:museRev,space:musePromptFields.space,name:museText(80,'Nom du groupe'),texts:{type:'array',minItems:1,maxItems:30,items:museText(4000,'Prompt')}},['request_id','rev','space','name','texts']),
  museTool('rename_prompt_group','Renommer un groupe existant sans modifier ses prompts.',{id:museId,rev:museRev,name:museText(80,'Nom du groupe')},['id','rev','name']),
  museTool('list_lore','Lire les idées, rubriques, auteurs, notes et archives (la note propre est celle de Nico).',{state:museEnum(['active','archived']),category:museLoreFields.category},[],true),
  museTool('create_lore','Proposer une idée au nom de Nico. La note obligatoire de départ doit être celle expressément donnée par Nico ; ne pas l’inventer.',{request_id:museRequestId,...museLoreFields,rating:{type:'integer',minimum:1,maximum:5}},['request_id','category','title','rating']),
  museTool('update_lore','Modifier le titre, la rubrique ou le détail en conservant l’auteur et les votes. Pour une idée de Ben, agir uniquement sur instruction explicite de Nico.',{id:museId,rev:museRev,...museLoreFields},['id','rev']),
  museTool('list_sheets','Lister les tableurs liés à une tâche.',{task_id:museId},['task_id'],true),
  museTool('get_sheet','Lire le contenu et la mise en forme d’un tableur lié.',{task_id:museId,id:museId},['task_id','id'],true),
  museTool('create_sheet','Créer un tableur dans une tâche existante.',{task_id:museId,...museSheetFields},['task_id','title','rows','cols','cells','headings']),
  museTool('update_sheet','Modifier un tableur existant ; conserver la mise en forme en transmettant le layout complet relu et les autres cellules.',{task_id:museId,id:museId,rev:museRev,...museSheetFields},['task_id','id','rev']),
  museTool('list_patch_notes','Lire les titres et versions des patch notes publiées dans Atelier.',{},[],true),
  museTool('list_reports','Lister les journaux IA et rapports de Muse déjà publiés dans Actu IA.',{},[],true),
  museTool('publish_report','Publier un PDF de rapport IA de Muse dans Actu IA. Date de l’édition et contenu PDF encodé en base64 standard, sans préfixe data:. Maximum 10 Mio. Un PDF différent ne remplace jamais une édition existante.',{date:museDate,pdf_base64:{type:'string',maxLength:13981016,description:'Octets du PDF complet en base64'}},['date','pdf_base64'])
];
async function museRead(request,limit){
  if(!request.body||Number(request.headers.get('Content-Length'))>limit)throw museErr('Requête trop volumineuse ou vide.',413);
  const reader=request.body.getReader(), decoder=new TextDecoder();let size=0,raw='';
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw museErr('Requête trop volumineuse.',413);}raw+=decoder.decode(value,{stream:true});}
  try{return JSON.parse(raw+decoder.decode())}catch{throw museErr('JSON invalide.');}
}
async function museKeys(request,u,env){
  const owner=request.headers.get('oai-authenticated-user-id');
  if(!owner||request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase()!==museOwner)return json({error:'Réservé au propriétaire Nico.'},403);
  if(!env.DB)return json({error:'Service temporairement indisponible.'},503);
  try{
    if(request.method==='GET'){
      const {results}=await env.DB.prepare('SELECT id,label,created_at,last_used_at FROM muse_keys WHERE owner_id=? AND revoked_at IS NULL ORDER BY created_at DESC').bind(owner).all();
      return json({keys:results});
    }
    if(!['POST','DELETE'].includes(request.method))return json({error:'Action inconnue.'},405);
    if(request.headers.get('Origin')!==u.origin)return json({error:'Origine inattendue.'},403);
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return json({error:'JSON requis.'},415);
    const input=await museRead(request,1000);
    if(request.method==='DELETE'){
      if(!museID.test(input?.id??''))return json({error:'Clé invalide.'},400);
      const r=await env.DB.prepare('UPDATE muse_keys SET revoked_at=? WHERE id=? AND owner_id=? AND revoked_at IS NULL').bind(Date.now(),input.id,owner).run();
      return r.meta.changes?json({revoked:true}):json({error:'Clé introuvable.'},404);
    }
    if(typeof input?.label!=='string'||!input.label.trim()||input.label.length>60)return json({error:'Nom de clé invalide.'},400);
    const {results}=await env.DB.prepare('SELECT COUNT(*) AS n FROM muse_keys WHERE owner_id=? AND revoked_at IS NULL').bind(owner).all();
    if(results[0].n>=10)return json({error:'Révoque une clé avant d’en créer une autre.'},409);
    const key='ivalis_mcp_'+museHex(crypto.getRandomValues(new Uint8Array(32))),id=crypto.randomUUID();
    await env.DB.prepare('INSERT INTO muse_keys (id,owner_id,label,key_hash,created_at) VALUES (?,?,?,?,?)').bind(id,owner,input.label.trim(),await museHash(key),Date.now()).run();
    return json({id,key},201);
  }catch(e){return json({error:e.muse?e.message:'Service temporairement indisponible.'},e.muse?e.status:503);}
}
async function museStableId(grant,name,id){
  museAssert(typeof id==='string'&&/^[A-Za-z0-9_-]{8,80}$/.test(id),'request_id invalide.');
  const hash=await museHash(grant.id+':'+name+':'+id);
  return [hash.slice(0,8),hash.slice(8,12),'4'+hash.slice(13,16),'a'+hash.slice(17,20),hash.slice(20,32)].join('-');
}
function museValidate(input,def){
  museAssert(museObj(input)&&Object.keys(input).every(k=>Object.hasOwn(def.inputSchema.properties,k)),'Paramètre non autorisé.');
  for(const k of def.inputSchema.required)museAssert(Object.hasOwn(input,k),'Champ requis : '+k);
  // Route validators perform domain checks; low-level scalars are checked here.
  for(const [k,v] of Object.entries(input)){
    const p=def.inputSchema.properties[k];
    if(p.type==='string')museAssert(typeof v==='string'&&(!p.maxLength||v.length<=p.maxLength)&&(!p.pattern||new RegExp(p.pattern).test(v))&&(!p.enum||p.enum.includes(v)),'Champ invalide : '+k);
    if(p.type==='integer')museAssert(Number.isSafeInteger(v)&&v>=p.minimum&&(p.maximum===undefined||v<=p.maximum),'Champ invalide : '+k);
    if(p.type==='array')museAssert(Array.isArray(v)&&(!p.minItems||v.length>=p.minItems)&&(!p.maxItems||v.length<=p.maxItems),'Champ invalide : '+k);
    if(p.type==='object')museAssert(museObj(v),'Champ invalide : '+k);
    if(k==='group')museAssert(v===null||(typeof v==='string'&&museID.test(v)),'Groupe invalide.');
  }
}
function museJsonRequest(origin,path,grant,method='GET',body){
  const h=new Headers({'oai-authenticated-user-id':grant.owner_id,'oai-authenticated-user-email':museOwner});
  if(body!==undefined){h.set('Content-Type','application/json');h.set('Origin',origin);}
  return new Request(origin+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});
}
async function museInternal(env,origin,grant,path,method='GET',body,internal){
  const res=await atelierFetch(museJsonRequest(origin,path,grant,method,body),env,internal);
  const value=await res.json();
  if(!res.ok)throw museErr(value.error??'Opération impossible.',res.status);
  return value;
}
const musePick=(a,fields)=>Object.fromEntries(Object.keys(fields).filter(k=>Object.hasOwn(a,k)).map(k=>[k,a[k]]));
async function museCall(name,a,env,origin,grant){
  const read=(path)=>museInternal(env,origin,grant,path);
  const send=(path,method,body,internal)=>museInternal(env,origin,grant,path,method,body,internal);
  const filter=(rows,keys)=>rows.filter(row=>keys.every(k=>a[k]===undefined||a[k]===row[k]));
  if(name==='list_tasks')return filter(await read('/api/tasks'),['space','sector','owner','status','priority']);
  if(name==='create_task'){
    const id=await museStableId(grant,name,a.request_id);
    return send('/api/tasks','POST',{description:'',space:'core',owner:'none',priority:'normal',status:'todo',due:'',link:'',...musePick(a,museTaskFields)},{createId:id});
  }
  if(name==='update_task'){
    const old=(await read('/api/tasks')).find(t=>t.id===a.id);museAssert(old,'Tâche introuvable.',404);museAssert(old.rev===a.rev,'Tâche modifiée depuis la lecture.',409);
    const changes=musePick(a,museTaskFields);museAssert(Object.keys(changes).length,'Aucun champ à modifier.');
    return send('/api/tasks/'+a.id,'PUT',{...musePick(old,museTaskFields),...changes,rev:a.rev});
  }
  if(name==='list_prompts')return read('/api/prompts');
  if(['create_prompt','update_prompt','create_prompt_group','rename_prompt_group'].includes(name)){
    const notebook=await read('/api/prompts');museAssert(notebook.rev===a.rev,'Carnet modifié depuis la lecture.',409);
    let {groups,bubbles}=notebook;let id=a.id;
    if(name==='create_prompt'||name==='create_prompt_group'){
      id=await museStableId(grant,name,a.request_id);
      museAssert(!groups.some(g=>g.id===id)&&!bubbles.some(b=>b.id===id),'Référence déjà utilisée.',409);
    }
    if(name==='create_prompt')bubbles.push({id,space:a.space,text:a.text,group:a.group??null});
    if(name==='update_prompt'){
      const b=bubbles.find(b=>b.id===id);museAssert(b,'Prompt introuvable.',404);
      const changes=musePick(a,musePromptFields);museAssert(Object.keys(changes).length,'Aucun champ à modifier.');Object.assign(b,changes);
    }
    if(name==='create_prompt_group'){
      museAssert(a.texts.every(t=>typeof t==='string'&&t.trim()&&t.length<=4000),'Prompt invalide.');
      groups.push({id,space:a.space,name:a.name});
      for(let i=0;i<a.texts.length;i++)bubbles.push({id:await museStableId(grant,name+'-item-'+i,a.request_id),space:a.space,text:a.texts[i],group:id});
    }
    if(name==='rename_prompt_group'){const g=groups.find(g=>g.id===id);museAssert(g,'Groupe introuvable.',404);g.name=a.name;}
    const saved=await send('/api/prompts','PUT',{rev:a.rev,groups,bubbles});return {id,rev:saved.rev};
  }
  if(name==='list_lore'){
    const data=await read('/api/lore');return {author:data.author,ideas:filter(data.ideas,['state','category']).map(({edit_rev,...idea})=>({...idea,rev:edit_rev}))};
  }
  if(name==='create_lore'){
    const id=await museStableId(grant,name,a.request_id);
    return send('/api/lore','POST',{details:'',...musePick(a,museLoreFields),rating:a.rating},{createId:id});
  }
  if(name==='update_lore'){
    const db=env.DB;
    const {results}=await db.prepare("SELECT category,title,details,edit_rev FROM lore_ideas WHERE id=? AND state<>'deleted'").bind(a.id).all();
    museAssert(results.length,'Idée introuvable.',404);const old=results[0];museAssert(old.edit_rev===a.rev,'Idée modifiée depuis la lecture.',409);
    const patch=musePick(a,museLoreFields);museAssert(Object.keys(patch).length,'Aucun champ à modifier.');
    const next={...old,...patch};museAssert(loreCategories.includes(next.category)&&next.title.trim()&&next.title.length<=100&&next.details.length<=4000,'Idée invalide.');
    const r=await db.prepare("UPDATE lore_ideas SET category=?,title=?,details=?,edit_rev=edit_rev+1 WHERE id=? AND edit_rev=? AND state<>'deleted'").bind(next.category,next.title.trim(),next.details.trim(),a.id,a.rev).run();
    museAssert(r.meta.changes,'Idée modifiée depuis la lecture.',409);return {id:a.id,rev:a.rev+1};
  }
  if(name==='list_sheets')return read('/api/tasks/'+a.task_id+'/sheets');
  if(name==='get_sheet')return read('/api/tasks/'+a.task_id+'/sheets/'+a.id);
  if(name==='create_sheet')return send('/api/tasks/'+a.task_id+'/sheets','POST',musePick(a,museSheetFields));
  if(name==='update_sheet'){
    const path='/api/tasks/'+a.task_id+'/sheets/'+a.id, old=await read(path);museAssert(old.rev===a.rev,'Tableur modifié depuis la lecture.',409);
    const patch=musePick(a,museSheetFields);museAssert(Object.keys(patch).length,'Aucun champ à modifier.');
    return send(path,'PUT',{...musePick(old,museSheetFields),...patch,rev:a.rev});
  }
  if(name==='list_patch_notes')return recapPatches;
  if(name==='list_reports')return read('/api/news');
  if(name==='publish_report'){
    museAssert(validDate(a.date),'Date invalide.');
    museAssert(a.pdf_base64.length>0&&a.pdf_base64.length<=Math.ceil(pdfLimit/3)*4&&/^[A-Za-z0-9+/]+={0,2}$/.test(a.pdf_base64)&&a.pdf_base64.length%4===0,'PDF base64 invalide ou trop volumineux.');
    let bin;try{bin=atob(a.pdf_base64);}catch{throw museErr('PDF base64 invalide.');}
    museAssert(bin.length<=pdfLimit,'PDF trop volumineux.',413);
    const bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
    const path='/api/editorial/muse/'+a.date+'.pdf', url=new URL(origin+path);
    const response=await archiveRoute(new Request(url,{method:'PUT',headers:{'Content-Type':'application/pdf'},body:bytes}),url,env);
    const result=await response.json();museAssert(response.ok,result.error??'Publication impossible.',response.status);
    return {...result,source:'muse',url:origin+'/api/news/muse/'+a.date+'.pdf'};
  }
  throw museErr('Outil inconnu.');
}
async function museAuthenticate(request,env){
  if(request.headers.has('Origin')||request.headers.has('Sec-Fetch-Site'))throw museErr('Requête serveur uniquement.',403);
  const match=/^Bearer (.+)$/.exec(request.headers.get('Authorization')??'');
  if(!match||!museScheme.test(match[1]))throw museErr('Clé Ivalis requise.',401);
  const {results}=await env.DB.prepare('SELECT id,owner_id FROM muse_keys WHERE key_hash=? AND revoked_at IS NULL').bind(await museHash(match[1])).all();
  if(!results.length)throw museErr('Clé Ivalis invalide ou révoquée.',401);
  return results[0];
}
async function museReportUpload(request,u,env,date){
  if(request.method!=='PUT')return json({error:'PUT requis.'},405);
  if(!validDate(date))return json({error:'Date invalide.'},400);
  try{
    const grant=await museAuthenticate(request,env);
    await env.DB.prepare('UPDATE muse_keys SET last_used_at=? WHERE id=? AND revoked_at IS NULL').bind(Date.now(),grant.id).run();
    const url=new URL('/api/editorial/muse/'+date+'.pdf',u.origin);
    return archiveRoute(new Request(url,{method:'PUT',headers:{'Content-Type':request.headers.get('Content-Type')??'',...(request.headers.get('Content-Length')?{'Content-Length':request.headers.get('Content-Length')}:{})},body:request.body,duplex:'half'}),url,env);
  }catch(e){return json({error:e.muse?e.message:'Service Ivalis temporairement indisponible.'},e.muse?e.status:503);}
}
async function museMCP(request,u,env){
  if(request.method!=='POST')return json({error:'POST requis.'},405);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return json({error:'JSON requis.'},415);
  try{
    const grant=await museAuthenticate(request,env);let msg;
    try{msg=await museRead(request,Math.ceil(pdfLimit/3)*4+65536);}catch(e){return json({error:e.message},e.status);}
    const ok=result=>json({jsonrpc:'2.0',id:msg?.id??null,result}),fail=(code,message)=>json({jsonrpc:'2.0',id:msg?.id??null,error:{code,message}});
    if(!museObj(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string'||(msg.id!==undefined&&msg.id!==null&&!['string','number'].includes(typeof msg.id)))return fail(-32600,'Requête invalide.');
    if(msg.id===undefined)return new Response(null,{status:202,headers});
    await env.DB.prepare('UPDATE muse_keys SET last_used_at=? WHERE id=? AND revoked_at IS NULL').bind(Date.now(),grant.id).run();
    const versions=['2026-07-28','2025-11-25','2025-06-18','2025-03-26'];
    const serverInfo={name:'ivalis-atelier-muse',version:'1.0.0'},capabilities={tools:{}};
    if(msg.method==='initialize')return ok({protocolVersion:versions.includes(msg.params?.protocolVersion)?msg.params.protocolVersion:'2025-11-25',serverInfo,capabilities});
    if(msg.method==='server/discover')return ok({supportedVersions:versions,serverInfo,capabilities});
    if(msg.method==='ping')return ok({});
    if(msg.method==='tools/list')return ok({tools:museTools});
    if(msg.method!=='tools/call')return fail(-32601,'Méthode inconnue.');
    const def=museTools.find(t=>t.name===msg.params?.name);if(!def)return fail(-32602,'Outil inconnu.');
    try{
      const a=msg.params.arguments??{};museValidate(a,def);
      const result=await museCall(def.name,a,env,u.origin,grant);
      return ok({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:museObj(result)?result:{items:result}});
    }catch(e){return ok({isError:true,content:[{type:'text',text:e.muse?e.message:'Opération non confirmée. Relis avant de réessayer.'}]});}
  }catch(e){return json({error:e.muse?e.message:'Service Ivalis temporairement indisponible.'},e.muse?e.status:503);}
}
