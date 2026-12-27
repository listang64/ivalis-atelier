import {makeNoteEditor,renderTaskNote} from './notes.js';
const by=id=>document.getElementById(id);
const mk=(tag,cls,label)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(label!==undefined)a.textContent=label;return a;};
const sectors=[
  {id:'rp', name:'RP & récit', sym:'✦', color:'#bfa2ff', example:'Préparer une scène d’introduction'},
  {id:'combat', name:'Combat', sym:'◆', color:'#ff879e', example:'Tester la fin d’un combat'},
  {id:'interface', name:'Interface', sym:'▣', color:'#80d9ff', example:'Vérifier le grimoire sur mobile'},
  {id:'mecanique', name:'Mécaniques', sym:'⬡', color:'#81dfb5', example:'Tester la sauvegarde d’une partie'}
];
const spaces={core:'Noyau du projet',ideas:'Idées en vrac'};
let boardSpace='core';
const owners={nico:'Nico',ben:'Ben',both:'À deux',none:'Non assigné'};
const priorities={urgent:'Urgente',high:'Haute',normal:'Normale',low:'Basse'};
const rank=['urgent','high','normal','low'];
const statuses={todo:'À faire',doing:'En cours',testing:'À tester',done:'Validé'};
let rows=[], owner='all', list=false, selected=null, loaded=false, loading=false, saving=false, isAlert=false;
const form=by('form'), dialog=by('dialog'), noteDialog=by('noteDialog'), doneDialog=by('doneDialog');
let doneSector=null, doneRows=[];
const noteField=makeNoteEditor(by('taskNoteInput'),by('taskNoteRed'));
const largeNote=makeNoteEditor(by('largeNoteInput'),by('largeNoteRed'));
let largeTask=null, largeFromForm=false, noteSaving=false, noteBaseline='';
let hideDone=false, priorityMode=false, urgentOnly=false;
try{hideDone=localStorage.getItem('ivalis-hide-done')==='1';priorityMode=localStorage.getItem('ivalis-priority-sort')==='1';}catch{}
function setDoneVisibility(hide){
  hideDone=hide;
  try{localStorage.setItem('ivalis-hide-done',hide?'1':'0');}catch{}
}
const normalize=x=>String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const field=k=>form.elements.namedItem(k);
const validatedDate=new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeZone:'Europe/Paris'});
const showDate=x=>{const [y,m,d]=x.split('-');return d+'/'+m+'/'+y;};
function pickOwner(value){
  owner=value;
  for(const b of by('owners').querySelectorAll('button')){
    const yes=b.dataset.owner===owner;b.classList.toggle('active',yes);b.setAttribute('aria-pressed',String(yes));
  }
  render();
}
function pickSpace(value){
  if(!Object.hasOwn(spaces,value))return;
  boardSpace=value;
  for(const b of by('boardSpaces').querySelectorAll('button')){
    const yes=b.dataset.space===value;
    b.classList.toggle('active',yes);b.setAttribute('aria-pressed',String(yes));
  }
  by('crownSpace').textContent=spaces[value].toLocaleUpperCase('fr');
  by('boardSubtitle').textContent=value==='ideas'?'Range tes idées par secteur avant de les intégrer au projet.':'Une branche par secteur. Un cap pour chacun.';
  by('new').textContent=value==='ideas'?'＋ Ajouter une idée':'＋ Ajouter une tâche';
  render();
}
function render(){
  closeTaskPreview();
  const needle=normalize(by('search').value.trim()), filter=by('statusFilter').value;
  const mine=rows.filter(t=>(t.space??'core')===boardSpace&&(owner==='all'||t.owner===owner));
  const open=mine.filter(t=>t.status!=='done');
  by('openCount').textContent=open.length;
  by('doingCount').textContent=open.filter(t=>t.status==='doing').length;
  by('urgentCount').textContent=open.filter(t=>t.priority==='urgent').length;
  by('quickDoing').setAttribute('aria-pressed',String(filter==='doing'));
  by('quickUrgent').setAttribute('aria-pressed',String(urgentOnly));
  const visible=mine.filter(t=>(!urgentOnly||(t.priority==='urgent'&&t.status!=='done'))&&(filter==='all'||(filter==='open'?t.status!=='done':t.status===filter))&&
      (!needle||normalize(t.title+' '+t.description+' '+owners[t.owner]).includes(needle)));
  visible.sort((a,b)=>rank.indexOf(a.priority)-rank.indexOf(b.priority)||
    (a.due||'9999').localeCompare(b.due||'9999')|| b.updated_at-a.updated_at);
  const current=visible.filter(t=>t.status!=='done');
  const done=visible.filter(t=>t.status==='done').sort((a,b)=>(b.validated_at??0)-(a.validated_at??0)||b.updated_at-a.updated_at);
  const dock=by('doneDock');
  dock.hidden=hideDone||urgentOnly||!['all','done'].includes(filter)||!loaded;
  renderDoneDock(done);
  const toggle=by('doneToggle');
  toggle.textContent=hideDone?'Afficher les tâches validées':'Masquer les tâches validées';
  toggle.setAttribute('aria-expanded',String(!dock.hidden));
  const container=by('branches');container.replaceChildren();
  syncView();
  const demos=!urgentOnly&&boardSpace==='core'&&!priorityMode&&loaded&&!rows.length&&owner==='all'&&!needle&&(filter==='all'||filter==='open');
  if(priorityMode){
    if(!current.length)container.append(mk('p','empty',loaded?'Aucune tâche ouverte à classer avec ces filtres.':'En attente du tableau…'));
    for(const level of rank){
      const tasks=current.filter(t=>t.priority===level);
      if(!tasks.length)continue;
      const group=mk('section','priority-group '+level), heading=mk('h2','',priorities[level]);
      const grid=mk('div','priority-cards');
      tasks.forEach(t=>grid.append(card(t,false,false,true)));
      group.append(heading,grid); container.append(group);
    }
  } else for(const s of sectors){
    const hits=current.filter(t=>t.sector===s.id), section=mk('section','branch'); section.style.setProperty('--lane',s.color);
    const lane=mk('div','lane');lane.dataset.color=s.color;
    const icon=mk('span','sigil',s.sym);icon.setAttribute('aria-hidden','true');
    const plus=mk('button','laneAdd','+');plus.type='button';plus.setAttribute('aria-label',(boardSpace==='ideas'?'Ajouter une idée dans ':'Ajouter dans ')+s.name);
    plus.onclick=()=>editor({sector:s.id,owner:owner==='all'?'none':owner});
    lane.append(icon,mk('h2','',s.name),mk('span','qty',hits.length),plus);section.append(lane);
    const stack=mk('div','taskstack');
    if(demos){stack.append(card({title:s.example,sector:s.id,priority:'normal',owner:'none',status:'todo'},true));}
    else if(!hits.length)stack.append(mk('p','empty', loaded?'Aucune tâche ici.':'En attente du tableau…'));
    else hits.forEach(t=>stack.append(card(t,false)));
    section.append(stack);container.append(section);
  }
  const displayed=current.length+(hideDone?0:done.length), plural=displayed===1?'':'s';
  const hiddenLabel=hideDone&&done.length?' · '+done.length+' validée'+(done.length===1?' masquée':'s masquées'):'';
  by('count').textContent=demos?'Tableau vide · '+sectors.length+' idées d’exemple, pas encore enregistrées':displayed+' tâche'+plural+' affichée'+plural+hiddenLabel;
  requestAnimationFrame(wires);
}
function renderDoneDock(done){
  doneRows=done;
  const tabs=by('doneSectors');
  by('doneCount').textContent=String(done.length);
  const buttons=sectors.map(s=>{
    const count=done.filter(t=>t.sector===s.id).length;
    const button=mk('button','done-sector');button.type='button';
    button.dataset.sector=s.id;button.style.setProperty('--lane',s.color);
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-controls','doneDialog');
    const icon=mk('span','done-sector-icon',s.sym);icon.setAttribute('aria-hidden','true');
    button.append(icon,mk('span','done-sector-name',s.name),mk('span','done-sector-count',count));
    button.onclick=()=>{
      doneSector=s;
      renderDoneDialog();
      doneDialog.showModal();
    };
    return button;
  });
  tabs.replaceChildren(...buttons);
  if(doneDialog.open)renderDoneDialog();
}
function renderDoneDialog(){
  if(!doneSector)return;
  const tasks=doneRows.filter(t=>t.sector===doneSector.id);
  const cards=by('doneCards');
  by('doneDialogTitle').textContent=doneSector.name;
  doneDialog.style.setProperty('--lane',doneSector.color);
  const count=tasks.length;
  by('doneDialogSummary').textContent=count
    ?(count===1?'1 tâche validée':count+' tâches validées')+' · Les plus récentes d’abord'
    :'Aucune tâche validée dans cette catégorie avec les filtres actuels.';
  cards.replaceChildren(...tasks.map(t=>card(t,false,true)));
}
by('closeDoneDialog').onclick=()=>doneDialog.close();
doneDialog.addEventListener('close',()=>{
  closeTaskPreview();
  const opener=doneSector&&by('doneDock').querySelector('[data-sector="'+doneSector.id+'"]');
  doneSector=null;
  if(opener&&!by('doneDock').hidden)opener.focus({preventScroll:true});
  else if(!by('boardView').hidden)by('doneToggle').focus({preventScroll:true});
});
function card(t,demo,compact=false,showSector=false){
  if(compact){
    const button=mk('button','done-task');button.type='button';
    const sector=sectors.find(s=>s.id===t.sector);
    const sigil=mk('span','done-sigil','✓');
    sigil.setAttribute('aria-hidden','true');
    const body=mk('span','done-info');
    if(Number.isFinite(t.validated_at)&&t.validated_at>0){
      const on=new Date(t.validated_at);
      const stamp=mk('time','done-date','Validé le '+validatedDate.format(on));
      stamp.dateTime=on.toISOString();
      body.append(stamp);
    }
    body.append(mk('strong','',t.title),mk('small','',owners[t.owner]+' · '+sector.name));
    button.style.setProperty('--lane',sector.color);
    button.append(sigil,body);button.onclick=()=>editor(t);
    return decorateTask(button,t,true);
  }
  const button=mk('button','task '+t.priority+(demo?' demo':''));button.type='button';
  button.dataset.status=t.status;
  const who=mk('span','who '+t.owner,demo?'Exemple · à essayer':owners[t.owner]);
  const meta=mk('span','meta');meta.append(mk('span','priority','● '+priorities[t.priority]),mk('span','state state-'+t.status,statuses[t.status]));
  if(showSector)meta.append(mk('span','sector-tag',sectors.find(s=>s.id===t.sector)?.name||''));
  if(t.due)meta.append(mk('span','date',showDate(t.due)));
  button.append(who,mk('strong','',t.title),meta);
  button.onclick=()=>editor(t);
  return demo?button:decorateTask(button,t,compact);
}
const taskPreview=by('taskPreview'), previewHome=taskPreview.parentNode;
let previewTrigger=null,previewPinned=false,previewTimer=0,previewSeq=0;
function closeTaskPreview(restore=false){
  clearTimeout(previewTimer);
  const old=previewTrigger;
  if(old)old.setAttribute('aria-expanded','false');
  previewTrigger=null;previewPinned=false;previewSeq++;
  taskPreview.hidden=true;taskPreview.replaceChildren();
  if(taskPreview.parentNode!==previewHome)previewHome.append(taskPreview);
  if(restore&&old?.isConnected)old.focus({preventScroll:true});
}
function layoutTaskPreview(){
  if(!previewTrigger?.isConnected){if(previewTrigger)closeTaskPreview();return;}
  const rect=previewTrigger.getBoundingClientRect(),width=document.documentElement.clientWidth;
  const height=document.documentElement.clientHeight;
  const fixedTop=by('boardNav').closest('header')?.getBoundingClientRect().bottom??0;
  if(rect.bottom<=fixedTop||rect.top>=height){closeTaskPreview();return;}
  const below=Math.max(0,height-rect.bottom-12),above=Math.max(0,rect.top-fixedTop-12);
  const down=below>=Math.min(190,taskPreview.scrollHeight)||below>=above;
  taskPreview.style.maxHeight=Math.max(40,down?below:above)+'px';
  const w=taskPreview.offsetWidth,h=taskPreview.offsetHeight;
  taskPreview.style.left=Math.max(8,Math.min(width-w-8,rect.right-w))+'px';
  taskPreview.style.top=(down?rect.bottom+4:rect.top-h-4)+'px';
}
function deferTaskPreviewClose(){
  clearTimeout(previewTimer);
  if(!previewPinned)previewTimer=setTimeout(()=>{if(!taskPreview.contains(document.activeElement))closeTaskPreview();},220);
}
function decorateTask(button,t,compact){
  const kinds=[];
  if(t.description?.trim())kinds.push('note');
  if(t.has_sheets)kinds.push('sheets');
  if(!kinds.length)return button;
  const wrap=mk('div','task-with-previews'+(compact?' compact-previews':''));
  const actions=mk('div','task-preview-buttons');
  wrap.classList.add('previews-'+kinds.length);
  for(const kind of kinds){
    const note=kind==='note', trigger=mk('button','task-preview-trigger',note?'i':'▦');
    trigger.type='button';trigger.setAttribute('aria-label',(note?'Lire la note':'Voir les tableurs')+' : '+t.title);
    trigger.setAttribute('aria-controls','taskPreview');trigger.setAttribute('aria-expanded','false');
    trigger.addEventListener('pointerenter',e=>{
      if(e.pointerType!=='mouse'||previewPinned)return;
      clearTimeout(previewTimer);showTaskPreview(trigger,t,kind,false);
    });
    trigger.addEventListener('pointerleave',deferTaskPreviewClose);
    trigger.onclick=e=>{
      if(previewTrigger===trigger&&previewPinned){closeTaskPreview();return;}
      showTaskPreview(trigger,t,kind,true);
      if(e.detail===0)taskPreview.querySelector('button')?.focus({preventScroll:true});
    };
    actions.append(trigger);
  }
  wrap.append(button,actions);return wrap;
}
function noteMagnifier(){
  const ns='http://www.w3.org/2000/svg', icon=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
  icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
  path.setAttribute('d','M16 10.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0Zm-1.6 3.9 5 5');
  icon.append(path);return icon;
}
function showTaskPreview(trigger,t,kind,pin){
  clearTimeout(previewTimer);
  if(previewTrigger===trigger){previewPinned=pin||previewPinned;return;}
  closeTaskPreview();
  if(doneDialog.contains(trigger))doneDialog.append(taskPreview);
  previewTrigger=trigger;previewPinned=pin;trigger.setAttribute('aria-expanded','true');
  const top=mk('div','task-preview-top'), close=mk('button','task-preview-close','×');
  close.type='button';close.setAttribute('aria-label','Fermer l’aperçu');
  close.onclick=()=>closeTaskPreview(true);
  if(kind==='note'){
    const expand=mk('button','task-preview-expand');
    expand.type='button';expand.title='Agrandir et modifier la note';
    expand.setAttribute('aria-label',expand.title);
    expand.setAttribute('aria-haspopup','dialog');expand.append(noteMagnifier());
    expand.onclick=()=>openLargeNote(t);
    const controls=mk('div','task-preview-note-actions');
    controls.append(close,expand);top.append(mk('strong','','Note'),controls);
  }else top.append(mk('strong','','Tableurs liés'),close);
  taskPreview.append(top);taskPreview.hidden=false;taskPreview.scrollTop=0;
  if(kind==='note'){
    const preview=mk('p','task-preview-note');
    renderTaskNote(preview,t.description,t.note_red);
    taskPreview.append(preview);
  }else void renderSheetPreviews(t,previewSeq);
  layoutTaskPreview();
}
async function renderSheetPreviews(t,seq){
  const message=mk('p','task-preview-hint','Chargement…');taskPreview.append(message);
  const path='/api/tasks/'+encodeURIComponent(t.id)+'/sheets';
  try{
    const sheets=await request(path);
    if(seq!==previewSeq)return;
    if(!Array.isArray(sheets)||!sheets.length){message.textContent='Aucun tableur lié.';return;}
    message.remove();
    const sheetList=mk('div','task-preview-list');
    for(const s of sheets){
      const open=mk('button','task-preview-sheet',s.title);
      open.type='button';
      open.append(mk('small','',s.rows+' lignes · '+s.cols+' colonnes'));
      open.onclick=()=>{closeTaskPreview();editor(t,s.id);};
      sheetList.append(open);
    }
    const sample=mk('div','task-preview-sample');
    taskPreview.append(sheetList,sample);
    layoutTaskPreview();
    // Load only the first table's data, and show a small read-only sample.
    const [sheet,math]=await Promise.all([request(path+'/'+encodeURIComponent(sheets[0].id)),import('./sheet-math.js')]);
    if(seq!==previewSeq)return;
    const table=mk('table','task-preview-grid'), body=mk('tbody');
    table.setAttribute('aria-label','Premières cellules de '+sheet.title);
    const get=math.sheetValues(sheet.cells);
    const spans=new Map(),covered=new Set();
    for(const [r,c,b,e] of sheet.layout?.merges??[]){
      spans.set(math.address(r,c),[Math.min(3,b+1)-r,Math.min(3,e+1)-c]);
      for(let i=r;i<=Math.min(2,b);i++)for(let j=c;j<=Math.min(2,e);j++)if(i!==r||j!==c)covered.add(math.address(i,j));
    }
    for(let r=0;r<Math.min(3,sheet.rows);r++){
      const row=mk('tr');
      for(let c=0;c<Math.min(3,sheet.cols);c++){
        const key=math.address(r,c);if(covered.has(key))continue;
        const value=get(key);
        const td=mk('td',sheet.headings.includes(key)?'sample-head':'',value.error??(value.value??''));
        math.applySheetStyle(td,sheet.layout?.styles?.[key],sheet.headings.includes(key));
        if(spans.has(key)){[td.rowSpan,td.colSpan]=spans.get(key);}
        row.append(td);
      }
      body.append(row);
    }
    table.append(body);
    sample.append(mk('small','','Aperçu · '+sheet.title),table);
    layoutTaskPreview();
  }catch{if(seq===previewSeq&&message.isConnected)message.textContent='Impossible de charger les tableurs.';}
}
taskPreview.addEventListener('pointerenter',()=>clearTimeout(previewTimer));
taskPreview.addEventListener('pointerleave',deferTaskPreviewClose);
taskPreview.addEventListener('focusin',()=>{clearTimeout(previewTimer);previewPinned=true;});
document.addEventListener('pointerdown',e=>{
  if(previewTrigger&&!taskPreview.contains(e.target)&&!e.target.closest('.task-preview-trigger'))closeTaskPreview();
});
document.addEventListener('keydown',e=>{
  if(previewTrigger&&e.key==='Escape'){e.preventDefault();closeTaskPreview(taskPreview.contains(document.activeElement));}
});
window.addEventListener('resize',()=>{if(previewTrigger)layoutTaskPreview();});
window.addEventListener('scroll',()=>{if(previewTrigger)layoutTaskPreview();},{passive:true});
function wires(){
  const svg=by('wires');svg.replaceChildren();
  if(list||priorityMode)return;
  const map=by('map').getBoundingClientRect(), c=by('crown').getBoundingClientRect();
  const x0=c.left+c.width/2-map.left, y0=c.bottom-map.top+5;
  for(const [i,lane] of [...by('branches').querySelectorAll('.lane')].entries()){
    const b=lane.getBoundingClientRect(), x1=b.left+b.width/2-map.left,y1=b.top-map.top, dy=y1-y0;
    for(const pulse of [false,true]){
      const p=document.createElementNS('http://www.w3.org/2000/svg','path');
      p.setAttribute('d','M '+x0+' '+y0+' C '+x0+' '+(y0+dy*.66)+', '+x1+' '+(y1-dy*.48)+', '+x1+' '+y1);
      p.setAttribute('stroke',lane.dataset.color);
      if(pulse){p.setAttribute('class','pulse');p.style.animationDelay=(-i*1.1)+'s';}
      svg.append(p);
    }
  }
}
function editor(t={},sheetId=null){
  if(saving||dialog.open)return;
  closeTaskPreview();
  selected=t.id?t:null;
  form.reset();
  for(const [k,d] of Object.entries({title:'',space:boardSpace,sector:'rp',owner:'none',priority:'normal',status:'todo',due:'',link:''}))field(k).value=t[k]??d;
  noteField.set(t.description,t.note_red);
  by('openLink').hidden=!selected?.link;
  if(selected?.link)by('openLink').href=selected.link;else by('openLink').removeAttribute('href');
  setDeleteCheck(false);
  by('removeTask').hidden=!selected;
  by('modalTitle').textContent=selected?'Modifier la tâche':boardSpace==='ideas'?'Nouvelle idée':'Nouvelle tâche';
  by('modalError').textContent='';
  const target=selected?by('modalTitle'):field('title');
  target.autofocus=true;
  dialog.showModal();target.focus({preventScroll:true});
  target.autofocus=false;
  document.dispatchEvent(new CustomEvent('atelier:task-editor',{detail:selected?{id:selected.id,title:selected.title,sheetId}:null}));
}
const draftOptions={trim:false};
const taskNoteExpand=by('taskNoteExpand');
taskNoteExpand.append(noteMagnifier());
taskNoteExpand.onclick=()=>{
  if(!dialog.open||saving)return;
  openLargeNote({title:field('title').value.trim(),...noteField.get(draftOptions)},true);
};
function openLargeNote(t,fromForm=false){
  if(noteDialog.open||(fromForm?!dialog.open:(!t.id||dialog.open)))return;
  largeTask=fromForm?null:t;
  largeFromForm=fromForm;
  by('noteDialogTitle').textContent=t.title||'Notes';
  by('noteDialogError').textContent='';
  by('noteDraftHint').hidden=!fromForm;
  by('saveLargeNote').textContent=fromForm?'Appliquer à la tâche':'Enregistrer la note';
  largeNote.set(t.description,t.note_red);
  noteBaseline=JSON.stringify(largeNote.get(draftOptions));
  if(!fromForm)closeTaskPreview(true);
  noteDialog.showModal();
  by('noteDialogTitle').focus({preventScroll:true});
}
function cancelLargeNote(){
  if(noteSaving)return;
  if(JSON.stringify(largeNote.get(draftOptions))!==noteBaseline&&!window.confirm('Fermer la note sans enregistrer ?'))return;
  noteDialog.close();
}
by('closeNoteDialog').onclick=by('cancelLargeNote').onclick=cancelLargeNote;
noteDialog.addEventListener('cancel',e=>{e.preventDefault();cancelLargeNote();});
noteDialog.addEventListener('close',()=>{
  if(noteDialog.open)return;
  const fromForm=largeFromForm;
  largeTask=null;largeFromForm=false;
  if(fromForm&&dialog.open)taskNoteExpand.focus({preventScroll:true});
  else if(!noteSaving)void reload();
});
by('saveLargeNote').onclick=async()=>{
  if(noteSaving)return;
  const draft=largeNote.get(draftOptions);
  if(largeFromForm&&dialog.open){
    noteField.set(draft.description,draft.note_red);
    noteDialog.close();
    return;
  }
  if(!largeTask)return;
  const error=by('noteDialogError'), save=by('saveLargeNote');
  const body=largeNote.get();
  if(JSON.stringify(draft)===noteBaseline){noteDialog.close();return;}
  noteSaving=true;save.disabled=true;error.textContent='';
  by('largeNoteInput').readOnly=true;by('largeNoteRed').disabled=true;
  try{
    await request('/api/tasks/'+encodeURIComponent(largeTask.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,rev:largeTask.rev})});
    if(loading){while(loading)await new Promise(r=>setTimeout(r,40));}
    await reload();
    noteDialog.close();
  }catch(err){error.textContent=err.message;}
  finally{noteSaving=false;save.disabled=false;by('largeNoteInput').readOnly=false;by('largeNoteRed').disabled=false;}
};
function banner(message){
  const elem=by('alert');elem.replaceChildren(document.createTextNode(message));
  const b=mk('button','','Réessayer');b.type='button';b.onclick=()=>reload();elem.append(b);elem.hidden=false;
}
async function request(path, options){
  const response=await fetch(path,{cache:'no-store',...options});
  let data;try{data=await response.json();}catch{throw new Error('Connexion au Site indisponible.');}
  if(!response.ok)throw new Error(data.error||'Connexion au tableau indisponible.');
  return data;
}
async function reload(){
  if(loading)return;
  loading=true;
  const status=by('sync');
  try{
    const next=await request('/api/tasks');
    if(!Array.isArray(next))throw new Error('Réponse inattendue du tableau.');
    const changed=!loaded||JSON.stringify(rows)!==JSON.stringify(next)||isAlert;
    rows=next;loaded=true;isAlert=false;
    status.textContent='Synchronisé';status.dataset.error='false';by('alert').hidden=true;
    if(changed)render();
  }catch(e){isAlert=true;status.textContent='Hors connexion';status.dataset.error='true';banner(e.message);}
  finally{loading=false;}
}
dialog.addEventListener('close',()=>{if(!saving)void reload();});
by('new').onclick=()=>editor({owner:owner==='all'?'none':owner});
for(const button of by('owners').querySelectorAll('button'))button.onclick=()=>pickOwner(button.dataset.owner);
for(const button of by('boardSpaces').querySelectorAll('button'))button.onclick=()=>pickSpace(button.dataset.space);
by('search').oninput=render;
by('statusFilter').onchange=()=>{
  if(by('statusFilter').value==='done'){urgentOnly=false;setDoneVisibility(false);}
  render();
};
by('quickDoing').onclick=()=>{
  const status=by('statusFilter');
  status.value=status.value==='doing'?'all':'doing';
  render();
};
by('quickUrgent').onclick=()=>{
  urgentOnly=!urgentOnly;
  const status=by('statusFilter');
  if(urgentOnly&&status.value==='done')status.value='all';
  render();
};
by('doneToggle').onclick=()=>{
  setDoneVisibility(!hideDone);
  const status=by('statusFilter');
  if((hideDone&&status.value==='done') || (!hideDone&&status.value!=='all'&&status.value!=='done'))status.value='all';
  render();
};
function syncView(){
  const map=by('map'), mode=by('mode'), sort=by('prioritySort');
  map.classList.toggle('list',list&&!priorityMode);
  map.classList.toggle('by-priority',priorityMode);
  map.setAttribute('aria-label',priorityMode?'Tâches classées par priorité':'Arbre des tâches');
  mode.setAttribute('aria-pressed',String(list&&!priorityMode));
  mode.textContent=(list||priorityMode)?'Vue arbre':'Vue liste';
  sort.setAttribute('aria-pressed',String(priorityMode));
}
function setPriority(value){
  priorityMode=value;
  try{localStorage.setItem('ivalis-priority-sort',value?'1':'0');}catch{}
  render();
}
by('mode').onclick=()=>{if(priorityMode){list=false;setPriority(false);}else{list=!list;render();}};
by('prioritySort').onclick=()=>setPriority(!priorityMode);
by('dismiss').onclick=by('cancel').onclick=()=>{if(!saving)dialog.close();};
function setDeleteCheck(open){
  by('deleteCheck').hidden=!open;
  by('editActions').hidden=open;
  by('modalError').textContent='';
  if(open){
    by('deletePrompt').textContent='Supprimer « '+selected.title+' » du tableau partagé ?';
    by('keepTask').focus();
  }else if(dialog.open&&selected){
    by('removeTask').focus();
  }
}
by('removeTask').onclick=()=>{if(selected&&!saving)setDeleteCheck(true);};
by('keepTask').onclick=()=>{if(!saving)setDeleteCheck(false);};
dialog.addEventListener('cancel',e=>{
  if(saving||!by('deleteCheck').hidden){e.preventDefault();if(!saving)setDeleteCheck(false);}
});
by('confirmDelete').onclick=async()=>{
  if(!selected||saving||by('deleteCheck').hidden)return;
  const {id,rev}=selected;
  const confirm=by('confirmDelete'), keep=by('keepTask');
  saving=true;confirm.disabled=true;keep.disabled=true;confirm.textContent='Suppression…';by('modalError').textContent='';
  try{
    await request('/api/tasks/'+id,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({rev})});
    dialog.close();
    if(loading){while(loading)await new Promise(r=>setTimeout(r,40));}
    rows=rows.filter(t=>t.id!==id);
    render();await reload();
  }catch(err){
    by('modalError').textContent=err.message;
  }finally{
    saving=false;confirm.disabled=false;keep.disabled=false;confirm.textContent='Confirmer la suppression';
  }
};
form.onsubmit=async e=>{
  e.preventDefault();if(saving||!by('deleteCheck').hidden)return;
  saving=true;by('save').disabled=true;by('save').textContent='Enregistrement…';by('modalError').textContent='';
  const body={...Object.fromEntries(new FormData(form)),...noteField.get()};if(selected)body.rev=selected.rev;
  try{
    await request(selected?'/api/tasks/'+selected.id:'/api/tasks',{method:selected?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    dialog.close();
    if(loading){while(loading)await new Promise(r=>setTimeout(r,40));}
    // Keep the selected owner filter after saving, even if the task leaves that view.
    if(body.status==='done'&&!urgentOnly&&by('statusFilter').value!=='doing'&&!hideDone&&by('statusFilter').value!=='done')by('statusFilter').value='all';
    if(by('search').value)by('search').value='';
    await reload();pickSpace(body.space);
  }catch(err){by('modalError').textContent=err.message;}
  finally{saving=false;by('save').disabled=false;by('save').textContent='Enregistrer';}
};
new ResizeObserver(wires).observe(by('map'));
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!dialog.open&&!noteDialog.open)reload();});
setInterval(()=>{if(!document.hidden&&!dialog.open&&!noteDialog.open)reload();},12000);
render();reload();

