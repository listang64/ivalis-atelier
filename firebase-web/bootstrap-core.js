import {createAPI} from './api.js';
import {store,auth,connectGoogle,logout,observe,resolveRole,watchLoreChanges} from './store.js';
import {renderPatchNotes} from '../patch-notes.mjs';
import {installMuseUI} from './muse-ui.js';
export function start(loadModules){
 const nativeFetch=window.fetch.bind(window),gate=document.getElementById('accessGate'),status=document.getElementById('accessStatus'),sign=document.getElementById('accessLogin'),exit=document.getElementById('accessLogout'),root=document.getElementById('privateApp');
 const ask=document.getElementById('accessOther');let launched=false,launching=false,launchUid=null;
 const base=new URL('./',location.href);sign.onclick=async()=>{sign.disabled=true;status.textContent='Connexion Google…';try{await connectGoogle();}catch(e){status.textContent=e.code==='auth/popup-blocked'?'Autorise la fenêtre de connexion Google puis réessaie.':'Connexion Google non terminée. Réessaie.';}finally{sign.disabled=false;}};
 ask.onclick=async()=>{await logout();status.textContent='Choisis le compte Google autorisé.';};exit.onclick=async()=>{await logout();location.reload();};
 observe(async user=>{
  if(!user){if(launched||launching){root.hidden=true;gate.hidden=false;location.reload();return;}gate.hidden=false;root.hidden=true;sign.hidden=false;ask.hidden=true;status.textContent='Connecte-toi avec ton compte Google autorisé.';return;}
  if(launching||launched){if(launchUid!==user.uid){root.hidden=true;gate.hidden=false;location.reload();}return;}launching=true;launchUid=user.uid;sign.hidden=true;ask.hidden=true;status.textContent='Vérification des droits…';
  try{const role=await resolveRole(user);if(auth.currentUser?.uid!==user.uid)return;
   const release=async()=>{const r=await nativeFetch(new URL('release.json',base),{cache:'no-store'});return (await r.json()).release;};
   const api=createAPI(store,{role,uid:user.uid,release});window.fetch=async(url,options)=>{if(typeof url==='string'&&url.startsWith('/api/lore-image/')){const active=auth.currentUser;if(!active||active.uid!==user.uid)return Response.json({error:'Reconnecte-toi.'},{status:401});const token=await active.getIdToken();const h=new Headers(options?.headers);h.set('Authorization','Bearer '+token);return nativeFetch('https://ivalis-atelier-mcp.listang8864.workers.dev'+url,{...options,headers:h,cache:'no-store'});}return typeof url==='string'&&url.startsWith('/api/')?api(url,options):nativeFetch(url,options);};
   document.getElementById('accessIdentity').textContent=role==='nico'?'Nico':'Ben';gate.hidden=true;root.hidden=false;
   // The patch history is not part of the authorization check. Retrieve it
   // only when the visitor opens the patch tab, without blocking the board.
   const patchList=document.querySelector('.patch-list');let patchLoading=false,patchLoaded=false;
   const loadPatches=async()=>{if(patchLoading||patchLoaded||location.hash!=='#patch-note')return;patchLoading=true;
    patchList.textContent='Chargement des notes de version…';
    try{const notes=await store.list('patch_notes');if(auth.currentUser?.uid!==user.uid)return;
      patchList.innerHTML=renderPatchNotes(notes);patchLoaded=true;
    }catch{if(auth.currentUser?.uid!==user.uid)return;const retry=document.createElement('button');retry.type='button';retry.textContent='Réessayer';retry.onclick=()=>void loadPatches();patchList.textContent='Impossible de charger les notes de version. ';patchList.append(retry);}
    finally{patchLoading=false;}
   };
   window.addEventListener('hashchange',()=>void loadPatches());void loadPatches();
   await loadModules();if(auth.currentUser?.uid!==user.uid)return;launched=true;
   let stopLoreWatch=null;
   const updateLoreWatch=()=>{const should=auth.currentUser?.uid===user.uid&&location.hash==='#lore'&&!document.hidden;
    if(should&&!stopLoreWatch)stopLoreWatch=watchLoreChanges(role,()=>window.dispatchEvent(new Event('ivalis-lore-changed')));
    else if(!should&&stopLoreWatch){stopLoreWatch();stopLoreWatch=null;}
   };
   window.addEventListener('hashchange',updateLoreWatch);document.addEventListener('visibilitychange',updateLoreWatch);
   window.addEventListener('pagehide',()=>{stopLoreWatch?.();stopLoreWatch=null;});updateLoreWatch();
   // The AI connector configuration is independent of opening the board.
   void (async()=>{try{const m=await nativeFetch(new URL('mcp-endpoint.json',base),{cache:'no-store'});if(m.ok&&auth.currentUser?.uid===user.uid)installMuseUI(role,(await m.json()).endpoint);}catch{}})();
  }catch(e){status.textContent=e.message||'Impossible de vérifier l’accès. Réessaie.';gate.hidden=false;root.hidden=true;ask.hidden=false;sign.hidden=true;}
  finally{launching=false;}
 });
}
