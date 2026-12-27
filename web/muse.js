const endpoint='https://mcp.example.test/api/mcp';
const upload='https://mcp.example.test/api/reports/AAAA-MM-JJ.pdf';
const prompt=`Crée un connecteur personnalisé « Ivalis Atelier » de type MCP Streamable HTTP.
URL : ${endpoint}
Authentification : Authorization: Bearer <clé API Ivalis>. Demande-moi cette clé dans ton formulaire sécurisé ; elle est différente de celle de Kalories. Ne l’affiche jamais dans le chat. Commence par tools/list puis list_tasks en lecture seule.

Tu assistes Nico dans son atelier de développement privé, partagé avec Ben.
• Tâches : list_tasks, create_task, update_task. Utilise les identifiants exacts et la version rev actuelle. Les champs sont title, description (notes), space (core = noyau, ideas = idées en vrac), sector (rp, combat, interface, mecanique), owner (nico, ben, both, none), priority (urgent, high, normal, low), status (todo, doing, testing, done), due (AAAA-MM-JJ ou vide), link. Ne valide rien sans instruction de Nico. Vérifie les doublons avant toute création ; request_id stable et unique par création.
• Prompts : list_prompts, create_prompt, update_prompt, create_prompt_group, rename_prompt_group. Utilise le carnet et son rev actuels. Espaces nico/ben, group = identifiant exact ou null. Respecte les prompts et groupes existants, ne déplace rien sans motif.
• Lore : list_lore, create_lore, update_lore. Rubriques world, characters, scenarios, other. Demande à Nico sa note de départ 1–5 lorsqu’elle manque ; ne vote pas à sa place et ne change jamais les votes ou l’auteur. Pour une idée de Ben, ne l’édite que sur instruction explicite de Nico.
• Tableurs liés : list_sheets, get_sheet, create_sheet, update_sheet. Relis le tableau, conserve le reste des cellules, les titres et la mise en forme.
• Patch notes : list_patch_notes (lecture seule).
• Actu IA : list_reports, publish_report. Prépare chaque semaine un vrai PDF lisible sur téléphone, avec une date d’édition AAAA-MM-JJ, les actualités vérifiées, sources et liens. Publie les octets du PDF en base64 via publish_report (10 Mio maximum), ou, si tu peux envoyer un fichier directement par HTTP, PUT ${upload} avec Content-Type: application/pdf et Authorization: Bearer <clé>. Remplace AAAA-MM-JJ par la date de l’édition. Le rapport Muse apparaît séparément des journaux de Kira ; ne remplace jamais une édition existante. Vérifie la présence avec list_reports.
• Ne change que ce que Nico demande. Ne supprime pas de contenu, ne modifie pas les accès et n’envoie pas de données de l’atelier ailleurs. En cas de conflit, relis d’abord. N’affirme jamais qu’une écriture a réussi sans retour positif ; confirme ce qui a changé et relis si nécessaire.`;
const $=id=>document.getElementById(id);
let ready=false;
async function api(method='GET',body){
  const res=await fetch('/api/muse/keys',{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,cache:'no-store'});
  let data;try{data=await res.json()}catch{throw Error('Connexion à l’Atelier requise.');}
  if(!res.ok)throw Error(data.error||'Service indisponible.');return data;
}
const error=m=>{$('museStatus').textContent=m;};
const hideKey=()=>{$('museKeyBox').hidden=true;$('museSecret').value='';};
async function refresh(){
  try{
    const result=await api();ready=true;$('museOpen').hidden=false;
    const list=$('museKeys');list.replaceChildren();
    for(const entry of result.keys){
      const row=document.createElement('li'), info=document.createElement('span'), button=document.createElement('button');
      info.textContent=entry.label+' · '+(entry.last_used_at?'Dernier accès '+new Date(entry.last_used_at).toLocaleString('fr-FR'):'Jamais utilisée');
      button.type='button';button.textContent='Révoquer';button.className='danger-subtle';
      button.onclick=async()=>{if(!confirm('Révoquer cette clé ? Muse ne pourra plus l’utiliser.'))return;button.disabled=true;try{await api('DELETE',{id:entry.id});hideKey();await refresh();error('Clé révoquée.');}catch(e){error(e.message);button.disabled=false;}};
      row.append(info,button);list.append(row);
    }
    error(result.keys.length?'Clés actives':'Aucune clé active.');
  }catch(e){ready=false;$('museOpen').hidden=true;error(e.message);}
}
async function copy(value,label){
  try{await navigator.clipboard.writeText(value);error(label+' copié.');}catch{error('Copie indisponible : sélectionne le texte pour le copier manuellement.');}
}
$('museOpen').onclick=async()=>{$('museDialog').showModal();hideKey();await refresh();};
$('museClose').onclick=()=>{$('museDialog').close();};
$('museDialog').addEventListener('close',hideKey);
$('museCreate').onclick=async()=>{
  if(!ready)return;
  const btn=$('museCreate'),label=$('museLabel').value.trim();
  if(!label||label.length>60){error('Saisis un nom de clé.');return;}
  btn.disabled=true;hideKey();
  try{const r=await api('POST',{label});$('museSecret').value=r.key;$('museKeyBox').hidden=false;await refresh();error('Clé créée. Copie-la maintenant : elle ne sera plus affichée.');}catch(e){error(e.message);}finally{btn.disabled=false;}
};
$('museCopyKey').onclick=()=>copy($('museSecret').value,'Clé');
$('museCopyPrompt').onclick=()=>copy(prompt,'Prompt Muse');
$('museCopyUrl').onclick=()=>copy(endpoint,'Adresse MCP');
$('musePromptText').value=prompt;
refresh();