let readingNews=false;
const journalDate=new Intl.DateTimeFormat('fr-FR',{dateStyle:'long',timeZone:'UTC'});
async function loadJournal(){
  if(readingNews)return;
  readingNews=true;
  const status=by('newsStatus'), retry=by('newsRetry'), list=by('newsIssues');
  retry.hidden=true;
  status.textContent='Chargement…';status.hidden=false;
  try {
    const issues=await request('/api/news');
    if(!Array.isArray(issues))throw Error('Réponse inattendue.');
    const cards=[];
    for(const entry of issues){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)||!Number.isFinite(Date.parse(entry.date)))continue;
      const item=mk('li','journal-issue'), descriptor=mk('div','journal-edition');
      const time=mk('time','',journalDate.format(new Date(entry.date+'T00:00:00Z')));
      time.dateTime=entry.date;
      const fromMuse=entry.source==='muse';
      descriptor.append(mk('strong','',fromMuse?'Le rapport IA · Muse':'Le journal IA du dimanche'),time);
      if(!cards.length)descriptor.append(mk('span','journal-badge','Dernière édition'));
      const links=mk('div','journal-links'), url='/api/news/'+(fromMuse?'muse/':'')+entry.date+'.pdf';
      const open=mk('a','primary','Lire le PDF');open.href=url;
      const download=mk('a','journal-download','Télécharger');download.href=url+'?download=1';download.download='journal-ia-'+(fromMuse?'muse-':'')+entry.date+'.pdf';
      open.setAttribute('aria-label','Lire le PDF du '+time.textContent);
      download.setAttribute('aria-label','Télécharger le PDF du '+time.textContent);
      links.append(open,download);item.append(descriptor,links);cards.push(item);
    }
    list.replaceChildren(...cards);
    status.hidden=cards.length>0;
    status.textContent='Aucune édition pour l’instant. Les prochains journaux apparaîtront ici.';
  }catch{
    status.textContent='Impossible de charger les éditions pour l’instant.';
    retry.hidden=false;
  }finally{readingNews=false;}
}
function routeSection(){
  closeTaskPreview();
  const news=location.hash==='#actu', prompts=location.hash==='#prompts', patch=location.hash==='#patch-note', lore=location.hash==='#lore';
  const board=!news&&!prompts&&!patch&&!lore;
  if(!board&&doneDialog.open)doneDialog.close();
  by('boardView').hidden=!board;by('newsView').hidden=!news;by('promptsView').hidden=!prompts;by('patchView').hidden=!patch;by('loreView').hidden=!lore;by('new').hidden=!board;by('sync').hidden=!board;
  for(const [id,current] of [['boardNav',board],['newsNav',news],['promptsNav',prompts],['patchNav',patch],['loreNav',lore]]){
    if(current)by(id).setAttribute('aria-current','page');
    else by(id).removeAttribute('aria-current');
  }
  if(patch||lore)window.scrollTo(0,0);
  if(news)loadJournal();
  else if(board)requestAnimationFrame(wires);
}
by('newsRetry').onclick=loadJournal;
window.addEventListener('hashchange',routeSection);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&location.hash==='#actu')loadJournal();});
routeSection();

