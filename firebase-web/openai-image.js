// Local browser preference: never persisted to Firebase or sent through the Atelier Worker.
export const imageModel='gpt-image-2.5-flare';
export const imageQuality='low';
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
 return idea.is_place===true?'1536x1024':idea.category==='characters'?'1024x1536':'1024x1024';
}
export async function generateLoreImage({key,prompt,size},request=fetch){
 if(!key)throw Error('Ajoute ta clé OpenAI dans les réglages.');
 const response=await request('https://api.openai.com/v1/images/generations',{
  method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({model:imageModel,quality:imageQuality,size,n:1,output_format:'png',prompt}),
  credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(240000)
 });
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
