import {firestoreStore} from './firestore.js';
const origin='https://listang64.github.io',max=8*1024*1024,uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const enc=new TextEncoder(),dec=new TextDecoder(),aad=enc.encode('ivalis-lore-cloudinary:v1');
const error=(message,status)=>Object.assign(new Error(message),{status,public:true});
function must(test,message,status=400){if(!test)throw error(message,status);}
const bytesToB64=b=>btoa(String.fromCharCode(...b));
const fromB64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-1',enc.encode(s)));
async function secretKey(env){must(/^[0-9a-f]{64}$/.test(env.MCP_MASTER_KEY??''),'Passerelle non configurée.',503);return crypto.subtle.importKey('raw',Uint8Array.from(env.MCP_MASTER_KEY.match(/../g),h=>parseInt(h,16)),'AES-GCM',false,['encrypt','decrypt']);}
function validConfig(c){return c&&typeof c.cloud==='string'&&/^[a-z0-9_-]{1,60}$/i.test(c.cloud)&&typeof c.key==='string'&&/^\d{6,30}$/.test(c.key)&&typeof c.secret==='string'&&/^[A-Za-z0-9_-]{12,128}$/.test(c.secret);}
async function seal(c,env){const k=await secretKey(env),iv=crypto.getRandomValues(new Uint8Array(12)),data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},k,enc.encode(JSON.stringify(c))));return bytesToB64(Uint8Array.from([...iv,...data]));}
async function unseal(s,env){try{const bytes=fromB64(s),k=await secretKey(env),c=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:aad},k,bytes.slice(12))));must(validConfig(c),'Configuration invalide.');return c;}catch{throw error('Connexion Cloudinary à rétablir.',503);}}
export async function resolveImageMember(request,{storeForToken=firestoreStore}={}){const token=/^Bearer ([\w.\-]+)$/.exec(request.headers.get('Authorization')??'')?.[1];must(token,'Connexion requise.',401);const store=storeForToken(token);
 for(const role of ['nico','ben']){try{const r=await store.get('task_recap_seen',role);if(r?.viewer_role===role)return {store,role};}catch(e){if(e.status!==403)throw e;}}
 throw error('Accès réservé à Nico et Ben.',403);
}
async function getConfig(store,env){const row=await store.get('lore_image_settings','cloudinary');return row?unseal(row.sealed,env):null;}
async function readLimited(request,limit){const len=Number(request.headers.get('Content-Length')||0);must(!len||len<=limit,'Fichier trop volumineux.',413);must(request.body,'Fichier manquant.');const reader=request.body.getReader(),chunks=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;must(total<=limit,'Fichier trop volumineux.',413);chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}const data=new Uint8Array(total);let off=0;for(const c of chunks){data.set(c,off);off+=c.length;}return data;}
function imageType(b){if(b.length>=12&&b[0]===255&&b[1]===216&&b[2]===255)return'image/jpeg';if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return'image/png';if(b.length>=12&&dec.decode(b.slice(0,4))==='RIFF'&&dec.decode(b.slice(8,12))==='WEBP')return'image/webp';return null;}
const publicId=(id,asset)=>'ivalis-atelier/lore/'+id+'/'+asset;
// One fixed Cloudinary slot per reference profile: a new image overwrites the old
// file, so nothing obsolete can remain and no metadata has to be stored.
const raceId=/^(?:(humain|ondari|vargen|ankylar|ophior|gob|ethere)_(male|femelle)|ophior_age_(un|deux|trois|quatre))$/,racePublicId=id=>'ivalis-atelier/races/'+id;
async function raceVersion(c,id,fetcher){const res=await fetcher('https://api.cloudinary.com/v1_1/'+c.cloud+'/resources/image/authenticated/'+racePublicId(id),{headers:{Authorization:'Basic '+btoa(c.key+':'+c.secret)},redirect:'error'});if(res.status===404)return null;must(res.ok,'Image Cloudinary indisponible.',502);const {version}=await res.json();must(Number.isSafeInteger(version),'Image Cloudinary indisponible.',502);return version;}
async function cloudPost(c,action,params,file,fetcher){const data={...params,timestamp:String(Math.floor(Date.now()/1000))};const sig=await digest(Object.keys(data).sort().map(k=>k+'='+data[k]).join('&')+c.secret);const body=new FormData();for(const [k,v] of Object.entries(data))body.append(k,v);body.append('api_key',c.key);body.append('signature',hex(sig));if(file)body.append('file',file,'illustration');const res=await fetcher('https://api.cloudinary.com/v1_1/'+c.cloud+'/image/'+action,{method:'POST',body,redirect:'error'});must(res.ok,'Cloudinary a refusé la demande. Vérifie la connexion et les limites du compte.',502);return res.json();}
const download=(c,id,asset,small,fetcher)=>downloadPath(c,(small?'c_limit,w_360,h_240':'c_limit,w_2400,h_2400')+'/v1/'+publicId(id,asset)+'.webp',fetcher);
async function downloadPath(c,path,fetcher){const sig=bytesToB64(await digest(path+c.secret)).replaceAll('+','-').replaceAll('/','_').slice(0,8);const res=await fetcher('https://res.cloudinary.com/'+c.cloud+'/image/authenticated/s--'+sig+'--/'+path,{redirect:'error'});must(res.ok&&/^image\/(webp|jpeg|png)(?:;|$)/i.test(res.headers.get('Content-Type')??''),'Image Cloudinary indisponible.',502);return res;}
// Persist the exact obsolete image before destroying it. If Cloudinary fails,
// a later retry can finish safely without losing track of the old file.
async function cleanupObsolete(store,c,id,fetcher){
 let snapshot=await store.getVersioned('lore_ideas',id);const pending=snapshot?.data.image_cleanup;
 if(!pending)return true;
 must(uuid.test(pending)&&pending!==snapshot.data.image_asset,'Nettoyage d’image invalide.',409);
 try{
  const result=await cloudPost(c,'destroy',{public_id:publicId(id,pending),type:'authenticated',invalidate:'true'},null,fetcher);
  if(!['ok','not found'].includes(result.result))return false;
 }catch{return false;}
 for(let n=0;n<3;n++){
  snapshot=await store.getVersioned('lore_ideas',id);
  if(!snapshot?.data.image_cleanup)return true;
  if(snapshot.data.image_cleanup!==pending)return false;
  try{await store.compareAndSet('lore_ideas',id,{...snapshot.data,image_cleanup:null},snapshot.updateTime);return true;}
  catch(e){if(e.status!==409)throw e;}
 }
 return false;
}
export function loreImageHandler({authorize=resolveImageMember,fetcher=(...args)=>fetch(...args),newId=()=>crypto.randomUUID()}={}){return async(request,env)=>{
 const url=new URL(request.url),path=url.pathname,setting=path==='/api/lore-image/config',race=path.match(/^\/api\/lore-image\/race\/([^/]+)$/),m=path.match(/^\/api\/lore-image\/([^/]+)$/);if(!setting&&!race&&!m)return null;
 const o=request.headers.get('Origin'),cors=o===origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS','Vary':'Origin'}:{};
 const headers={...cors,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 const reply=(v,status=200)=>Response.json(v,{status,headers});
 if(o&&o!==origin)return reply({error:'Origine inattendue.'},403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 let stage='Vérification du compte';
 try{
  const {store,role}=await authorize(request);
  if(setting){
   stage='Lecture de la configuration';
   if(request.method==='GET'){const row=await store.get('lore_image_settings','cloudinary');return reply({configured:!!row,canConfigure:role==='nico'});}
   must(request.method==='POST','Action inconnue.',405);must(role==='nico','Nico doit connecter Cloudinary.',403);
   let c;try{c=JSON.parse(dec.decode(await readLimited(request,2048)));}catch{throw error('Configuration invalide.',400);}must(validConfig(c),'Vérifie les trois identifiants Cloudinary.');
   const snapshot=await store.getVersioned('lore_image_settings','cloudinary');const old=snapshot?await unseal(snapshot.data.sealed,env):null;must(!old||old.cloud===c.cloud,'Conserve le même cloud pour ne pas perdre les illustrations existantes.',409);
   stage='Vérification des identifiants Cloudinary';const ping=await fetcher('https://api.cloudinary.com/v1_1/'+c.cloud+'/ping',{headers:{Authorization:'Basic '+btoa(c.key+':'+c.secret)},redirect:'error'});must(ping.ok&&(await ping.json()).status==='ok','Identifiants Cloudinary refusés.',400);
   stage='Enregistrement de la configuration';const sealed=await seal(c,env);await store.compareAndSet('lore_image_settings','cloudinary',{sealed},snapshot?.updateTime);return reply({configured:true,canConfigure:true});
  }
  if(race){
   const id=race[1],pid=racePublicId(id);must(raceId.test(id),'Race introuvable.',404);
   stage='Lecture de la configuration';const c=await getConfig(store,env);must(c,'Cloudinary doit être connecté une première fois par Nico.',428);
   if(request.method==='GET'){
    // The current version in the address avoids serving a replaced image from a cache.
    const version=await raceVersion(c,id,fetcher);if(version===null)return new Response(null,{status:204,headers});
    const res=await downloadPath(c,'c_limit,w_1024,h_1024/v'+version+'/'+pid+'.webp',fetcher);return new Response(res.body,{headers:{...headers,'Content-Type':res.headers.get('Content-Type')}});
   }
   if(request.method==='DELETE'){const r=await cloudPost(c,'destroy',{public_id:pid,type:'authenticated',invalidate:'true'},null,fetcher);must(['ok','not found'].includes(r.result),'Cloudinary n’a pas confirmé la suppression.',502);return reply({removed:true});}
   must(request.method==='POST','Action inconnue.',405);const b=await readLimited(request,max),type=imageType(b);must(type,'Utilise une image JPEG, PNG ou WebP.');
   const uploaded=await cloudPost(c,'upload',{public_id:pid,type:'authenticated',format:'webp',overwrite:'true',invalidate:'true'},new Blob([b],{type}),fetcher);
   must(uploaded.public_id===pid&&uploaded.type==='authenticated'&&uploaded.format==='webp','Cloudinary n’a pas confirmé le stockage privé.',502);return reply({saved:true},201);
  }
  stage='Lecture de l’idée';const id=m[1];must(uuid.test(id),'Idée introuvable.',404);let snapshot=await store.getVersioned('lore_ideas',id),idea=snapshot?.data;must(idea&&idea.state!=='deleted','Idée introuvable.',404);
  stage='Lecture de la configuration';const c=await getConfig(store,env);must(c,'Cloudinary doit être connecté une première fois par Nico.',428);
  if(request.method==='GET'){must(uuid.test(idea.image_asset??''),'Image introuvable.',404);const res=await download(c,id,idea.image_asset,url.searchParams.get('size')==='thumb',fetcher);return new Response(res.body,{headers:{...headers,'Content-Type':res.headers.get('Content-Type')}});}
  if(request.method==='POST'&&url.searchParams.get('cleanup')==='1'){stage='Nettoyage de l’ancienne image';return reply({cloudDeleted:await cleanupObsolete(store,c,id,fetcher)});}
  if(idea.image_cleanup){stage='Nettoyage de l’ancienne image';must(await cleanupObsolete(store,c,id,fetcher),'Ancien fichier encore en attente de suppression. Réessaie le nettoyage.',503);snapshot=await store.getVersioned('lore_ideas',id);idea=snapshot?.data;must(idea&&idea.state!=='deleted','Idée introuvable.',404);}
  if(request.method==='DELETE'){
   must(idea.state==='active','Restaure cette idée pour supprimer son image.',409);
   const rev=Number(url.searchParams.get('rev')),asset=url.searchParams.get('asset');
   must(uuid.test(asset??'')&&Number.isSafeInteger(rev)&&rev===idea.edit_rev&&asset===idea.image_asset,'Illustration modifiée. Rouvre l’idée avant de réessayer.',409);
   // Detach atomically before deleting the precise old asset. A concurrent edit
   // cannot cause deletion of a replacement or another idea's image.
   stage='Suppression de l’image';await store.compareAndSet('lore_ideas',id,{...idea,image_asset:null,image_cleanup:asset,edit_rev:idea.edit_rev+1},snapshot.updateTime);
   const cloudDeleted=await cleanupObsolete(store,c,id,fetcher);return reply({removed:true,cloudDeleted});
  }
  must(request.method==='POST','Action inconnue.',405);must(idea.state==='active','Restaure cette idée pour ajouter une image.',409);
  const rev=Number(url.searchParams.get('rev'));must(Number.isSafeInteger(rev)&&rev===idea.edit_rev,'Idée modifiée. Rouvre-la avant de réessayer.',409);
  const b=await readLimited(request,max),type=imageType(b);must(type,'Utilise une image JPEG, PNG ou WebP.');
  const asset=newId(),pid=publicId(id,asset);must(uuid.test(asset),'Identifiant invalide.',500);
  stage='Envoi de l’image';const uploaded=await cloudPost(c,'upload',{public_id:pid,type:'authenticated',format:'webp',overwrite:'false'},new Blob([b],{type}),fetcher);
  must(uploaded.public_id===pid&&uploaded.type==='authenticated'&&uploaded.format==='webp','Cloudinary n’a pas confirmé le stockage privé.',502);
  stage='Enregistrement de l’image';try{await store.compareAndSet('lore_ideas',id,{...idea,image_asset:asset,image_cleanup:idea.image_asset??null,edit_rev:idea.edit_rev+1},snapshot.updateTime);}
  catch(e){try{const current=await store.get('lore_ideas',id);if(current?.image_asset===asset)return reply({asset,cloudDeleted:await cleanupObsolete(store,c,id,fetcher)});if(current)await cloudPost(c,'destroy',{public_id:pid,type:'authenticated',invalidate:'true'},null,fetcher);}catch{}throw e;}
  const cloudDeleted=await cleanupObsolete(store,c,id,fetcher);return reply({asset,cloudDeleted},201);
 }catch(e){return reply({error:e.public?(e.status===403&&e.message==='Accès Firebase refusé.'?stage+' : accès Firebase refusé.':e.message):'Service d’images temporairement indisponible.'},e.status??503);}
};}