const recapDialog=by('recapDialog');
const recapDate=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Paris'});
const recapPatchDate=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',timeZone:'UTC'});
const recapKeys=['through','validationThrough','patchThrough'];
const zeroRecap=()=>({through:0,validationThrough:0,patchThrough:0});
let displayedRecap=zeroRecap(), dismissedRecap=zeroRecap(), pendingRecap=zeroRecap();
let recapLoading=false, recapDeferred=false, ackInFlight=false;
const hasRecap=state=>recapKeys.some(k=>state[k]>0);
const recapBlocked=()=>document.hidden||[dialog,noteDialog,by('promptDialog'),by('qDialog'),by('loreDialog'),doneDialog].some(d=>d.open);
async function saveRecapSeen(){
  if(!hasRecap(pendingRecap)||ackInFlight)return;
  ackInFlight=true;
  const snapshot={...pendingRecap};
  try{
    await request('/api/task-recap',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(snapshot),keepalive:true});
    for(const k of recapKeys)if(pendingRecap[k]===snapshot[k])pendingRecap[k]=0;
  }catch{/* Retry the acknowledgement when the app returns to the foreground. */}
  finally{ackInFlight=false;}
}
function recapTask(x){
  const li=mk('li','recap-item'), label=sectors.find(s=>s.id===x.sector)?.name;
  const when=new Date(x.created_at);
  const detail=[x.space==='ideas'?spaces.ideas:null,label,Number.isFinite(+when)?recapDate.format(when):null].filter(Boolean).join(' · ');
  li.append(mk('strong','',x.title),mk('small','',detail));return li;
}
function recapPatch(x){
  const li=mk('li','recap-item'), link=mk('a','','v'+x.version+' · '+x.title);
  link.href='#patch-note';
  link.onclick=()=>recapDialog.close();
  li.append(link,mk('small','',recapPatchDate.format(new Date(x.date))));return li;
}
function recapSection(section,list,items,render){
  by(section).hidden=!items.length;
  by(list).replaceChildren(...items.map(render));
}
async function checkRecap(){
  if(document.hidden||recapLoading||recapDialog.open)return;
  if(recapBlocked()){recapDeferred=true;return;}
  recapLoading=true;
  try{
    void saveRecapSeen();
    const data=await request('/api/task-recap');
    if(!Number.isSafeInteger(data?.through)||!Array.isArray(data?.items))return;
    const items=data.items.filter(x=>x.seq>dismissedRecap.through);
    const validated=(data.validated??[]).filter(x=>x.seq>dismissedRecap.validationThrough);
    const patches=(data.patches??[]).filter(x=>x.version>dismissedRecap.patchThrough);
    if(!(items.length||validated.length||patches.length))return;
    if(recapBlocked()){recapDeferred=true;return;}
    recapSection('recapNew','recapItems',items,recapTask);
    recapSection('recapValidated','recapValidatedItems',validated,recapTask);
    recapSection('recapPatches','recapPatchItems',patches,recapPatch);
    by('recapIntro').textContent=data.more?'La suite sera visible au prochain passage.':'Voici ce que tu as manqué.';
    by('recapContinue').textContent=by('boardView').hidden?'Continuer':'Aller au tableau';
    displayedRecap={through:items.length?data.through:0,validationThrough:validated.length?data.validationThrough:0,patchThrough:patches.length?data.patchThrough:0};
    by('recapSections').scrollTop=0;
    recapDeferred=false;
    recapDialog.showModal();
  }catch{/* Missing network or an older server must not block opening the board. */}
  finally{recapLoading=false;}
}
by('recapClose').onclick=by('recapContinue').onclick=()=>recapDialog.close();
recapDialog.addEventListener('close',()=>{
  if(!hasRecap(displayedRecap))return;
  for(const k of recapKeys){
    dismissedRecap[k]=Math.max(dismissedRecap[k],displayedRecap[k]);
    pendingRecap[k]=Math.max(pendingRecap[k],displayedRecap[k]);
  }
  displayedRecap=zeroRecap();
  void saveRecapSeen();
});
for(const modal of [dialog,noteDialog,by('promptDialog'),by('qDialog'),by('loreDialog'),doneDialog])modal.addEventListener('close',()=>{if(recapDeferred)void checkRecap();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkRecap();});
window.addEventListener('pageshow',()=>{void checkRecap();});
window.addEventListener('focus',()=>{void checkRecap();});
void checkRecap();
