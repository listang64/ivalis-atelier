import {ivalisVisualStyle,ivalisStyleRevision} from './lore-prompt.js';
// Local browser preference: never persisted to Firebase or sent through the Atelier Worker.
export const imageModel='gpt-image-2.5-flare';
export const imageQuality='low';
// Same choices and default as the game's agents_ia.js. Never switch to a
// more expensive model/quality without the user's explicit selection.
export const imageModels=Object.freeze({'gpt-image-2.5-flare':'GPT Image 2.5 Flare','gpt-image-2.5-sunburst':'GPT Image 2.5 Sunburst','gpt-image-2':'GPT Image 2','gpt-image-2.6-flare':'GPT Image 2.6 Flare','gpt-image-2.6-sunburst':'GPT Image 2.6 Sunburst'});
export const imageQualities=Object.freeze({low:'Basse',medium:'Moyenne',high:'Élevée'});
export const imageKind=i=>i.is_place===true?'place':i.category==='characters'?'character':i.category==='monsters'?'creature':'other';
const imageKinds=['place','character','creature','other'];
const safeChoice=(value,choices,fallback)=>Object.hasOwn(choices,value)?value:fallback;
function normalizeProfile(raw={}){
 raw=raw&&typeof raw==='object'?raw:{};
 return {styleRevision:ivalisStyleRevision,style:typeof raw.style==='string'&&raw.style.trim()&&raw.style.length<=12000?raw.style:ivalisVisualStyle,
  settings:Object.fromEntries(imageKinds.map(k=>[k,{model:safeChoice(raw.settings?.[k]?.model,imageModels,imageModel),quality:safeChoice(raw.settings?.[k]?.quality,imageQualities,imageQuality)}]))};
}
export function localImageProfile(doc=document,storage=localStorage){
 try{
  const id=storageKey(doc),stored=id?JSON.parse(storage.getItem(id+':profile')||'{}'):{};
  // This precise game export supersedes the older default style; keep the
  // separately chosen model and quality. Future custom styles stay local.
  return normalizeProfile({settings:stored?.settings,...(stored?.styleRevision===ivalisStyleRevision?{style:stored.style}:{})});
 }catch{return normalizeProfile();}
}
export function saveLocalImageProfile(profile,doc=document,storage=localStorage){
 const id=storageKey(doc);if(!id)throw Error('Connecte-toi à l’Atelier.');
 storage.setItem(id+':profile',JSON.stringify(normalizeProfile(profile)));
}
export const imageProfileFor=(idea,profile)=>({...normalizeProfile(profile).settings[imageKind(idea)],style:normalizeProfile(profile).style});
export const acceptableReference=file=>!!file&&['image/png','image/jpeg','image/webp'].includes(file.type)&&file.size>0&&file.size<=10*1024*1024;

