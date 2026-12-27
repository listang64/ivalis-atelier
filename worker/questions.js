// The notebook is shared, but each conversation's questions belong to its signed-in account.
const qColumns='id,title,questions,answers,rev,created_at,completed_at';
const qSelect='SELECT '+qColumns+' FROM question_groups WHERE owner_id=?';
const qConflict='Ce groupe a changé sur un autre appareil. Copie tes réponses avant de le rouvrir.';
const qDecode=row=>({...row,questions:JSON.parse(row.questions),answers:JSON.parse(row.answers)});
function qSummary(row){
  const {id,title,rev,created_at,completed_at,questions,answers}=row;
  return {id,title,rev,created_at,completed_at,count:questions.length,answered:answers.filter(a=>a.trim()).length};
}
async function questionList(db,user){
  const {results}=await db.prepare(qSelect+' ORDER BY completed_at IS NOT NULL, created_at DESC, id').bind(user).all();
  return results.map(r=>qSummary(qDecode(r)));
}
async function questionById(db,user,id){
  const {results}=await db.prepare(qSelect+' AND id=?').bind(user,id).all();
  return results.length?qDecode(results[0]):null;
}
async function addQuestions(db,user,data){
  if(typeof data?.title!=='string'||!data.title.trim()||data.title.length>80||!Array.isArray(data.questions)
     ||!data.questions.length||data.questions.length>30||data.questions.some(q=>typeof q!=='string'||!q.trim()||q.length>2000))
    return json({error:'Indique un titre et 1 à 30 questions de 2 000 caractères maximum chacune.'},400);
  const title=data.title.trim(),questions=JSON.stringify(data.questions.map(q=>q.trim()));
  const result=await db.prepare('INSERT OR IGNORE INTO question_groups(id,owner_id,title,questions,answers,created_at) VALUES(?,?,?,?,?,?)')
    .bind(crypto.randomUUID(),user,title,questions,JSON.stringify(data.questions.map(()=>'')),Date.now()).run();
  const {results}=await db.prepare(qSelect+' AND title=? AND questions=? AND completed_at IS NULL').bind(user,title,questions).all();
  if(!results.length)return json({error:qConflict},409);
  return json(qSummary(qDecode(results[0])),result.meta.changes?201:200);
}
async function questionAPI(request,u,env,id){
  const user=request.headers.get('oai-authenticated-user-id'),db=env.DB;
  if(!user)return json({error:'Connexion requise.'},401);
  const method=request.method;
  try{
    if(method==='GET'){
      if(!id)return json(await questionList(db,user));
      const group=await questionById(db,user,id);
      return group?json(group):json({error:'Groupe introuvable.'},404);
    }
    if(!id?method!=='POST':!['PUT','DELETE'].includes(method))return json({error:'Action inconnue.'},405);
    if(request.headers.get('Origin')!==u.origin)return json({error:'Origine inattendue.'},403);
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return json({error:'Format inattendu.'},415);
    const raw=await sheetRead(request);
    if(raw===null)return json({error:'Contenu trop volumineux.'},413);
    let data;try{data=JSON.parse(raw);}catch{return json({error:'Format invalide.'},400);}
    if(!id)return await addQuestions(db,user,data);
    const group=await questionById(db,user,id);
    if(!group)return json({error:'Groupe introuvable.'},404);
    if(data?.rev!==group.rev)return json({error:qConflict},409);
    if(method==='DELETE'){
      if(!group.completed_at)return json({error:'Valide les réponses avant de supprimer ce groupe.'},409);
      const r=await db.prepare('DELETE FROM question_groups WHERE owner_id=? AND id=? AND rev=? AND completed_at IS NOT NULL')
        .bind(user,id,group.rev).run();
      return r.meta.changes?json({deleted:true}):json({error:qConflict},409);
    }
    const {answers,complete}=data;
    if(group.completed_at)return json({error:qConflict},409);
    if(typeof complete!=='boolean'||!Array.isArray(answers)||answers.length!==group.questions.length
      ||answers.some(a=>typeof a!=='string'||a.length>6000||(complete&&!a.trim())))
      return json({error:'Réponds à chaque question avant de valider (6 000 caractères maximum par réponse).'},400);
    const completed_at=complete?Date.now():null;
    const r=await db.prepare('UPDATE question_groups SET answers=?, completed_at=?, rev=rev+1 WHERE owner_id=? AND id=? AND rev=? AND completed_at IS NULL')
      .bind(JSON.stringify(answers),completed_at,user,id,group.rev).run();
    return r.meta.changes?json({...group,answers,completed_at,rev:group.rev+1}):json({error:qConflict},409);
  }catch{return json({error:'Les questions sont momentanément indisponibles.'},503);}
}

// Sites authenticates the MCP caller. The assistant can post and read, never answer or delete.
const qTools=[
  {name:'ivalis_poser_questions',description:'Créer un groupe de questions en attente dans Ivalis Atelier, onglet Prompts. Un envoi identique en attente réutilise le groupe.',
    inputSchema:{type:'object',properties:{title:{type:'string',minLength:1,maxLength:80},questions:{type:'array',minItems:1,maxItems:30,items:{type:'string',minLength:1,maxLength:2000}}},required:['title','questions'],additionalProperties:false}},
  {name:'ivalis_lister_questions',description:'Lister mes groupes de questions et leur progression dans Ivalis Atelier.',
    inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true}},
  {name:'ivalis_lire_reponses',description:'Lire les questions et les réponses validées d’un groupe de mon compte Ivalis Atelier.',
    inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false},annotations:{readOnlyHint:true}}
];
async function questionMCP(request,env){
  if(request.method!=='POST')return new Response(null,{status:405});
  const origin=request.headers.get('Origin');
  if(origin&&origin!==new URL(request.url).origin)return json({error:'Origine inattendue.'},403);
  const msg=await request.json().catch(()=>null);
  const rpc={jsonrpc:'2.0',id:msg?.id??null};
  const fail=(code,message)=>json({...rpc,error:{code,message}});
  const ok=result=>json({...rpc,result});
  if(!msg||msg.jsonrpc!=='2.0')return fail(-32600,'Invalid request');
  const capabilities={tools:{}};
  if(msg.method==='server/discover')return ok({supportedVersions:['2026-07-28'],capabilities});
  if(msg.method==='initialize')return ok({protocolVersion:msg.params?.protocolVersion||'2026-07-28',capabilities,serverInfo:{name:'ivalis-atelier',version:'1.0.0'}});
  if(msg.method==='notifications/initialized')return new Response(null,{status:202});
  if(msg.method==='tools/list')return ok({tools:qTools});
  if(msg.method!=='tools/call')return fail(-32601,'Method not found');
  const user=request.headers.get('oai-authenticated-user-id');
  if(!user)return json({error:'Connexion requise.'},401);
  const {name,arguments:args}=msg.params||{};
  const reply=(value,isError=false)=>ok({content:[{type:'text',text:JSON.stringify(value)}],isError});
  try{
    if(name==='ivalis_lister_questions')return reply(await questionList(env.DB,user));
    if(name==='ivalis_poser_questions'){
      const res=await addQuestions(env.DB,user,args);
      return reply(await res.json(),!res.ok);
    }
    if(name==='ivalis_lire_reponses'){
      const group=typeof args?.id==='string'&&await questionById(env.DB,user,args.id);
      if(!group)return reply({error:'Groupe introuvable.'},true);
      return reply(group.completed_at?group:{...qSummary(group),questions:group.questions});
    }
    return fail(-32602,'Unknown tool');
  }catch{return reply({error:'Service momentanément indisponible.'},true);}
}
