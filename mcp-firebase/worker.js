import {authenticate,wrapCredential} from './firestore.js';
import {createAPI} from '../firebase-web/api.js';
import {museTools,museRead,museValidate,museStableId,museErr,museAssert,museObj,museTaskFields,musePromptFields,museLoreFields,museSheetFields} from './tools.js';
import {publishPDF,pdfBytes,requestPDF,reportMeta,validDate} from './reports.js';
import {publishArchitecture,readGraphBody} from '../firebase-web/architecture-core.js';
const headers={'Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
const json=(v,status=200)=>Response.json(v,{status,headers});
const pick=(a,fields)=>Object.fromEntries(Object.keys(fields).filter(k=>Object.hasOwn(a,k)).map(k=>[k,a[k]]));
const serverInfo={name:'ivalis-atelier-muse',version:'2.3.0'},capabilities={tools:{}};
const versions=['2026-07-28','2025-11-25','2025-06-18','2025-03-26'];
const filter=(rows,a,keys)=>rows.filter(row=>keys.every(k=>a[k]===undefined||a[k]===row[k]));
export async function callTool(name,a,agent){
 const {store,uid}=agent,grant={id:uid};
 const api=async(path,method='GET',body,id)=>{const reader=createAPI(store,{role:'nico',uid,release:async()=>'',...(id?{newId:()=>id}:{})});const r=await reader(path,{method,...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await r.json();if(!r.ok)throw museErr(value.error,r.status);return value;};
 const stable=async(name,id)=>museStableId(grant,name,id);
 if(name==='list_tasks')return filter(await api('/api/tasks'),a,['space','sector','owner','status','priority']);
 if(name==='create_task'){const id=await stable(name,a.request_id);return api('/api/tasks','POST',{description:'',space:'core',owner:'none',priority:'normal',status:'todo',due:'',link:'',...pick(a,museTaskFields)},id);}
 if(name==='update_task'){const old=await store.get('tasks',a.id);museAssert(old&&!old.deleted_at,'Tâche introuvable.',404);museAssert(old.rev===a.rev,'Tâche modifiée depuis la lecture.',409);const p=pick(a,museTaskFields);museAssert(Object.keys(p).length,'Aucun champ à modifier.');return api('/api/tasks/'+a.id,'PUT',{...pick(old,museTaskFields),...p,rev:a.rev});}
 if(name==='list_prompts')return api('/api/prompts');
 if(['create_prompt','update_prompt','create_prompt_group','rename_prompt_group'].includes(name)){const book=await api('/api/prompts');museAssert(book.rev===a.rev,'Carnet modifié depuis la lecture.',409);const {groups,bubbles}=book;let id=a.id;
  if(name==='create_prompt'||name==='create_prompt_group'){id=await stable(name,a.request_id);museAssert(!groups.some(g=>g.id===id)&&!bubbles.some(b=>b.id===id),'Référence déjà utilisée.',409);}
  if(name==='create_prompt')bubbles.push({id,space:a.space,text:a.text,group:a.group??null});
  if(name==='update_prompt'){const x=bubbles.find(b=>b.id===id);museAssert(x,'Prompt introuvable.',404);const p=pick(a,musePromptFields);museAssert(Object.keys(p).length,'Aucun champ à modifier.');Object.assign(x,p);}
  if(name==='create_prompt_group'){museAssert(a.texts.every(t=>typeof t==='string'&&t.trim()&&t.length<=4000),'Prompt invalide.');groups.push({id,space:a.space,name:a.name});for(let i=0;i<a.texts.length;i++)bubbles.push({id:await stable(name+'-item-'+i,a.request_id),space:a.space,text:a.texts[i],group:id});}
  if(name==='rename_prompt_group'){const g=groups.find(g=>g.id===id);museAssert(g,'Groupe introuvable.',404);g.name=a.name;}
  const saved=await api('/api/prompts','PUT',{rev:a.rev,groups,bubbles});return {id,rev:saved.rev};
 }
 if(name==='list_lore'){const d=await api('/api/lore');return {author:d.author,ideas:filter(d.ideas,a,['state','category']).map(({edit_rev,...x})=>({...x,rev:edit_rev}))};}
 if(name==='create_lore'){const id=await stable(name,a.request_id);return api('/api/lore','POST',{details:'',...pick(a,museLoreFields),rating:a.rating},id);}
 if(name==='update_lore')return store.transaction(async tr=>{const old=await tr.get('lore_ideas',a.id);museAssert(old&&old.state!=='deleted','Idée introuvable.',404);museAssert(old.edit_rev===a.rev,'Idée modifiée depuis la lecture.',409);const p=pick(a,museLoreFields);museAssert(Object.keys(p).length,'Aucun champ à modifier.');const next={...old,...p,edit_rev:old.edit_rev+1};museAssert(['world','characters','monsters','scenarios','other'].includes(next.category)&&next.title.trim()&&next.title.length<=100&&next.details.length<=4000,'Idée invalide.');tr.set('lore_ideas',a.id,{...next,title:next.title.trim(),details:next.details.trim()});return{id:a.id,rev:next.edit_rev};});
 if(name==='list_sheets')return api('/api/tasks/'+a.task_id+'/sheets');
 if(name==='get_sheet')return api('/api/tasks/'+a.task_id+'/sheets/'+a.id);
 if(name==='create_sheet')return api('/api/tasks/'+a.task_id+'/sheets','POST',pick(a,museSheetFields));
 if(name==='update_sheet'){const p='/api/tasks/'+a.task_id+'/sheets/'+a.id,old=await api(p);museAssert(old.rev===a.rev,'Tableur modifié depuis la lecture.',409);const change=pick(a,museSheetFields);museAssert(Object.keys(change).length,'Aucun champ à modifier.');return api(p,'PUT',{...pick(old,museSheetFields),...change,rev:a.rev});}
 if(name==='list_patch_notes')return (await store.list('patch_notes')).map(({version,date,title})=>({version,date,title})).sort((a,b)=>a.version-b.version);
 if(name==='publish_patch_note'){
  museAssert(agent.scope==='muse','Clé Muse requise.',403);
  const {version,date}=a;
  museAssert(Number.isSafeInteger(version)&&version>=572&&version<=999999999,'Version invalide.');
  museAssert(typeof date==='string'&&validDate(date),'Date invalide.');
  const validText=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
  museAssert(validText(a.title,120)&&Array.isArray(a.changes)&&a.changes.length>=1&&a.changes.length<=20&&a.changes.every(v=>validText(v,1000)),'Titre ou changements invalides.');
  const note={version,date,title:a.title.trim(),changes:a.changes.map(v=>v.trim())},id=String(version);
  const same=old=>old&&old.version===version&&old.date===date&&old.title===note.title&&JSON.stringify(old.changes)===JSON.stringify(note.changes);
  const result=created=>({version,date,title:note.title,created});
  const old=await store.get('patch_notes',id);
  if(old){museAssert(same(old),'Cette version existe déjà. Aucun écrasement.',409);return result(false);}
  try{await store.create('patch_notes',id,note);}catch(e){const current=await store.get('patch_notes',id);if(current){museAssert(same(current),'Cette version existe déjà. Aucun écrasement.',409);return result(false);}throw e;}
  const saved=await store.get('patch_notes',id);museAssert(same(saved),'Publication non confirmée. Relis avant de réessayer.',503);
  return result(true);
 }
 if(['create_question_group','list_question_groups','get_question_group'].includes(name)){
  // Questions belong to the real Firebase account of Nico, linked to the key by the site, never to the technical account.
  const owner=agent.ownerUid;museAssert(agent.scope==='muse','Clé Muse requise.',403);
  museAssert(typeof owner==='string'&&owner,'Cette clé n’est pas encore reliée au compte de Nico : Nico doit ouvrir une fois l’Atelier avec son compte Google, puis réessayer.',403);
  const mine=x=>x&&x.owner_id===owner&&x.owner_role==='nico';
  const view=x=>{const answered=JSON.parse(x.answers).filter(v=>v.trim()).length;return {id:x.id,title:x.title,status:x.completed_at?'completed':answered?'in_progress':'pending',count:JSON.parse(x.questions).length,answered,created_at:x.created_at,completed_at:x.completed_at};};
  if(name==='list_question_groups')return filter((await store.list('question_groups',['owner_id','==',owner])).filter(mine).map(view),a,['status']).sort((x,y)=>y.created_at-x.created_at);
  if(name==='get_question_group'){let x;try{x=await store.get('question_groups',a.id);}catch(e){if(e.status!==403&&e.code!=='permission-denied')throw e;}museAssert(mine(x),'Groupe introuvable.',404);const answers=JSON.parse(x.answers);return {...view(x),questions:JSON.parse(x.questions).map((question,i)=>({question,...(x.completed_at?{answer:answers[i]}:{})}))};}
  const validText=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
  museAssert(validText(a.title,80)&&a.questions.length>=1&&a.questions.length<=30&&a.questions.every(q=>validText(q,2000)),'Indique un titre et 1 à 30 questions de 2 000 caractères maximum.');
  const id=await stable(name,a.request_id),title=a.title.trim(),questions=JSON.stringify(a.questions.map(q=>q.trim()));
  museAssert(questions.length<=65000,'Questions trop longues.');
  const row={id,owner_id:owner,owner_role:'nico',title,questions,answers:JSON.stringify(a.questions.map(()=>'')),created_at:Date.now(),completed_at:null,rev:1};
  // An existing document is refused by the rules, so a retry reads it back instead of writing twice.
  try{await store.create('question_groups',id,row);return {...view(row),created:true};}
  catch(e){let old;try{old=await store.get('question_groups',id);}catch{throw e;}if(!old)throw e;
   museAssert(mine(old)&&old.title===title&&old.questions===questions,'Cette référence request_id sert déjà à un autre groupe.',409);return {...view(old),created:false};}
 }
 if(name==='get_architecture'||name==='publish_architecture'){museAssert(agent.scope==='muse','Clé Muse requise.',403);if(name==='get_architecture')return await store.get('architecture','current')??{published:false};return publishArchitecture(store,new TextEncoder().encode(JSON.stringify(a.graph)),a.commit??'');}
 if(name==='list_reports')return api('/api/news');
 if(name==='publish_report')return publishPDF(store,'muse',a.date,pdfBytes(a.pdf_base64),uid);
 throw museErr('Outil inconnu.');
}
export function makeHandler({authorize=authenticate,wrap=wrapCredential}={}){return async (request,env)=>{
 const url=new URL(request.url),path=url.pathname;
 if(path==='/api/wrap'){const origin=request.headers.get('Origin');const cors=origin==='https://listang64.github.io'?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'}:{};if(origin&&!cors['Access-Control-Allow-Origin'])return json({error:'Origine inattendue.'},403);if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});if(request.method!=='POST')return json({error:'POST requis.'},405);try{return Response.json(await wrap(request,env),{headers:{...headers,...cors}});}catch(e){return Response.json({error:e.public?e.message:'Encapsulation impossible.'},{status:e.status??503,headers:{...headers,...cors}});}}
 if(path==='/health'&&request.method==='GET')return json({service:'ivalis-atelier-mcp',status:'ok',version:serverInfo.version});
 const mcp=path==='/api/mcp'||path==='/mcp';const report=path.match(/^\/api\/reports\/(journal|muse)\/(\d{4}-\d{2}-\d{2})\.pdf$/);const architecture=path==='/api/architecture';if(!mcp&&!report&&!architecture)return json({error:'Introuvable.'},404);
 if(request.headers.has('Origin')||request.headers.has('Sec-Fetch-Site'))return json({error:'Requête serveur uniquement.'},403);
 try{const agent=await authorize(request,env);if(architecture){if(agent.scope!=='muse')return json({error:'Clé Muse requise.'},403);if(request.method==='GET')return json(await agent.store.get('architecture','current'));if(request.method!=='PUT')return json({error:'GET ou PUT requis.'},405);const result=await publishArchitecture(agent.store,await readGraphBody(request),url.searchParams.get('commit')??'');return json(result,result.created?201:200);}if(mcp){if(agent.scope!=='muse')return json({error:'Clé Muse requise.'},403);if(request.method!=='POST')return json({error:'POST requis.'},405);if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return json({error:'JSON requis.'},415);const msg=await museRead(request,Math.ceil(10*1024*1024/3)*4+65536);const ok=result=>json({jsonrpc:'2.0',id:msg?.id??null,result}),fail=(code,message)=>json({jsonrpc:'2.0',id:msg?.id??null,error:{code,message}});if(!museObj(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')return fail(-32600,'Requête invalide.');if(msg.id===undefined)return new Response(null,{status:202});if(msg.method==='initialize')return ok({protocolVersion:versions.includes(msg.params?.protocolVersion)?msg.params.protocolVersion:'2025-11-25',serverInfo,capabilities});if(msg.method==='server/discover')return ok({supportedVersions:versions,serverInfo,capabilities});if(msg.method==='ping')return ok({});if(msg.method==='tools/list')return ok({tools:museTools});if(msg.method!=='tools/call')return fail(-32601,'Méthode inconnue.');const def=museTools.find(t=>t.name===msg.params?.name);if(!def)return fail(-32602,'Outil inconnu.');try{const a=msg.params.arguments??{};museValidate(a,def);const result=await callTool(def.name,a,agent);return ok({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:museObj(result)?result:{items:result}});}catch(e){return ok({isError:true,content:[{type:'text',text:e.muse||e.public?e.message:'Opération non confirmée. Relis avant de réessayer.'}]});}}
  const [,source,date]=report;if(!validDate(date))return json({error:'Date invalide.'},400);if(agent.scope!==source)return json({error:'Cette clé ne peut pas publier cette catégorie de rapport.'},403);if(request.method==='GET')return json(await reportMeta(agent.store,source,date));if(request.method!=='PUT')return json({error:'GET ou PUT requis.'},405);const result=await publishPDF(agent.store,source,date,await requestPDF(request),agent.uid);return json(result,result.created?201:200);
 }catch(e){return json({error:e.public||e.muse?e.message:'Service Ivalis temporairement indisponible.'},e.status??503);}
};}
export default {fetch:makeHandler()};