function storageKey(doc=document){
 const identity=doc.getElementById('accessIdentity')?.textContent?.trim().toLowerCase();
 return ['nico','ben'].includes(identity)?'ivalis-atelier:openai-image:'+identity:null;
}
export function localImageKey(doc=document,storage=localStorage){
 try{const id=storageKey(doc);return id?storage.getItem(id)||'':'';}catch{return '';}
}
export function saveLocalImageKey(key,doc=document,storage=localStorage){
 const id=storageKey(doc);if(!id)throw Error('Connecte-toi à l’Atelier.');
 if(key.trim())storage.setItem(id,key.trim());else storage.removeItem(id);
}
export function imageSize(idea){
 return idea.is_place===true?'1792x1024':idea.category==='characters'?'1024x1792':idea.category==='monsters'?'1536x1024':'1024x1024';
}
export async function generateLoreImage({key,prompt,size,model=imageModel,quality=imageQuality,reference=null,raceReference=null,subjectReference=null},request=fetch){
 if(!key)throw Error('Ajoute ta clé OpenAI dans les réglages.');
 const references=[[raceReference,"race"],[reference,"reference"],[subjectReference,"personnelle"]].filter(([r])=>!!r);
 if(references.some(([r])=>!acceptableReference(r)))throw Error('Référence invalide : PNG, JPEG ou WebP, 10 Mo maximum.');
 model=safeChoice(model,imageModels,imageModel);quality=safeChoice(quality,imageQualities,imageQuality);
 const call=async imageSize=>{
  const params={model,quality,size:imageSize,n:1,output_format:'png',prompt};
  const headers={Authorization:'Bearer '+key};let body;
  if(references.length){body=new FormData();for(const [k,v] of Object.entries(params))body.append(k,String(v));for(const [r,label] of references)body.append('image[]',r,label+'.'+(r.type==='image/jpeg'?'jpg':r.type==='image/webp'?'webp':'png'));}
  else{headers['Content-Type']='application/json';body=JSON.stringify(params);}
  return request('https://api.openai.com/v1/images/'+(references.length?'edits':'generations'),{method:'POST',headers,body,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(240000)});
 };
 let response=await call(size);
 // The game tries the usual wider/taller canvas first. Retry ONLY an explicit
 // size validation refusal with the same model/quality. Never retry a charged
 // generation, time-out, quota, ambiguous or model error.
 if(response.status===400&&(size==='1024x1792'||size==='1792x1024')){
  let err;try{err=await response.clone().json();}catch{}
  if(err?.error?.param==='size')response=await call(size==='1024x1792'?'1024x1536':'1536x1024');
 }
 if(!response.ok){
  const messages={400:'OpenAI a refusé la demande ou le prompt.',401:'Clé OpenAI invalide.',403:'Cette clé n’a pas accès au modèle.',429:'Limite ou crédits OpenAI insuffisants.'};
  throw Error(messages[response.status]||'Génération indisponible (OpenAI, HTTP '+response.status+').');
 }
 const json=await response.json(),encoded=json.data?.[0]?.b64_json;
 if(typeof encoded!=='string'||!encoded||encoded.length>50_000_000)throw Error('OpenAI n’a pas renvoyé d’image PNG valide.');
 let bytes;try{bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));}catch{throw Error('Image non valide.');}
 if(bytes.length<8||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))throw Error('Image PNG non valide.');
 return new Blob([bytes],{type:'image/png'});
}

export function installOpenAIKeyUI(doc=document){
 const el=(tag,text)=>{const n=doc.createElement(tag);if(text)n.textContent=text;return n;};
 const trigger=el('button','🔑 Clé API');trigger.type='button';trigger.id='atelierOpenAIKey';
 const panel=doc.getElementById('settingsPanel');panel.insertBefore(trigger,doc.getElementById('accessLogout'));
 const dialog=el('dialog');dialog.id='atelierOpenAIKeyDialog';dialog.setAttribute('aria-labelledby','atelierOpenAIKeyTitle');
 const form=el('form'),title=el('h2','Clé API OpenAI'),info=el('p','Clé conservée uniquement dans ce navigateur pour ton compte Atelier. Ne l’utilise que sur un appareil de confiance ; une clé locale n’est pas un coffre-fort.'),label=el('label','Nouvelle clé API'),input=el('input'),status=el('p'),actions=el('div'),save=el('button','Enregistrer'),remove=el('button','Supprimer'),cancel=el('button','Fermer');
 title.id='atelierOpenAIKeyTitle';input.type='password';input.id='atelierOpenAIKeyInput';input.placeholder='sk-…';input.autocomplete='off';input.spellcheck=false;input.autocapitalize='none';save.type='submit';save.className='primary';remove.type=cancel.type='button';actions.className='actions';status.setAttribute('role','status');label.append(input);actions.append(remove,cancel,save);form.append(title,info,label,status,actions);dialog.append(form);doc.body.append(dialog);
 function open(){const stored=!!localImageKey(doc);input.value='';input.required=!stored;remove.disabled=!stored;status.textContent=stored?'Une clé est déjà enregistrée.':'Aucune clé enregistrée.';if(dialog.open)return;doc.getElementById('atelierSettings').open=false;dialog.showModal();}
 trigger.onclick=open;cancel.onclick=()=>dialog.close();remove.onclick=()=>{try{saveLocalImageKey('',doc);input.value='';input.required=true;remove.disabled=true;status.textContent='Clé retirée de ce navigateur.';}catch{status.textContent='Impossible de modifier le stockage local.';}};
 form.onsubmit=e=>{e.preventDefault();if(!input.value.trim()){dialog.close();return;}try{saveLocalImageKey(input.value,doc);input.value='';dialog.close();}catch{status.textContent='Impossible d’enregistrer la clé dans ce navigateur.';}};
 dialog.addEventListener('close',()=>{input.value='';});
 return open;
}
