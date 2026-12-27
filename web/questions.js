export function questionText(group){
  return [group.title,...group.questions.map((q,i)=>
    (i+1)+'. '+q+'\nRéponse\n'+group.answers[i])].join('\n\n');
}

if(typeof window!=='undefined'){
  const by=id=>document.getElementById(id);
  const el=(tag,cls='',text='')=>{
    const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
  };
  const button=(label,fn,cls)=>{
    const b=el('button',cls,label);b.type='button';b.onclick=fn;return b;
  };
  const dialog=by('qDialog'),body=by('qBody'),actions=by('qActions'),status=by('qStatus'),list=by('qGroups');
  let group=null,index=0,dirty=false,busy=false,download='',listSequence=0;
  const path='/api/questions';
  async function api(url,method='GET',data){
    const res=await fetch(url,{method,cache:'no-store',signal:AbortSignal.timeout(15000),
      ...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
    const result=await res.json();
    if(!res.ok)throw Object.assign(new Error(result.error),{status:res.status});
    return result;
  }
  function say(message='',error=false){
    status.textContent=message;status.classList.toggle('error',error);
  }
  function screen(kicker,title,done=false){
    by('qKicker').textContent=kicker;by('qTitle').textContent=title;
    dialog.classList.toggle('done',done);
    body.replaceChildren();actions.replaceChildren();say();dialog.scrollTop=0;
    if(download){URL.revokeObjectURL(download);download='';}
  }
  async function run(fn){
    if(busy)return;
    busy=true;say();
    const controls=[...dialog.querySelectorAll('button,input,textarea')];
    controls.forEach(n=>n.disabled=true);
    try{await fn();}
    catch(e){
      say(e.status?e.message:'Connexion interrompue. Réessaie sans fermer cette fenêtre.',true);
      if(e.status===409||e.status===404){
        if(group&&dirty){
          fallback(questionText(group));
          actions.replaceChildren(button('Fermer sans enregistrer',()=>dialog.close()));
        }else actions.replaceChildren(button('Fermer',()=>dialog.close()));
      }
    }finally{
      controls.forEach(n=>n.disabled=false);
      busy=false;
    }
  }
  async function refresh(){
    if(location.hash!=='#prompts'||document.hidden||dialog.open)return;
    const seq=++listSequence;
    try{
      const data=await api(path);
      if(seq!==listSequence||dialog.open)return;
      by('qWarning').hidden=true;
      const signature=JSON.stringify(data);
      if(list.dataset.signature===signature)return;
      list.dataset.signature=signature;
      list.replaceChildren(...data.map(g=>{
        const done=!!g.completed_at;
        const b=button('',()=>openGroup(g),'q-chip'+(done?' done':''));
        const badge=el('i','',done?'✓':'?');badge.setAttribute('aria-hidden','true');
        const text=el('span');
        text.append(el('strong','',g.title),el('small','',(done?'Répondu':'En attente')+' · '+g.answered+'/'+g.count));
        b.title=g.title;b.append(badge,text);return b;
      }));
    }catch{if(seq===listSequence)by('qWarning').hidden=false;}
  }
  function create(){
    screen('MES QUESTIONS','Nouveau groupe');
    const title=el('input');title.maxLength=80;title.placeholder='Ex. Voyage et exploration';
    const lines=el('textarea');lines.rows=6;lines.placeholder='Une question par ligne';
    const a=el('label','','Nom du groupe'),b=el('label','','Questions');
    a.append(title);b.append(lines);
    body.append(a,b,el('p','q-help','Une question par ligne, jusqu’à 30. Ces questions et tes réponses sont privées, même dans le carnet partagé.'));
    actions.append(button('Annuler',()=>dialog.close()),button('Créer le groupe',()=>{
      const questions=lines.value.split('\n').map(q=>q.trim()).filter(Boolean);
      if(!title.value.trim()||!questions.length){say('Ajoute un nom et au moins une question.',true);return;}
      void run(async()=>{
        await api(path,'POST',{title:title.value.trim(),questions});
        dialog.close();list.dataset.signature='';
        by('qAdd').focus();
      });
    },'primary'));
    dialog.showModal();title.focus();
  }
  function openGroup(g){
    screen('MES QUESTIONS',g.title);dialog.showModal();
    void run(async()=>{
      group=await api(path+'/'+g.id);
      if(group.completed_at){summary();return;}
      index=group.answers.findIndex(a=>!a.trim());
      if(index===-1)index=group.questions.length-1;
      step();
    });
  }
  async function save(complete=false){
    if(!dirty&&!complete)return;
    group=await api(path+'/'+group.id,'PUT',{rev:group.rev,answers:group.answers,complete});
    dirty=false;
  }
  function step(){
    const total=group.questions.length,last=index===total-1;
    screen('MES QUESTIONS',group.title);
    const step=el('div','q-step','Question '+(index+1)+' sur '+total);
    const progress=el('progress');progress.max=total;progress.value=index+1;progress.setAttribute('aria-label','Progression');
    step.append(progress);
    const question=el('p','q-message',group.questions[index]);question.id='qCurrent';
    const label=el('label','','Ta réponse');
    const answer=el('textarea');answer.rows=5;answer.maxLength=6000;answer.value=group.answers[index];
    answer.setAttribute('aria-describedby',question.id);answer.placeholder='Écris ta réponse ici…';
    answer.oninput=()=>{group.answers[index]=answer.value;dirty=true;say();};
    label.append(answer);body.append(step,question,label,el('p','q-help','Brouillon enregistré à chaque changement de question et à la fermeture de cette fenêtre.'));
    if(index)actions.append(button('Précédente',()=>move(-1),'previous'));
    actions.append(button('Enregistrer et fermer',close),button(last?'Valider les réponses':'Suivante',()=>move(1),'primary'));
    answer.focus({preventScroll:true});
  }
  function move(delta){
    const next=index+delta,finish=next===group.questions.length;
    if(delta>0&&!group.answers[index].trim()){
      say('Écris ta réponse avant de continuer.',true);body.querySelector('textarea').focus();return;
    }
    void run(async()=>{
      const missing=group.answers.findIndex(a=>!a.trim());
      if(finish&&missing<0){
        await save(true);summary();return;
      }
      await save();index=finish?missing:next;step();
    });
  }
  function fallback(text){
    const area=el('textarea');area.value=text;area.readOnly=true;
    area.setAttribute('aria-label','Texte à copier');area.rows=6;
    body.append(area);area.focus();area.select();
  }
  function summary(){
    screen('✓ RÉPONSES VALIDÉES',group.title,true);
    const text=questionText(group);
    const copy=button('Copier les questions et réponses',async()=>{
      try{await navigator.clipboard.writeText(text);say('Texte copié. Tu peux le coller dans ton IA.');}
      catch{if(dialog.open&&!body.querySelector('textarea'))fallback(text);say('Sélectionne et copie le texte ci-dessus.');}
    },'primary');
    const link=el('a','','Exporter en .txt');
    download=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    link.href=download;link.download='Ivalis - '+group.title.replace(/[^\p{L}\p{N} _-]/gu,'')+'.txt';
    const tools=el('div','actions');tools.append(link,copy);body.append(tools);
    group.questions.forEach((q,i)=>{
      const item=el('div');item.append(el('p','q-message',(i+1)+'. '+q),el('p','q-response',group.answers[i]));body.append(item);
    });
    actions.append(button('Supprimer le groupe',confirmDelete,'danger-subtle'),button('Fermer',close));
    copy.focus({preventScroll:true});
  }
  function confirmDelete(){
    screen('SUPPRESSION',group.title);
    body.append(el('p','','Supprimer définitivement cette bulle et toutes ses réponses ? Pense à exporter ton texte avant de continuer.'));
    const cancel=button('Annuler',summary);
    actions.append(cancel,button('Confirmer la suppression',()=>run(async()=>{
      await api(path+'/'+group.id,'DELETE',{rev:group.rev});dialog.close();
    }),'danger-solid'));
    cancel.focus();
  }
  function close(){
    if(busy)return;
    if(!dirty){dialog.close();return;}
    void run(async()=>{await save();dialog.close();});
  }
  by('qClose').onclick=close;by('qAdd').onclick=create;by('qRetry').onclick=refresh;
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('close',()=>{
    group=null;dirty=false;screen('','');void refresh();
  });
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  for(const event of ['focus','hashchange'])window.addEventListener(event,refresh);
  document.addEventListener('visibilitychange',refresh);setInterval(refresh,20000);void refresh();
}
