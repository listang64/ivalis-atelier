export const loreSections=[
  ['world','Monde','◎'],['characters','Personnages','◇'],['monsters','Monstres','♞'],['scenarios','Scénarios','✧'],['other','Autre','○']
];
const scoreLabel=new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1});

export function isLoreAwaitingVote(idea){
  return idea.state==='active'&&idea.own_rating===null;
}

export function isLoreExpanded(idea,expanded){
  return isLoreAwaitingVote(idea)||expanded.has(idea.id);
}

function mountLore(){
  const $=id=>document.getElementById(id);
  const tree=$('loreTree'),form=$('loreForm'),modal=$('loreDialog'),status=$('loreStatus'),retry=$('loreRetry');
  let model=null,archived=false,sending=false,loading=null;
  const expanded=new Set();
  const visible=()=>location.hash==='#lore'&&!document.hidden;
  function el(tag,text,cls){
    const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;
    return node;
  }
  function button(text,handler,cls){
    const b=el('button',text,cls);b.type='button';b.addEventListener('click',handler);return b;
  }
  async function api(path='',method='GET',body){
    const options={method,cache:'no-store',signal:AbortSignal.timeout(12000)};
    if(body){options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(body);}
    const res=await fetch('/api/lore'+path,options);
    const data=await res.json().catch(()=>null);
    if(!res.ok||!data)throw Error(data?.error||'Carnet Lore indisponible. Réessaie.');
    return data;
  }
  function message(text,retryFetch=false){
    status.textContent=text;
    retry.hidden=!retryFetch;
  }
  function card(idea){
    const li=el('li',null,'lore-card');li.dataset.idea=idea.id;
    li.dataset.tone=idea.average>=4.5?'top':idea.average>=3.5?'high':idea.average>=2.5?'mid':idea.average>=1.5?'low':'bottom';
    const awaiting=isLoreAwaitingVote(idea);
    if(awaiting){
      li.classList.add('lore-awaiting');
      const ns='http://www.w3.org/2000/svg';
      const outline=document.createElementNS(ns,'svg');
      outline.classList.add('lore-outline');
      outline.setAttribute('aria-hidden','true');
      outline.setAttribute('focusable','false');
      const line=document.createElementNS(ns,'rect');
      outline.append(line);li.append(outline);
    }
    const body=el('div',null,'lore-card-body');body.id='lore-body-'+idea.id;
    const heading=el('h3',null,'lore-card-heading');
    const head=el(awaiting?'span':'button',null,'lore-card-head');
    const score=el('span',scoreLabel.format(idea.average)+' / 5','lore-score');
    score.setAttribute('aria-label','Moyenne : '+score.textContent);
    head.append(el('span',idea.title,'lore-card-title'),score);
    if(!awaiting){
      head.type='button';
      head.setAttribute('aria-controls',body.id);
      const chevron=el('span',null,'lore-chevron');chevron.setAttribute('aria-hidden','true');
      head.append(chevron);
      const sync=()=>{
        const open=isLoreExpanded(idea,expanded);
        body.hidden=!open;head.setAttribute('aria-expanded',String(open));
      };
      head.addEventListener('click',()=>{
        if(expanded.has(idea.id))expanded.delete(idea.id);else expanded.add(idea.id);
        sync();
      });
      sync();
    }
    heading.append(head);
    li.append(heading);
    body.append(el('p','Proposée par '+idea.author,'lore-byline'));
    if(idea.details)body.append(el('p',idea.details,'lore-details'));
    body.append(el('p',idea.vote_count+' vote'+(idea.vote_count===1?'':'s')+(awaiting?' · À noter':''),'lore-vote-count'));
    if(!archived){
      const group=el('div',null,'lore-vote-buttons');group.setAttribute('role','group');group.setAttribute('aria-label','Ta note pour « '+idea.title+' »');
      for(let rating=1;rating<=5;rating++){
        const vote=button(rating,()=>mutate(idea,'vote',rating));
        vote.dataset.vote=String(rating);
        vote.setAttribute('aria-label',rating+' sur 5');
        vote.setAttribute('aria-pressed',String(idea.own_rating===rating));
        group.append(vote);
      }
      body.append(group);
    }
    const actions=el('div',null,'lore-card-actions');
    const archive=button(archived?'Restaurer':'Archiver',()=>mutate(idea,archived?'restore':'archive'));
    archive.setAttribute('aria-label',(archived?'Restaurer':'Archiver')+' « '+idea.title+' »');
    const remove=button('Supprimer',()=>{if(!sending&&window.confirm('Supprimer « '+idea.title+' » ? Pour la garder de côté, utilise plutôt les archives.'))void mutate(idea,'delete');},'danger-subtle');
    remove.setAttribute('aria-label','Supprimer « '+idea.title+' »');
    actions.append(archive,remove);body.append(actions);li.append(body);return li;
  }
  function render(){
    const items=model?.ideas??[];
    const n=items.filter(i=>i.state==='archived').length;
    $('loreActive').setAttribute('aria-pressed',String(!archived));
    $('loreArchived').setAttribute('aria-pressed',String(archived));
    $('loreActive').classList.toggle('active',!archived);
    $('loreArchived').classList.toggle('active',archived);
    $('loreArchived').textContent=n?'Archives ('+n+')':'Archives';
    $('loreNew').disabled=!model;
    if(!model){tree.replaceChildren();return;}
    const fragment=document.createDocumentFragment();
    for(const [key,label,icon] of loreSections){
      const lane=el('section',null,'lore-branch');
      lane.setAttribute('aria-labelledby','lore-'+key);
      const subset=items.filter(i=>i.category===key&&i.state===(archived?'archived':'active'))
        .sort((a,b)=>b.average-a.average||b.vote_count-a.vote_count);
      const head=el('header',null,'lore-branch-head');
      const marker=el('span',icon,'lore-branch-icon');marker.setAttribute('aria-hidden','true');
      const heading=el('h2',label);heading.id='lore-'+key;
      head.append(marker,heading,el('span',subset.length,'lore-branch-count'));
      lane.append(head);
      if(subset.length){
        const list=el('ol',null,'lore-bubbles');list.append(...subset.map(card));lane.append(list);
      }else lane.append(el('p',archived?'Aucune idée archivée.':'Pas encore d’idée.','lore-empty'));
      fragment.append(lane);
    }
    tree.replaceChildren(fragment);
  }
  async function refresh(force=false){
    if(!visible()||(!force&&(sending||modal.open)))return;
    if(loading){
      if(!force)return loading;
      await loading;
    }
    loading=(async()=>{
      try{
        const data=await api();
        if(force||JSON.stringify(model)!==JSON.stringify(data)){model=data;render();}
        if(!retry.hidden||status.textContent==='Chargement…')message('');
      }catch(e){message(e.message||'Impossible de charger le Lore.',true);}
      finally{loading=null;}
    })();
    return loading;
  }
  function busy(value){sending=value;tree.setAttribute('aria-busy',String(value));}
  async function mutate(idea,action,rating){
    if(sending)return;
    busy(true);message('');
    try{
      await api('/'+idea.id,action==='delete'?'DELETE':'PATCH',action==='delete'?undefined:{action,rating});
      if(action!=='vote')expanded.delete(idea.id);
      await refresh(true);
      if(retry.hidden)message({vote:'Note enregistrée.',archive:'Idée archivée.',restore:'Idée restaurée.',delete:'Idée supprimée.'}[action]);
      if(action==='vote'){
        const current=[...tree.querySelectorAll('[data-idea]')].find(el=>el.dataset.idea===idea.id);
        const body=current?.querySelector('.lore-card-body');
        const target=body?.hidden?current.querySelector('button.lore-card-head'):body?.querySelector('[data-vote="'+rating+'"]');
        target?.focus({preventScroll:true});
      }else (archived?$('loreArchived'):$('loreActive')).focus({preventScroll:true});
    }catch(e){
      await refresh(true);
      message(e.message||'Impossible d’enregistrer ce changement.',true);
    }finally{busy(false);}
  }
  $('loreActive').onclick=()=>{archived=false;message('');render();};
  $('loreArchived').onclick=()=>{archived=true;message('');render();};
  retry.onclick=()=>void refresh();
  $('loreNew').onclick=()=>{
    if(!model||sending)return;
    form.reset();$('loreFormError').hidden=true;$('loreAuthor').textContent='Proposée par '+model.author;
    modal.showModal();form.elements.title.focus();
  };
  $('loreClose').onclick=()=>{if(!sending)modal.close();};
  modal.addEventListener('cancel',e=>{if(sending)e.preventDefault();});
  form.onsubmit=async e=>{
    e.preventDefault();if(sending||!form.reportValidity())return;
    if(!form.elements.title.value.trim()){form.elements.title.value='';form.reportValidity();return;}
    const error=$('loreFormError');error.hidden=true;
    const input=Object.fromEntries(new FormData(form));input.rating=Number(input.rating);
    busy(true);$('loreSubmit').disabled=true;
    try{
      await api('','POST',input);
      archived=false;modal.close();render();await refresh(true);
      if(retry.hidden)message('Idée ajoutée et notée.');
    }catch(err){error.textContent=err.message||'Impossible d’ajouter l’idée.';error.hidden=false;}
    finally{busy(false);$('loreSubmit').disabled=false;}
  };
  for(const event of ['hashchange','pageshow','focus'])window.addEventListener(event,()=>void refresh());
  document.addEventListener('visibilitychange',()=>void refresh());
  void refresh();
}

if(typeof document!=='undefined')mountLore();
