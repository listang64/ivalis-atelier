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
const museLoreFields={category:museEnum(['world','characters','monsters','scenarios','other']),title:museText(100,'Titre'),details:museText(4000,'Idée')};
const museSheetFields={title:museText(80,'Nom du tableau'),rows:{type:'integer',minimum:1,maximum:100},cols:{type:'integer',minimum:1,maximum:20},cells:{type:'object',additionalProperties:{type:'string',maxLength:500}},headings:{type:'array',items:{type:'string'}},layout:{type:'object',description:'Layout existant retourné par get_sheet ; conserver les mises en forme'}};
const museTool=(name,description,props={},required=[],readOnly=false)=>({name,description,inputSchema:{type:'object',properties:props,required,additionalProperties:false},annotations:{readOnlyHint:readOnly,destructiveHint:!readOnly&&!['publish_patch_note','create_question_group'].includes(name),idempotentHint:readOnly||['publish_report','publish_patch_note','create_question_group','publish_architecture'].includes(name),openWorldHint:false}});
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
  museTool('publish_patch_note','Publier une nouvelle note de version Ivalis dans Atelier. Vérifier list_patch_notes avant publication. Une même version ne peut jamais être modifiée ou supprimée ; un réessai strictement identique ne crée pas de doublon.',{version:{type:'integer',minimum:572,maximum:999999999,description:'Numéro de version entier, par exemple 668'},date:museDate,title:museText(120,'Titre de la version'),changes:{type:'array',minItems:1,maxItems:20,items:museText(1000,'Changement réel et vérifié')}},['version','date','title','changes']),
  museTool('create_question_group','Poser des questions à Nico dans l’onglet Questions de l’Atelier : un titre et 1 à 30 questions. Conserver le même request_id lors d’un réessai : le groupe n’est créé qu’une fois. Seul Nico peut répondre, modifier ses réponses ou supprimer le groupe.',{request_id:museRequestId,title:museText(80,'Titre du groupe'),questions:{type:'array',minItems:1,maxItems:30,items:museText(2000,'Question')}},['request_id','title','questions']),
  museTool('list_question_groups','Lister les groupes de questions adressés à Nico et leur statut : pending (sans réponse), in_progress (réponses en cours), completed (réponses validées).',{status:museEnum(['pending','in_progress','completed'])},[],true),
  museTool('get_question_group','Lire les questions d’un groupe adressé à Nico et ses réponses. Les réponses ne sont retournées qu’une fois validées par Nico (statut completed).',{id:museId},['id'],true),
  museTool('get_architecture','Vérifier la révision du graphe Graphify actuellement visible dans Atelier.',{},[],true),
  museTool('publish_architecture','Publier le véritable export graph.json de Graphify dans Atelier, après sa régénération. Ne jamais inventer ou résumer le graphe. Remplace atomiquement le graphe précédent; relire get_architecture ensuite. Pour les gros fichiers utiliser le endpoint PUT /api/architecture.',{graph:{type:'object',description:'Objet JSON Graphify intégral contenant nodes et links'},commit:museText(40,'SHA du commit Git correspondant au graphe, ou vide')},['graph']),
  museTool('list_reports','Lister les journaux IA et rapports de Muse déjà publiés dans Actu IA.',{},[],true),
  museTool('publish_report','Publier un PDF de rapport IA de Muse dans Actu IA. Date de l’édition et contenu PDF encodé en base64 standard, sans préfixe data:. Maximum 10 Mio. Un PDF différent ne remplace jamais une édition existante.',{date:museDate,pdf_base64:{type:'string',maxLength:13981016,description:'Octets du PDF complet en base64'}},['date','pdf_base64'])
];
async function museRead(request,limit){
  if(!request.body||Number(request.headers.get('Content-Length'))>limit)throw museErr('Requête trop volumineuse ou vide.',413);
  const reader=request.body.getReader(), decoder=new TextDecoder();let size=0,raw='';
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw museErr('Requête trop volumineuse.',413);}raw+=decoder.decode(value,{stream:true});}
  try{return JSON.parse(raw+decoder.decode())}catch{throw museErr('JSON invalide.');}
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

export {museTools,museRead,museValidate,museStableId,museErr,museAssert,museObj};
export {museTaskFields,musePromptFields,museLoreFields,museSheetFields};
