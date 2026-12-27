const key='atelier-version';
const valid=version=>typeof version==='string' && /^[a-f0-9]{20}$/.test(version);

export function createUpdater({current, load, readURL, navigate, canRefresh}) {
  let pending=null, running=false, navigating=false;
  async function check() {
    if(running||navigating||!valid(current))return;
    running=true;
    try {
      const remote=await load();
      if(!valid(remote)){pending=null;return;}
      pending=remote===current?null:remote;
      if(!pending||!canRefresh())return;
      const next=new URL(readURL());
      if(next.searchParams.get(key)===pending)return; // avoid reload loops if an old page was returned
      next.searchParams.set(key,pending);
      navigating=true;
      try{navigate(next.href);}catch{navigating=false;}
    } catch { /* Continue using the current version if the network is unavailable. */ }
    finally {running=false;}
  }
  return {check};
}

if(typeof window!=='undefined'){
  const dialog=document.getElementById('dialog');
  const note=document.getElementById('noteDialog');
  const recap=document.getElementById('recapDialog');
  const prompts=document.getElementById('promptDialog');
  const questions=document.getElementById('qDialog');
  const lore=document.getElementById('loreDialog');
  const archives=document.getElementById('doneDialog');
  const sheet=document.getElementById('sheetDialog');
  const current=document.querySelector('meta[name="atelier-release"]')?.content;
  const page=new URL(location.href);
  if(valid(current)&&page.searchParams.get(key)===current){
    page.searchParams.delete(key);
    try{history.replaceState(history.state,'',page);}catch{}
  }
  const {check}=createUpdater({
    current,
    load:async()=>{
      const response=await fetch('/api/version',{cache:'no-store',signal:AbortSignal.timeout(6000)});
      return response.ok?(await response.json()).release:null;
    },
    readURL:()=>location.href,
    navigate:url=>location.replace(url),
    canRefresh:()=>!document.hidden&&!dialog?.open&&!note?.open&&!recap?.open&&!prompts?.open&&!sheet?.open&&!questions?.open&&!archives?.open&&!lore?.open
  });
  const whenVisible=()=>{if(!document.hidden)void check();};
  window.addEventListener('pageshow',whenVisible);
  window.addEventListener('focus',whenVisible);
  document.addEventListener('visibilitychange',whenVisible);
  dialog?.addEventListener('close',whenVisible);
  note?.addEventListener('close',whenVisible);
  recap?.addEventListener('close',whenVisible);
  prompts?.addEventListener('close',whenVisible);
  questions?.addEventListener('close',whenVisible);
  archives?.addEventListener('close',whenVisible);
  sheet?.addEventListener('close',whenVisible);
  lore?.addEventListener('close',whenVisible);
  whenVisible();
}
