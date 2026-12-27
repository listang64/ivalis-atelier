// Prompts are text-only; clipboard output never includes attachment links.
export function promptList(bubbles,groups=[]){
  const names=new Map(groups.map(({id,name})=>[id,name]));
  return bubbles.map(({text,group=null},index)=>{
    // Two empty lines between blocks; one heading per group block.
    const startsBlock=index===0||(bubbles[index-1].group??null)!==group;
    const separator=index===0?'':startsBlock?'\n\n\n':'\n';
    const name=startsBlock&&names.get(group);
    return separator+(name?name+' :\n':'')+'- '+text.split(/\r?\n/).join('\n  ');
  }).join('');
}

if(typeof window!=='undefined'){
  const by=id=>document.getElementById(id);
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const button=(label,fn)=>{const b=el('button','',label);b.type='button';b.onclick=fn;return b;};
  const modal=by('promptDialog'), form=by('promptForm'), status=by('promptNotice');
  const input=by('promptText'), name=by('promptName'), folder=by('promptFolder');
  const saveButton=by('promptSave'), error=by('promptError'), confirm=by('promptConfirm');
  const retry=by('promptRetry'), collapsed=new Set(), marked=new Set();
  const labels={nico:'Nico',ben:'Ben'};
  let data=null, selecting=false, mode=null, working=false, loading=false, conflict=false;
  async function api(options){
    const r=await fetch('/api/prompts',{cache:'no-store',signal:AbortSignal.timeout(10000),...options});
    const result=await r.json().catch(()=>({}));
    if(!r.ok)throw Object.assign(Error(result.error||'Le carnet est indisponible.'),{status:r.status});
    if(!Array.isArray(result.groups)||!Array.isArray(result.bubbles)||!Number.isSafeInteger(result.rev))throw Error('Le carnet est indisponible.');
    return result;
  }
  async function load(refresh=false){
    if(loading||working||modal.open)return;
    loading=true;
    if(!data)status.textContent='Chargement…';
    try{
      const latest=await api();
      if(working||modal.open||(data&&latest.rev<data.rev))return;
      retry.hidden=true;
      if(!data||latest.rev!==data.rev){
        if(data){
          marked.clear();
          status.textContent='Le carnet a été mis à jour.';
        }else status.textContent='';
        data=latest;
        render();
      }else if(!refresh||status.textContent.startsWith('Impossible'))status.textContent='';
    }catch{status.textContent='Impossible de charger le carnet. Réessaie dans un instant.';retry.hidden=false;}
    finally{loading=false;}
  }
  const inGroup=id=>data.bubbles.filter(b=>b.group===id);
  function ordered(){
    if(!data)return [];
    return Object.keys(labels).flatMap(space=>[
      ...data.bubbles.filter(b=>b.space===space&&!b.group),
      ...data.groups.filter(g=>g.space===space).flatMap(g=>inGroup(g.id))
    ]);
  }
  const picked=()=>ordered().filter(b=>marked.has(b.id));
  const distinctSpace=bubbles=>bubbles[0]&&bubbles.every(b=>b.space===bubbles[0].space)?bubbles[0].space:null;
  function setMarked(bubbles,checked){
    for(const b of bubbles)if(checked)marked.add(b.id);else marked.delete(b.id);
    updateControls();
  }
  function checkbox(title,ids,fn){
    const wrap=el('label','prompt-check'), box=el('input');box.type='checkbox';
    box.setAttribute('aria-label',title);
    box.onchange=()=>fn(box.checked);
    wrap.append(box);
    wrap.dataset.ids=ids.join(',');
    return wrap;
  }
  function bubble(b){
    const card=el('article','prompt-bubble');
    card.dataset.bubble=b.id;
    card.append(checkbox('Sélectionner le prompt : '+b.text.slice(0,75),[b.id],v=>setMarked([b],v)));
    const copy=el('div','prompt-copytext');
    copy.append(el('span','prompt-dash','–'),el('p','',b.text));
    copy.firstChild.setAttribute('aria-hidden','true');
    const edit=button('Modifier',()=>editBubble(b.space,b.group,b));
    edit.className='prompt-edit';edit.setAttribute('aria-label','Modifier le prompt : '+b.text.slice(0,75));
    card.append(copy,edit);return card;
  }
  function group(g){
    const panel=el('section','prompt-group'), bar=el('div','prompt-group-bar'), members=inGroup(g.id);
    const select=checkbox('Sélectionner le groupe : '+g.name,members.map(b=>b.id),v=>setMarked(members,v));
    const details=el('div','prompt-group-items');
    details.id='group-'+g.id;
    const toggle=button('',()=>{
      if(collapsed.has(g.id))collapsed.delete(g.id);else collapsed.add(g.id);
      show();
    });
    toggle.className='prompt-group-toggle';toggle.setAttribute('aria-controls',details.id);
    toggle.append(el('strong','',g.name),el('span','',members.length+' prompt'+(members.length===1?'':'s')),el('span','prompt-fold',''));
    function show(){
      const open=!collapsed.has(g.id);
      details.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
      toggle.lastChild.textContent=open?'Replier':'Déplier';
    }
    const edit=button('Gérer',()=>editGroup(g));edit.className='prompt-edit';
    edit.setAttribute('aria-label','Gérer le groupe : '+g.name);
    const add=button('＋ Ajouter au groupe',()=>editBubble(g.space,g.id));add.className='prompt-group-add';
    details.append(...members.map(bubble),add);
    bar.append(select,toggle,edit);panel.append(bar,details);show();
    return panel;
  }
  function render(){
    for(const space of Object.keys(labels)){
      const wrap=by('prompt'+labels[space]);
      const nodes=[
        ...data.bubbles.filter(b=>b.space===space&&!b.group).map(bubble),
        ...data.groups.filter(g=>g.space===space).map(group)
      ];
      wrap.replaceChildren(...(nodes.length?nodes:[el('p','prompt-empty','Aucun prompt pour le moment.')]));
    }
    updateControls();
  }
  function updateControls(){
    const selected=picked(), count=selected.length, space=distinctSpace(selected);
    by('promptSelect').disabled=!data||working;
    by('promptSelect').textContent=selecting?'Terminer la sélection':'Sélectionner';
    by('promptSelect').setAttribute('aria-pressed',String(selecting));
    by('promptBulk').hidden=!selecting;
    by('promptCount').textContent=count+' sélectionné'+(count===1?'':'s')+(count>1&&!space?' · 2 espaces':'');
    for(const p of Object.values(labels))by('promptAdd'+p).disabled=!data||working||selecting;
    for(const action of ['Copy','Cut','Delete'])by('prompt'+action).disabled=working||count===0;
    by('promptGroup').disabled=working||count<2||!space;
    by('promptGroup').title=count>1&&!space?'Sélectionne des prompts du même espace pour les regrouper.':'';
    for(const wrap of document.querySelectorAll('.prompt-check')){
      const ids=wrap.dataset.ids.split(',');
      const chosen=ids.filter(id=>marked.has(id)).length, box=wrap.firstChild;
      wrap.hidden=!selecting;
      box.checked=chosen===ids.length;
      box.indeterminate=chosen>0&&chosen<ids.length;
      box.disabled=working;
    }
    for(const node of document.querySelectorAll('.prompt-bubble'))node.classList.toggle('is-marked',marked.has(node.dataset.bubble));
    for(const b of document.querySelectorAll('.prompt-edit,.prompt-group-add'))b.hidden=selecting;
  }
  function open(spec){
    if(!data||working||modal.open)return;
    mode=spec;conflict=false;error.textContent='';form.reset();
    const writing=spec.kind==='bubble', grouping=['newGroup','rename'].includes(spec.kind);
    const removing=['cut','delete'].includes(spec.kind), manual=spec.kind==='manual';
    form.querySelectorAll('.prompt-ungroup').forEach(n=>n.remove());
    by('promptDialogTitle').textContent={
      bubble:spec.bubble?'Modifier le prompt':'Nouveau prompt · '+labels[spec.space],
      newGroup:'Nommer le groupe',rename:'Gérer le groupe',
      cut:'Couper la sélection ?',delete:'Supprimer la sélection ?',manual:'Copier le texte'
    }[spec.kind];
    by('promptNameLabel').hidden=!grouping;name.required=grouping;
    by('promptTextLabel').hidden=!writing&&!manual;input.required=writing;input.readOnly=manual;
    by('promptFolderLabel').hidden=!writing;
    confirm.hidden=!removing&&!manual;
    const count=spec.items?.length;
    confirm.textContent=manual?'Le navigateur n’a pas autorisé la copie automatique. Le texte est sélectionné : utilise « Copier ». Rien n’a été retiré du carnet.':
      removing?count+' prompt'+(count>1?'s seront retirés':' sera retiré')+' du carnet partagé.'+(spec.kind==='cut'?' Le retrait se fait seulement si la copie réussit.':''):'';
    saveButton.hidden=manual;
    saveButton.disabled=false;saveButton.className=removing?'danger-solid':'primary';
    saveButton.textContent=spec.kind==='cut'?'Copier et retirer':spec.kind==='delete'?'Confirmer la suppression':'Enregistrer';
    if(grouping)name.value=spec.group?.name??'';
    if(writing){
      input.value=spec.bubble?.text??'';
      const opts=[el('option','','Aucun groupe')];opts[0].value='';
      for(const g of data.groups.filter(g=>g.space===spec.space)){
        const o=el('option','',g.name);o.value=g.id;opts.push(o);
      }
      folder.replaceChildren(...opts);folder.value=spec.initialGroup??'';
    }
    if(spec.kind==='rename'){
      const ungroup=button('Dégrouper',()=>mutate(next=>{
        for(const b of next.bubbles)if(b.group===spec.group.id)b.group=null;
      },'Groupe dissocié. Les prompts sont conservés.'));
      ungroup.className='prompt-ungroup';saveButton.parentElement.prepend(ungroup);
    }
    if(manual)input.value=spec.text;
    modal.showModal();
    (grouping?name:writing||manual?input:by('promptCancel')).focus();
    if(manual)input.select();
  }
  const editBubble=(space,initialGroup,bubble)=>open({kind:'bubble',space,initialGroup,bubble});
  const editGroup=group=>open({kind:'rename',group});
  function lock(value){
    working=value;
    saveButton.disabled=value||conflict;
    by('promptCancel').disabled=value;by('promptClose').disabled=value;
    const ungroup=form.querySelector('.prompt-ungroup');if(ungroup)ungroup.disabled=value||conflict;
    updateControls();
  }
  async function mutate(fn,feedback,alreadyCopied=false){
    if(working||conflict)return;
    lock(true);error.textContent='';
    const next=structuredClone(data);
    try{
      fn(next);
      next.groups=next.groups.filter(g=>next.bubbles.some(b=>b.group===g.id));
      data=await api({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)});
      marked.clear();selecting=false;
      modal.close();render();status.textContent=feedback;
    }catch(e){
      conflict=e.status===409;
      error.textContent=(alreadyCopied?'Texte copié. Retrait non confirmé. ':'')+
        (conflict?'Le carnet a été modifié ailleurs. Ferme cette fenêtre pour l’actualiser.':e.message);
    }finally{lock(false);}
  }
  async function clipboard(text){
    try{
      if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return true;}
    }catch{}
    try{
      const tmp=el('textarea','prompt-clipboard');tmp.value=text;tmp.readOnly=true;
      (modal.open?modal:document.body).append(tmp);tmp.select();tmp.setSelectionRange(0,text.length);
      try{return document.execCommand('copy');}finally{tmp.remove();}
    }catch{return false;}
  }
  async function copyOnly(){
    const items=picked();if(!items.length||working)return;
    const text=promptList(items,data.groups);
    if(await clipboard(text))status.textContent='Sélection copiée dans le presse-papier.';
    else open({kind:'manual',text});
  }
  form.onsubmit=async e=>{
    e.preventDefault();if(working||!mode||conflict)return;
    const spec=mode;
    if(spec.kind==='bubble'){
      const text=input.value.trim(), group=folder.value||null;
      if(!text){error.textContent='Écris un prompt avant de l’enregistrer.';input.focus();return;}
      await mutate(next=>{
        if(spec.bubble)Object.assign(next.bubbles.find(b=>b.id===spec.bubble.id),{text,group});
        else next.bubbles.push({id:crypto.randomUUID(),space:spec.space,text,group});
        if(group)collapsed.delete(group);
      },spec.bubble?'Prompt modifié.':'Prompt ajouté.');
    }else if(['newGroup','rename'].includes(spec.kind)){
      const value=name.value.trim();if(!value){error.textContent='Donne un nom au groupe.';name.focus();return;}
      await mutate(next=>{
        if(spec.kind==='rename')next.groups.find(g=>g.id===spec.group.id).name=value;
        else{
          const id=crypto.randomUUID(), chosen=new Set(spec.items.map(b=>b.id));
          next.groups.push({id,space:spec.space,name:value});
          for(const b of next.bubbles)if(chosen.has(b.id))b.group=id;
        }
      },spec.kind==='rename'?'Groupe renommé.':'Groupe créé.');
    }else if(['cut','delete'].includes(spec.kind)){
      const cut=spec.kind==='cut';
      if(cut){
        const text=promptList(spec.items,data.groups);lock(true);
        const copied=await clipboard(text);
        lock(false);
        if(!copied){modal.close();open({kind:'manual',text});return;}
      }
      const ids=new Set(spec.items.map(b=>b.id));
      await mutate(next=>{next.bubbles=next.bubbles.filter(b=>!ids.has(b.id));},
        cut?'Sélection copiée et retirée du carnet.':'Sélection supprimée.',cut);
    }
  };
  by('promptSelect').onclick=()=>{selecting=!selecting;marked.clear();updateControls();};
  by('promptAddNico').onclick=()=>editBubble('nico');
  by('promptAddBen').onclick=()=>editBubble('ben');
  by('promptCopy').onclick=copyOnly;
  by('promptDelete').onclick=()=>open({kind:'delete',items:picked()});
  by('promptCut').onclick=()=>open({kind:'cut',items:picked()});
  by('promptGroup').onclick=()=>{
    const items=picked(), space=distinctSpace(items);
    if(space&&items.length>=2)open({kind:'newGroup',items,space});
  };
  by('promptCancel').onclick=by('promptClose').onclick=()=>{if(!working)modal.close();};
  modal.addEventListener('cancel',e=>{if(working)e.preventDefault();});
  modal.addEventListener('close',()=>{if(!modal.open&&conflict){conflict=false;void load(true);}});
  retry.onclick=()=>load(true);
  const refresh=()=>{if(location.hash==='#prompts'&&!document.hidden)void load(true);};
  window.addEventListener('hashchange',refresh);
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',refresh);
  setInterval(refresh,20000);
  refresh();
}
