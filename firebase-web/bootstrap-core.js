import {createAPI} from './api.js';
import {store,auth,connectGoogle,logout,observe,resolveRole} from './store.js';
import {renderPatchNotes} from '../patch-notes.mjs';
import {installMuseUI} from './muse-ui.js';
export function start(loadModules){
 const nativeFetch=window.fetch.bind(window),gate=document.getElementById('accessGate'),status=document.getElementById('accessStatus'),sign=document.getElementById('accessLogin'),exit=document.getElementById('accessLogout'),root=document.getElementById('privateApp');
 const ask=document.getElementById('accessOther');let launched=false,launching=false;
 const base=new URL('./',location.href);sign.onclick=async()=>{sign.disabled=true;status.textContent='Connexion Google…';try{await connectGoogle();}catch(e){status.textContent=e.code==='auth/popup-blocked'?'Autorise la fenêtre de connexion Google puis réessaie.':'Connexion Google non terminée. Réessaie.';}finally{sign.disabled=false;}};
 ask.onclick=async()=>{await logout();status.textContent='Choisis le compte Google autorisé.';};exit.onclick=async()=>{await logout();location.reload();};
 observe(async user=>{
  if(!user){if(launched){location.reload();return;}gate.hidden=false;root.hidden=true;sign.hidden=false;ask.hidden=true;status.textContent='Connecte-toi avec ton compte Google autorisé.';return;}
  if(launching||launched)return;launching=true;sign.hidden=true;ask.hidden=true;status.textContent='Vérification des droits…';
  try{const role=await resolveRole();const release=async()=>{const r=await nativeFetch(new URL('release.json',base),{cache:'no-store'});return (await r.json()).release;};const api=createAPI(store,{role,uid:user.uid,release});window.fetch=(url,options)=>typeof url==='string'&&url.startsWith('/api/')?api(url,options):nativeFetch(url,options);const patchList=document.querySelector('.patch-list');patchList.innerHTML=renderPatchNotes(await store.list('patch_notes'));
   document.getElementById('accessIdentity').textContent=role==='nico'?'Nico':'Ben';gate.hidden=true;root.hidden=false;await loadModules();try{const m=await nativeFetch(new URL('mcp-endpoint.json',base),{cache:'no-store'});if(m.ok)installMuseUI(role,(await m.json()).endpoint);}catch{}launched=true;
  }catch(e){status.textContent=e.message||'Impossible de vérifier l’accès. Réessaie.';gate.hidden=false;root.hidden=true;ask.hidden=false;sign.hidden=true;}
  finally{launching=false;}
 });
}
