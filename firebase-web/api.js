import {loreRaceProfile} from './lore-prompt.js';
import {collectLoreReview,pendingLoreReview,unreadLoreIdea,loreDetailsFit,loreStorageError} from './lore-review.js';
import {capitalizeLoreTitle,sameLoreGroup,loreParentMap,isLoreNucleus,loreBranch,loreBranchSnapshot} from './lore-types.js';
import {payload,notePayload,promptPayload,parseSheet} from './validators.js';
const uuid=()=>crypto.randomUUID();
const bad=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const conflict=()=>bad('Ce contenu a changé depuis son ouverture. Rien n’a été écrasé.',409);
const notFound=()=>bad('Contenu introuvable.',404);
const json=(body,status=200)=>Response.json(body,{status});
const decode=x=>typeof x==='string'?JSON.parse(x):x;
const active=row=>row&&!row.deleted_at;
const roles={nico:'Nico',ben:'Ben'};
const sheetMeta=s=>({id:s.id,title:s.title,rows:s.row_count,cols:s.col_count,rev:s.rev,updated_at:s.updated_at});
const sheetFull=s=>({...sheetMeta(s),cells:decode(s.cells),headings:decode(s.headings),layout:decode(s.layout)});
const promptLimit=700000;
const allowedUUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const score=n=>Number.isInteger(n)&&n>=1&&n<=5;
const otherRole=r=>r==='nico'?'ben':'nico';
export function createAPI(store,{role,uid,release,now=()=>Date.now(),newId=uuid,includeComments=true}={}){
 if(!roles[role]||!uid)throw new Error('Authentification requise.');
 // Until the rules know the group names, the map does without them (null).
 let namesRefused=!includeComments;
 const loadGroupNames=async()=>{if(namesRefused)return null;try{return await store.list('lore_group_names');}catch(e){if(e.code!=='permission-denied')throw e;namesRefused=true;return null;}};
 const call=async(path,method='GET',input={})=>{
  const t=now();
  const get=(c,i)=>store.get(c,i),list=(c,where)=>store.list(c,where),tx=fn=>store.transaction(fn);
  const next=async(tr)=>{const a=await tr.get('counters','recap');return {seq:(a?.seq??1000000)+1,old:a};};
  const event=(tr,collection,counter,id)=>tr.set(collection,String(counter.seq),{seq:counter.seq,task_id:id,actor_id:uid,actor_role:role,created_at:t});
  const counterWrite=(tr,c)=>tr.set('counters','recap',{seq:c.seq});
  if(path==='/api/version'&&method==='GET')return json({release:await release()});
  if(path==='/api/muse/keys')return json({error:'Le serveur MCP nécessite un hébergement serveur indépendant.'},403);
  if(path==='/api/tasks'&&method==='GET'){
   const [tasks,sheets]=await Promise.all([list('tasks'),list('task_sheets')]);const withSheet=new Set(sheets.filter(active).map(s=>s.task_id));
   return json(tasks.filter(active).map(x=>({...x,status:x.status==='blocked'?'doing':x.status,has_sheets:withSheet.has(x.id)?1:0})).sort((a,b)=>b.updated_at-a.updated_at));
  }
  if(path==='/api/tasks'&&method==='POST'){
   const p=payload(input);if(!p)bad('Vérifie les champs de la tâche.');const id=newId();
   return tx(async tr=>{if(await tr.get('tasks',id))bad('Cette référence de création est déjà utilisée.',409);const c=await next(tr);const row={...p,id,space:p.space??'core',note_red:p.note_red===undefined?'[]':p.note_red,updated_at:t,validated_at:p.status==='done'?t:null,deleted_at:null,rev:1};
    counterWrite(tr,c);tr.set('tasks',id,row);event(tr,'task_additions',c,id);if(p.status==='done')event(tr,'task_validations',c,id);return json({id},201);});
  }
  const sheetPath=path.match(/^\/api\/tasks\/([^/]+)\/sheets(?:\/([^/]+))?$/);
  if(sheetPath){const [,parent,id]=sheetPath;if(!allowedUUID.test(parent)||id&&!allowedUUID.test(id))notFound();
   if(method==='GET'){if(!active(await get('tasks',parent)))notFound();if(!id)return json((await list('task_sheets',['task_id','==',parent])).filter(active).map(sheetMeta).sort((a,b)=>b.updated_at-a.updated_at));const s=await get('task_sheets',id);if(!active(s)||s.task_id!==parent)notFound();return json(sheetFull(s));}
   if(method==='POST'&&!id){const p=parseSheet(input);if(!p)bad('Vérifie les champs du tableur.');if((await list('task_sheets',['task_id','==',parent])).filter(active).length>=20)bad('Limite de 20 tableurs.',409);const newSheet=newId();return tx(async tr=>{if(!active(await tr.get('tasks',parent)))notFound();const row={id:newSheet,task_id:parent,title:p.title,row_count:p.rows,col_count:p.cols,cells:JSON.stringify(p.cells),headings:JSON.stringify(p.headings),layout:JSON.stringify(p.layout),rev:1,updated_at:t,deleted_at:null};tr.set('task_sheets',newSheet,row);return json(sheetFull(row),201);});}
   if(id&&['PUT','DELETE'].includes(method))return tx(async tr=>{const task=await tr.get('tasks',parent),r=await tr.get('task_sheets',id);if(!active(task)||!active(r)||r.task_id!==parent)notFound();if(input.rev!==r.rev)conflict();if(method==='DELETE'){tr.set('task_sheets',id,{...r,deleted_at:t,rev:r.rev+1});return json({deleted:true});}const p=parseSheet(input);if(!p)bad('Vérifie les champs du tableur.');if(input.layout===undefined&&Object.keys(decode(r.layout??'{}')).length&&JSON.stringify(decode(r.layout))!==JSON.stringify({merges:[],widths:{},heights:{}}))conflict();const row={...r,title:p.title,row_count:p.rows,col_count:p.cols,cells:JSON.stringify(p.cells),headings:JSON.stringify(p.headings),layout:JSON.stringify(p.layout),rev:r.rev+1,updated_at:t};tr.set('task_sheets',id,row);return json(sheetFull(row));});
   bad('Action inconnue.',405);
  }
  const taskPath=path.match(/^\/api\/tasks\/([^/]+)$/);
  if(taskPath&&['PUT','PATCH','DELETE'].includes(method)){const id=taskPath[1];if(!allowedUUID.test(id))notFound();return tx(async tr=>{const row=await tr.get('tasks',id);if(!active(row))notFound();if(input.rev!==row.rev)conflict();let updated={...row,rev:row.rev+1};if(method==='DELETE'){updated.deleted_at=t;tr.set('tasks',id,updated);return json({id,deleted:true});}if(method==='PATCH'){const p=notePayload(input);if(!p)bad('Vérifie le texte de la note.');updated={...updated,...p,note_red:JSON.stringify(p.note_red),updated_at:t};tr.set('tasks',id,updated);return json({id});}const p=payload(input);if(!p)bad('Vérifie les champs de la tâche.');const valid=p.status==='done'&&row.status!=='done';const c=valid?await next(tr):null;updated={...updated,...p,space:p.space??row.space,note_red:p.note_red!==undefined?p.note_red:row.description===p.description?row.note_red:'[]',updated_at:t,validated_at:p.status!=='done'?null:valid?t:row.validated_at};if(c){counterWrite(tr,c);event(tr,'task_validations',c,id);}tr.set('tasks',id,updated);return json({id});});}
  if(path==='/api/prompts'){
   if(method==='GET'){const row=await get('prompt_notebook','1');if(!row)notFound();return json({rev:row.rev,...decode(row.contents)});}
   if(method==='PUT'){const p=promptPayload(input);if(!p||new TextEncoder().encode(JSON.stringify(p)).length>promptLimit)bad('Vérifie le contenu du carnet.');return tx(async tr=>{const row=await tr.get('prompt_notebook','1');if(!row||row.rev!==input.rev)conflict();tr.set('prompt_notebook','1',{...row,rev:row.rev+1,contents:JSON.stringify(p)});return json({rev:row.rev+1,...p});});}
  }
  if(path==='/api/task-recap'){
   if(method==='GET'){const [tasks,additions,validations,seen,patches]=await Promise.all([list('tasks'),list('task_additions'),list('task_validations'),get('task_recap_seen',role),list('patch_notes')]);const map=new Map(tasks.filter(active).map(x=>[x.id,x])),latest=new Map();for(const v of validations)latest.set(v.task_id,Math.max(latest.get(v.task_id)??0,v.seq));
    const projection=({seq,created_at,task_id})=>{const x=map.get(task_id);return {seq,created_at,title:x.title,sector:x.sector,space:x.space};};
    const a=additions.filter(x=>x.actor_role!==role&&x.seq>(seen?.through_seq??0)&&map.has(x.task_id)).sort((a,b)=>a.seq-b.seq),v=validations.filter(x=>x.actor_role!==role&&x.seq>(seen?.through_validation_seq??0)&&map.get(x.task_id)?.status==='done'&&latest.get(x.task_id)===x.seq).sort((a,b)=>a.seq-b.seq),p=patches.filter(x=>x.version>(seen?.through_patch_version??609)).sort((a,b)=>a.version-b.version);
    const items=a.slice(0,150).map(projection),validated=v.slice(0,150).map(projection),unseen=p.slice(0,150).map(({version,date,title})=>({version,date,title}));return json({through:items.at(-1)?.seq??0,validationThrough:validated.at(-1)?.seq??0,patchThrough:unseen.at(-1)?.version??0,items:items.reverse(),validated:validated.reverse(),patches:unseen.reverse(),more:[a,v,p].some(x=>x.length>150)});}
   if(method==='POST'){const {through=0,validationThrough=0,patchThrough=0}=input;if(![through,validationThrough,patchThrough].every(x=>Number.isSafeInteger(x)&&x>=0)||!(through||validationThrough||patchThrough))bad('Repère invalide.');return tx(async tr=>{const row=await tr.get('task_recap_seen',role);if(!row)notFound();tr.set('task_recap_seen',role,{...row,through_seq:Math.max(row.through_seq,through),through_validation_seq:Math.max(row.through_validation_seq,validationThrough),through_patch_version:Math.max(row.through_patch_version,patchThrough||609)});return json({seen:true});});}
  }
  const racePath=path.match(/^\/api\/lore-races\/([a-z_]+)$/);
  if(racePath){
   if(!includeComments)notFound();const id=racePath[1],base=loreRaceProfile(id);if(!base)notFound();
   if(method==='GET'){const row=await get('lore_race_profiles',id);return json({id,description:row?.description??base.description,rev:row?.rev??0});}
   if(method==='PUT'){const {description,rev}=input;if(typeof description!=='string'||description.length>50000||!Number.isSafeInteger(rev)||rev<0)bad('Vérifie le descriptif.');return tx(async tr=>{const old=await tr.get('lore_race_profiles',id);if((old?.rev??0)!==rev)conflict();const next={id,description,rev:rev+1,updated_at:t,updated_by:role};tr.set('lore_race_profiles',id,next);return json({id,description,rev:next.rev});});}
  }
  // The name given to a closed group of the map, shared by both members.
  const groupPath=path.match(/^\/api\/lore-groups\/([^/]+)$/);
  if(groupPath){
   const id=groupPath[1],name=typeof input.name==='string'?input.name.trim():'';if(!includeComments||!allowedUUID.test(id)||method!=='PUT')notFound();
   if(!name||name.length>60)bad('Donne un nom de 60 caractères au plus.');
   return tx(async tr=>{const idea=await tr.get('lore_ideas',id),old=await tr.get('lore_group_names',id);if(!idea||idea.state==='deleted')notFound();tr.set('lore_group_names',id,{id,name,rev:(old?.rev??0)+1,updated_at:t,updated_by:role});return json({id,name});});
  }
  const lorePath=path.match(/^\/api\/lore(?:\/([^/]+))?$/);
  if(lorePath){const id=lorePath[1];if(id&&!allowedUUID.test(id))notFound();
   if(method==='GET'&&!id){const [ideas,votes,links,comments,seen,threads,chatReads,ideaReads,groupNames]=await Promise.all([list('lore_ideas'),list('lore_votes'),list('lore_links'),includeComments?list('lore_comments'):[],includeComments?list('lore_comment_reads',['viewer_role','==',role]):[],includeComments?list('lore_chat_threads'):[],includeComments?list('lore_chat_reads',['viewer_role','==',role]):[],includeComments?list('lore_idea_reads',['viewer_role','==',role]):[],loadGroupNames()]);const votesById=new Map();for(const v of votes){if(!votesById.has(v.idea_id))votesById.set(v.idea_id,[]);votesById.get(v.idea_id).push(v);}const ideaReadById=new Map(ideaReads.map(c=>[c.idea_id,c.round]));const threadById=new Map(threads.map(c=>[c.idea_id,c])),chatReadById=new Map(chatReads.map(c=>[c.idea_id,c.seq]));const commentsById=new Map(comments.map(c=>[c.idea_id+'_'+c.author_role,c])),seenById=new Map(seen.map(c=>[c.idea_id,c.rev]));const visible=ideas.filter(x=>x.state!=='deleted'),parents=loreParentMap(visible,links);return json({author:roles[role],...(includeComments?{groups:groupNames&&Object.fromEntries(groupNames.map(g=>[g.id,g.name]))}:{}),links:links.filter(l=>parents.get(l.to)===l.from||parents.get(l.from)===l.to),ideas:visible.map(x=>{const vv=(votesById.get(x.id)??[]).filter(v=>(v.vote_round??0)===(x.vote_round??0));const own_rating=vv.find(v=>v.voter_role===role)?.rating??null;const {review_changes,...publicIdea}=x;return {...publicIdea,parent_id:parents.get(x.id)??null,vote_round:x.vote_round??0,vote_count:vv.length,average:vv.length?vv.reduce((a,b)=>a+b.rating,0)/vv.length:0,own_rating,review:pendingLoreReview(x,role,own_rating),...(includeComments?{comments:Object.fromEntries(Object.keys(roles).map(r=>{const c=commentsById.get(x.id+'_'+r),v=vv.find(v=>v.voter_role===r);return [r,{text:c?.text??'',rev:c?.rev??0,rating:v?.rating??null,comment_rating:c?.rating??null,previous:!!c?.text&&(c.vote_round!==(x.vote_round??0)||c.rating!==v?.rating)}];})),unread_idea:unreadLoreIdea(x,role,own_rating,ideaReadById.get(x.id)),unread_comment:(threadById.get(x.id)?.['last_'+otherRole(role)]??0)>(chatReadById.get(x.id)??0)||!!commentsById.get(x.id+'_'+otherRole(role))?.text&&(commentsById.get(x.id+'_'+otherRole(role)).rev>(seenById.get(x.id)??0))}:{} )};}).sort((a,b)=>b.average-a.average||b.vote_count-a.vote_count||b.created_at-a.created_at)});}
   if(method==='POST'&&!id){const {category,title,details,rating,parent_id=null,is_place=false}=input;if(typeof is_place!=='boolean'||(parent_id!==null&&(typeof parent_id!=='string'||!allowedUUID.test(parent_id)))||!['world','characters','monsters','scenarios','other'].includes(category)||typeof title!=='string'||!title.trim()||title.length>100||capitalizeLoreTitle(title.trim()).length>100||typeof details!=='string'||!score(rating))bad('Choisis une rubrique et une note de 1 à 5.');if(!loreDetailsFit(details))bad(loreStorageError,413);const i=newId();return tx(async tr=>{if(await tr.get('lore_ideas',i))bad('Cette référence de création est déjà utilisée.',409);if(parent_id){const parent=await tr.get('lore_ideas',parent_id);if(!parent||parent.state!=='active'||!sameLoreGroup(parent.category,category)||parent_id===i)bad('L’idée liée doit être active dans la même carte.',409);}tr.set('lore_ideas',i,{id:i,category,title:capitalizeLoreTitle(title.trim()),details:details.trim(),author:roles[role],created_at:t,state:'active',edit_rev:1,...(is_place?{is_place:true}:{}),...(parent_id?{parent_id}:{})});tr.set('lore_votes',i+'_'+role,{idea_id:i,voter_id:uid,voter_role:role,rating});return json({id:i},201);});}
   if(id&&method==='PUT'){const {title,details,rev,space_extra,is_place,category}=input;if(typeof title!=='string'||!title.trim()||title.length>100||capitalizeLoreTitle(title.trim()).length>100||typeof details!=='string'||(space_extra!==undefined&&typeof space_extra!=='boolean')||(is_place!==undefined&&typeof is_place!=='boolean'))bad('Vérifie le titre et le contenu.');if(!loreDetailsFit(details))bad(loreStorageError,413);return tx(async tr=>{const idea=await tr.get('lore_ideas',id);if(!idea||idea.state!=='active')notFound();if(idea.edit_rev!==rev)conflict();const nextCategory=category===undefined?idea.category:category;if(!['world','characters','monsters','scenarios','other'].includes(nextCategory)||!sameLoreGroup(idea.category,nextCategory)||(isLoreNucleus(idea)&&nextCategory!==idea.category))bad('Le type doit rester dans la même carte et IVALIS reste le noyau Monde.');const categoryChanged=nextCategory!==idea.category;const normalizedTitle=capitalizeLoreTitle(title.trim()),nextTitle=normalizedTitle===capitalizeLoreTitle(idea.title)?idea.title:normalizedTitle,nextDetails=details.trim(),votes_reset=nextTitle!==idea.title||nextDetails!==idea.details||categoryChanged,spacingChanged=space_extra!==undefined&&space_extra!==(idea.space_extra===true),placeChanged=is_place!==undefined&&is_place!==(idea.is_place===true);if(!votes_reset&&!spacingChanged&&!placeChanged)return json({id,changed:false,votes_reset:false});const review_changes=votes_reset?await collectLoreReview(tr,idea,{title:nextTitle,details:nextDetails},role):null;
    const previousRound=idea.vote_round??0,ownVote=votes_reset&&includeComments?await tr.get('lore_votes',id+'_'+role):null;
    // Carry only the authenticated editor's valid current-round rating. The
    // other member's historical vote stays stored but no longer counts.
    // Assistants do not vote on behalf of Nico or Ben.
    const vote_preserved=!!(ownVote&&(ownVote.vote_round??0)===previousRound&&score(ownVote.rating));
    tr.set('lore_ideas',id,{...idea,title:nextTitle,details:nextDetails,category:nextCategory,edit_rev:idea.edit_rev+1,...(votes_reset?{vote_round:previousRound+1,review_changes}:{}),...(spacingChanged?{space_extra}:{}),...(placeChanged?{is_place}:{})});
    if(vote_preserved)tr.set('lore_votes',id+'_'+role,{...ownVote,vote_round:previousRound+1});
    return json({id,changed:true,votes_reset,vote_preserved});});}
   // A conversation is append-only. A small thread summary lets the map
   // check unread state without downloading entire conversations.
   if(id&&method==='GET'){
    if(!includeComments)notFound();const idea=await get('lore_ideas',id);if(!idea||idea.state==='deleted')notFound();
    const [legacyNico,legacyBen,legacyRead,read,rows,reactions,nicoVote,benVote,ideaRead]=await Promise.all([
     get('lore_comments',id+'_nico'),get('lore_comments',id+'_ben'),get('lore_comment_reads',id+'_'+role),
     get('lore_chat_reads',id+'_'+role),list('lore_chat_messages',['idea_id','==',id]),list('lore_chat_reactions',['idea_id','==',id]),get('lore_votes',id+'_nico'),get('lore_votes',id+'_ben'),get('lore_idea_reads',id+'_'+role)]);
    const legacy=[legacyNico,legacyBen].filter(c=>c?.text).map(c=>({id:'legacy-'+c.author_role,author_role:c.author_role,text:c.text,legacy:true,rev:c.rev,rating:c.rating,unread:c.author_role!==role&&c.rev>(legacyRead?.rev??0)}));
    const messages=rows.sort((a,b)=>a.seq-b.seq).map(m=>({...m,unread:m.author_role!==role&&m.seq>(read?.seq??0)}));
    const liked=new Map();for(const r of reactions)if(r.liked){if(!liked.has(r.message_id))liked.set(r.message_id,[]);liked.get(r.message_id).push(r.author_role);}
    // The open fiche gets the latest content, current round and personal
    // change mask too, instead of relying on the map's older 45-second snapshot.
    const vv=[nicoVote,benVote].filter(v=>v&&(v.vote_round??0)===(idea.vote_round??0));
    const own_rating=vv.find(v=>v.voter_role===role)?.rating??null;
    const {review_changes,...publicIdea}=idea;
    const comments=Object.fromEntries(Object.keys(roles).map(r=>{const c=r==='nico'?legacyNico:legacyBen,v=vv.find(v=>v.voter_role===r);return [r,{text:c?.text??'',rev:c?.rev??0,rating:v?.rating??null,comment_rating:c?.rating??null,previous:!!c?.text&&(c.vote_round!==(idea.vote_round??0)||c.rating!==v?.rating)}];}));
    return json({messages:[...legacy,...messages].map(m=>({...m,reactions:(liked.get(m.id)??[]).sort()})),active:idea.state==='active',
     idea:{...publicIdea,vote_round:idea.vote_round??0,vote_count:vv.length,average:vv.length?vv.reduce((a,b)=>a+b.rating,0)/vv.length:0,own_rating,comments,review:pendingLoreReview(idea,role,own_rating),unread_idea:unreadLoreIdea(idea,role,own_rating,ideaRead?.round)}});
   }
   if(id&&method==='PATCH'&&input.action==='idea_seen'){
    if(!includeComments)notFound();const round=input.vote_round;
    if(!Number.isSafeInteger(round)||round<0)bad('Version de lecture invalide.');
    return tx(async tr=>{const idea=await tr.get('lore_ideas',id),old=await tr.get('lore_idea_reads',id+'_'+role);
     if(!idea||idea.state==='deleted')notFound();if((idea.vote_round??0)!==round)conflict();
     if((old?.round??-1)>=round)return json({id,changed:false});
     tr.set('lore_idea_reads',id+'_'+role,{idea_id:id,viewer_role:role,round});return json({id,changed:true});});
   }
   if(id&&method==='PATCH'&&input.action==='chat_send'){
    if(!includeComments)notFound();const {message_id,message}=input;
    if(typeof message_id!=='string'||!allowedUUID.test(message_id)||typeof message!=='string'||!message.trim()||message.length>2000)bad('Écris un message de 1 à 2 000 caractères.');
    return tx(async tr=>{const idea=await tr.get('lore_ideas',id),thread=await tr.get('lore_chat_threads',id),old=await tr.get('lore_chat_messages',message_id);
     if(!idea||idea.state!=='active')notFound();
     if(old){if(old.idea_id!==id||old.author_role!==role||old.text!==message.trim())conflict();return json({id:message_id,seq:old.seq,changed:false});}
     const seq=(thread?.seq??0)+1;
     tr.set('lore_chat_messages',message_id,{id:message_id,idea_id:id,author_role:role,text:message.trim(),seq,created_at:t});
     tr.set('lore_chat_threads',id,{idea_id:id,seq,last_id:message_id,last_nico:thread?.last_nico??0,last_ben:thread?.last_ben??0,['last_'+role]:seq});
     return json({id:message_id,seq,changed:true},201);});
   }
   // Only the small active chat is compacted, in atomic groups of ten.
   // Security rules independently verify the other reader's receipt.
   if(id&&method==='PATCH'&&input.action==='chat_prune'){
    if(!includeComments)notFound();
    const rows=(await list('lore_chat_messages',['idea_id','==',id])).sort((a,b)=>a.seq-b.seq);
    if(rows.length<30)return json({removed:0});
    const candidates=rows.slice(0,10);
    let result;
    try{result=await tx(async tr=>{
     const idea=await tr.get('lore_ideas',id),thread=await tr.get('lore_chat_threads',id),floor=await tr.get('lore_chat_retention',id),read=await tr.get('lore_chat_reads',id+'_'+role);
     const through=floor?.through_seq??0;
     if(!idea||idea.state!=='active'||!thread||thread.seq-through<30||candidates.some((m,k)=>m.seq!==through+k+1||m.author_role!==role&&m.seq>(read?.seq??0)))return [];
     const current=await Promise.all(candidates.map(m=>tr.get('lore_chat_messages',m.id)));
     if(current.some((m,k)=>!m||m.idea_id!==id||m.seq!==through+k+1||m.author_role!==candidates[k].author_role))return [];
     tr.set('lore_chat_retention',id,{idea_id:id,through_seq:through+10,last_id:current[9].id});
     for(const m of current)tr.delete('lore_chat_messages',m.id);
     return current.map(m=>m.id);
    });}catch(e){if(e.code==='permission-denied')return json({removed:0});throw e;}
    if(result.length){
     // Reactions no longer attached to existing messages are harmless; clean
     // them separately so reaction counts never prevent the atomic chat trim.
     try{const reactions=await list('lore_chat_reactions',['idea_id','==',id]),gone=new Set(result);
      for(const r of reactions.filter(r=>gone.has(r.message_id))){
       await tx(async tr=>{const key=id+'_'+r.message_id+'_'+r.author_role,old=await tr.get('lore_chat_reactions',key),message=await tr.get('lore_chat_messages',r.message_id);if(old&&!message)tr.delete('lore_chat_reactions',key);});
      }
     }catch{/* Chat compaction has already succeeded. */}
    }
    return json({removed:result.length});
   }
   if(id&&method==='PATCH'&&input.action==='chat_react'){
    if(!includeComments)notFound();const {message_id,liked}=input;
    const legacy=message_id==='legacy-nico'||message_id==='legacy-ben';
    if(typeof message_id!=='string'||(!legacy&&!allowedUUID.test(message_id))||typeof liked!=='boolean')bad('Réaction invalide.');
    const key=id+'_'+message_id+'_'+role;
    return tx(async tr=>{const idea=await tr.get('lore_ideas',id),m=await tr.get(legacy?'lore_comments':'lore_chat_messages',legacy?id+'_'+message_id.slice(7):message_id),old=await tr.get('lore_chat_reactions',key);
     if(!idea||idea.state!=='active'||!m||m.idea_id!==id||!m.text)notFound();
     if((old?.liked??false)===liked)return json({id:message_id,changed:false});
     tr.set('lore_chat_reactions',key,{idea_id:id,message_id,author_role:role,liked});return json({id:message_id,changed:true});});
   }
   if(id&&method==='PATCH'&&input.action==='chat_seen'){
    if(!includeComments)notFound();const {message_id}=input;if(typeof message_id!=='string'||!allowedUUID.test(message_id))bad('Message introuvable.');
    return tx(async tr=>{const idea=await tr.get('lore_ideas',id),m=await tr.get('lore_chat_messages',message_id),old=await tr.get('lore_chat_reads',id+'_'+role);
     if(!idea||idea.state==='deleted'||!m||m.idea_id!==id||m.author_role!==otherRole(role))notFound();
     if((old?.seq??0)>=m.seq)return json({id,changed:false});
     tr.set('lore_chat_reads',id+'_'+role,{idea_id:id,viewer_role:role,seq:m.seq,message_id});return json({id,changed:true});});
   }
   if(id&&method==='PATCH'&&input.action==='comment'){
    if(!includeComments)notFound();const {comment,comment_rev,vote_round,rating}=input;
    if(typeof comment!=='string'||comment.length>1000||!Number.isInteger(comment_rev)||comment_rev<0||!score(rating)||!Number.isInteger(vote_round)||vote_round<0)bad('Vérifie le commentaire et la note.');
    return tx(async tr=>{const idea=await tr.get('lore_ideas',id),vote=await tr.get('lore_votes',id+'_'+role),old=await tr.get('lore_comments',id+'_'+role);
     if(!idea||idea.state!=='active')notFound();if(!vote||(idea.vote_round??0)!==vote_round||(vote.vote_round??0)!==vote_round||vote.rating!==rating||(old?.rev??0)!==comment_rev)conflict();
     const text=comment.trim();if((!old&&!text)||(old?.text===text&&old.vote_round===vote_round&&old.rating===rating))return json({id,changed:false});
     tr.set('lore_comments',id+'_'+role,{idea_id:id,author_role:role,text,rev:comment_rev+1,vote_round,rating});return json({id,changed:true});});
   }
   if(id&&method==='PATCH'&&input.action==='comment_seen'){
    if(!includeComments)notFound();const rev=input.comment_rev;if(!Number.isInteger(rev)||rev<1)bad('Commentaire introuvable.');
    return tx(async tr=>{const idea=await tr.get('lore_ideas',id),other=await tr.get('lore_comments',id+'_'+otherRole(role)),old=await tr.get('lore_comment_reads',id+'_'+role);
     if(!idea||idea.state==='deleted')notFound();if(!other?.text||other.rev!==rev)conflict();if((old?.rev??0)>=rev)return json({id,changed:false});
     tr.set('lore_comment_reads',id+'_'+role,{idea_id:id,viewer_role:role,rev});return json({id,changed:true});});
   }
   if(id&&method==='PATCH'&&input.action==='reparent'){
    const target=input.target_id;if(target!==null&&(typeof target!=='string'||!allowedUUID.test(target)||target===id))bad('Choisis une autre idée.');
    const [all,legacy]=await Promise.all([list('lore_ideas'),list('lore_links')]),parents=loreParentMap(all,legacy);
    return tx(async tr=>{const idea=await tr.get('lore_ideas',id);if(!idea||idea.state!=='active')notFound();if(idea.edit_rev!==input.rev)conflict();if(isLoreNucleus(idea))bad('IVALIS reste le noyau central.',409);
     const seen=new Set([id]);for(let p=target;p;){if(seen.has(p))bad('Ce lien créerait une boucle.',409);seen.add(p);const row=await tr.get('lore_ideas',p);if(!row||row.state!=='active'||!sameLoreGroup(idea.category,row.category))bad('Le parent doit être actif dans la même carte.',409);p=isLoreNucleus(row)?null:Object.hasOwn(row,'parent_id')?row.parent_id:parents.get(row.id);}
     if(Object.hasOwn(idea,'parent_id')&&idea.parent_id===target)return json({id,changed:false});
     tr.set('lore_ideas',id,{...idea,parent_id:target,edit_rev:idea.edit_rev+1});return json({id,changed:true});});
   }
   if(id&&method==='PATCH'&&input.action==='link'){const target=input.target_id;if(typeof target!=='string'||!allowedUUID.test(target)||target===id)bad('Choisis une autre idée.');const key=[id,target].sort().join('_');return tx(async tr=>{const a=await tr.get('lore_ideas',id),b=await tr.get('lore_ideas',target),old=await tr.get('lore_links',key);if(!a||!b||a.state!=='active'||b.state!=='active'||!sameLoreGroup(a.category,b.category))bad('Les deux idées doivent être actives dans la même carte.',409);if(old||a.parent_id===target||b.parent_id===id)return json({id:key,created:false});tr.set('lore_links',key,{from:id,to:target,created_at:t});return json({id:key,created:true},201);});}
   if(id&&method==='PATCH'&&['archive','restore','delete'].includes(input.action)&&input.scope!==undefined){
    const {action,scope,expected}=input;if(!['single','branch'].includes(scope)||!Array.isArray(expected))bad('Choisis une portée et confirme la branche.');
    const [all,legacy]=await Promise.all([list('lore_ideas'),list('lore_links')]),visible=all.filter(i=>i.state!=='deleted'),parents=loreParentMap(visible,legacy),projection=visible.map(i=>({...i,parent_id:parents.get(i.id)??null})),branch=loreBranch(projection,id);
    const want=action==='delete'?branch[0]?.state:action==='archive'?'active':'archived',nextState=action==='delete'?'deleted':want==='active'?'archived':'active';
    if(!branch.length||branch[0].state!==want||input.rev!==branch[0].edit_rev)conflict();
    const snapshot=loreBranchSnapshot(branch);if(JSON.stringify(expected)!==JSON.stringify(snapshot))bad('La branche a changé. Rouvre l’idée pour confirmer les nouveaux éléments.',409);
    const targets=scope==='branch'?branch:branch.slice(0,1),detached=scope==='single'&&want==='active'&&['archive','delete'].includes(action)?branch.filter(i=>i.parent_id===id):[];
    if(targets.length+detached.length>450)bad('La branche est trop grande pour une seule opération.',409);
    return tx(async tr=>{
     // Read every affected document before writing. State changes and
     // direct-child detaches commit together or not at all.
     const rows=new Map();for(const i of branch){const row=await tr.get('lore_ideas',i.id);if(!row||row.state!==want||row.edit_rev!==i.edit_rev)conflict();rows.set(i.id,row);}
     for(const i of targets){const row=rows.get(i.id);tr.set('lore_ideas',i.id,{...row,state:nextState,edit_rev:row.edit_rev+1});}
     for(const i of detached){const row=rows.get(i.id);tr.set('lore_ideas',i.id,{...row,parent_id:null,edit_rev:row.edit_rev+1});}
     return json({id,count:targets.length,detached:detached.length});
    });
   }
   if(id&&['PATCH','DELETE'].includes(method))return tx(async tr=>{const idea=await tr.get('lore_ideas',id);if(!idea||idea.state==='deleted')notFound();if(method==='DELETE'){tr.set('lore_ideas',id,{...idea,state:'deleted',edit_rev:idea.edit_rev+1});return json({id});}if(input.action==='vote'&&score(input.rating)){if(idea.state!=='active'||(input.vote_round??0)!==(idea.vote_round??0))conflict();const v=await tr.get('lore_votes',id+'_'+role);tr.set('lore_votes',id+'_'+role,{idea_id:id,voter_id:v?.voter_id??uid,voter_role:role,rating:input.rating,...(idea.vote_round?{vote_round:idea.vote_round}:{})});return json({id});}if(['archive','restore'].includes(input.action)){const want=input.action==='archive'?'active':'archived';if(idea.state!==want)conflict();tr.set('lore_ideas',id,{...idea,state:want==='active'?'archived':'active',edit_rev:idea.edit_rev+1});return json({id});}bad('Choisis une note entière ou une action.');});
  }
  const q=path.match(/^\/api\/questions(?:\/([^/]+))?$/);
  if(q){const id=q[1],expand=x=>({...x,questions:decode(x.questions),answers:decode(x.answers)}),summary=x=>{const a=expand(x);return {id:a.id,title:a.title,rev:a.rev,created_at:a.created_at,completed_at:a.completed_at,count:a.questions.length,answered:a.answers.filter(z=>z.trim()).length};};if(id&&!allowedUUID.test(id))notFound();
   if(method==='GET'){if(!id)return json((await list('question_groups',['owner_role','==',role])).map(summary).sort((a,b)=>Number(!!a.completed_at)-Number(!!b.completed_at)||b.created_at-a.created_at));const x=await get('question_groups',id);if(!x||x.owner_role!==role)notFound();return json(expand(x));}
   if(method==='POST'&&!id){const {title,questions}=input;if(typeof title!=='string'||!title.trim()||title.length>80||!Array.isArray(questions)||!questions.length||questions.length>30||questions.some(q=>typeof q!=='string'||!q.trim()||q.length>2000))bad('Indique un titre et 1 à 30 questions.');const qs=JSON.stringify(questions.map(x=>x.trim())),old=(await list('question_groups',['owner_role','==',role])).find(x=>!x.completed_at&&x.title===title.trim()&&x.questions===qs);if(old)return json(summary(old));const id=newId(),row={id,owner_id:uid,owner_role:role,title:title.trim(),questions:qs,answers:JSON.stringify(questions.map(()=>'')),created_at:t,completed_at:null,rev:1};await tx(async tr=>tr.set('question_groups',id,row));return json(summary(row),201);}
   if(id&&['PUT','DELETE'].includes(method))return tx(async tr=>{const row=await tr.get('question_groups',id);if(!row||row.owner_role!==role)notFound();if(row.rev!==input.rev)conflict();if(method==='DELETE'){if(!row.completed_at)conflict();tr.delete('question_groups',id);return json({deleted:true});}const {answers,complete}=input;if(row.completed_at||!Array.isArray(answers)||typeof complete!=='boolean'||answers.length!==decode(row.questions).length||answers.some(x=>typeof x!=='string'||x.length>6000||(complete&&!x.trim())))bad('Vérifie les réponses.');const next={...row,answers:JSON.stringify(answers),completed_at:complete?t:null,rev:row.rev+1};tr.set('question_groups',id,next);return json(expand(next));});
  }
  if(path==='/api/news'&&method==='GET')return json((await list('reports')).map(x=>({date:x.date,source:x.source})).sort((a,b)=>b.date.localeCompare(a.date)||a.source.localeCompare(b.source)));
  const pdf=path.match(/^\/api\/news\/(muse\/)?(\d{4}-\d{2}-\d{2})\.pdf$/);
  if(pdf&&method==='GET'){const id=(pdf[1]?'muse':'journal')+'_'+pdf[2],meta=await get('reports',id);if(!meta)notFound();const chunks=await store.chunks(id);if(chunks.length!==meta.chunk_count)bad('Rapport incomplet.',503);const blob=new Blob(chunks.sort((a,b)=>a.index-b.index).map(x=>x.bytes),{type:'application/pdf'});if(blob.size!==meta.size)bad('Rapport incomplet.',503);return new Response(blob,{headers:{'Content-Type':'application/pdf'}});}
  bad('Action inconnue.',404);
 };
 return async (url,options={})=>{try{const path=new URL(url,'https://atelier.test').pathname;const raw=options.body;if(typeof raw==='string'&&raw.length>750000)bad('Contenu trop volumineux.',413);return await call(path,String(options.method??'GET').toUpperCase(),raw?JSON.parse(raw):{});}catch(e){if(e.status)return json({error:e.message},e.status);if(e.code==='permission-denied')return json({error:'Accès refusé.'},403);return json({error:'Service temporairement indisponible.'},503);}};
}
