// Firebase client authentication, not an administrative service account.
export const project='ivalis-atelier';
const apiKey='AIzaSyBV-6IZ0n_BQgvnL6JC7a9CUYp0P1QKt6c';
const db=`projects/${project}/databases/(default)`;
const root=`https://firestore.googleapis.com/v1/${db}/documents`;
const authEndpoint=`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`;
const secretPattern=/^ivi_mcp_([a-f0-9]{32})\.([a-f0-9]{64})$/;
const error=(message,status)=>Object.assign(new Error(message),{status,public:true});
const encodeBytes=b=>{let s='';for(let i=0;i<b.length;i+=16000)s+=String.fromCharCode(...b.subarray(i,i+16000));return btoa(s);};
const decodeBytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
function encode(v){if(v===null)return{nullValue:null};if(typeof v==='boolean')return{booleanValue:v};if(Number.isSafeInteger(v))return{integerValue:String(v)};if(typeof v==='number'&&Number.isFinite(v))return{doubleValue:v};if(typeof v==='string')return{stringValue:v};if(v instanceof Uint8Array)return{bytesValue:encodeBytes(v)};if(Array.isArray(v))return{arrayValue:{values:v.map(encode)}};if(v&&typeof v==='object')return{mapValue:{fields:fields(v)}};throw Error('Unsupported value');}
function decode(v){if('nullValue'in v)return null;if('booleanValue'in v)return v.booleanValue;if('integerValue'in v)return Number(v.integerValue);if('doubleValue'in v)return v.doubleValue;if('stringValue'in v)return v.stringValue;if('bytesValue'in v)return decodeBytes(v.bytesValue);if('arrayValue'in v)return(v.arrayValue.values??[]).map(decode);if('mapValue'in v)return unfields(v.mapValue.fields??{});throw Error('Unsupported Firestore field');}
const fields=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined).map(([k,v])=>[k,encode(v)]));
const unfields=o=>Object.fromEntries(Object.entries(o??{}).map(([k,v])=>[k,decode(v)]));
const part=s=>{if(typeof s!=='string'||!s||s.includes('/')||s==='.'||s==='..')throw error('Identifiant invalide.',400);return encodeURIComponent(s);};
const path=(c,i)=>c.split('/').map(part).join('/')+'/'+part(i);
export function firestoreStore(token,{fetcher=(...args)=>fetch(...args),base=root}={}){
 const req=async(url,{method='GET',body}={})=>{let r;try{r=await fetcher(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error'});}catch{throw error('Firebase indisponible.',503);}if(r.status===404&&method==='GET')return null;if(!r.ok){const status=(await r.json().catch(()=>null))?.error?.status;const conflict=[409,412].includes(r.status)||['FAILED_PRECONDITION','ABORTED','ALREADY_EXISTS'].includes(status);throw error(r.status===403?'Accès Firebase refusé.':r.status===401?'Session Firebase expirée. Reconnecte-toi.':conflict?'Données modifiées depuis la lecture.':'Firebase indisponible.',r.status===403?403:r.status===401?401:conflict?409:503);}return await r.json();};
 // Single-document compare-and-set: no read-write transaction needed for
 // isolated settings and image metadata, but never overwrite a concurrent edit.
 const getVersioned=async(c,i)=>{const row=await req(base+'/'+path(c,i));return row?{data:unfields(row.fields),updateTime:row.updateTime}:null;};
 const compareAndSet=async(c,i,value,version)=>{const currentDocument=version?{updateTime:version}:{exists:false};const name=new URL(base).pathname.replace(/^\/v1\//,'')+'/'+path(c,i);return req(base+':commit',{method:'POST',body:{writes:[{update:{name,fields:fields(value)},currentDocument}]}});};
 const get=async(c,i,tr)=>{const u=base+'/'+path(c,i)+(tr?'?transaction='+encodeURIComponent(tr):'');const row=await req(u);return row?unfields(row.fields):null;};
 const list=async(c,filter)=>{
  if(filter){const [field,operator,v]=filter;if(operator!=='==')throw Error('Unsupported query');const rows=await req(base+':runQuery',{method:'POST',body:{structuredQuery:{from:[{collectionId:c}],where:{fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:encode(v)}}}}});return rows.filter(x=>x.document).map(x=>unfields(x.document.fields));}
  const rows=[];let pageToken;do{const qs=new URLSearchParams({pageSize:'300'});if(pageToken)qs.set('pageToken',pageToken);const r=await req(base+'/'+c.split('/').map(part).join('/')+'?'+qs);if(!r)break;rows.push(...(r.documents??[]).map(x=>unfields(x.fields)));pageToken=r.nextPageToken;}while(pageToken);return rows;
 };
 // The site keeps a copy of the Lore on each device: tell it which documents to
 // read again. The write is already done, so a refusal here must not undo it.
 const tell=async writes=>{const lines=writes.map(w=>/\/documents\/(lore_(?:ideas|votes))\/([^/]+)$/.exec(w.update?.name??'')).filter(Boolean).map(([,c,i])=>({update:{name:db+'/documents/lore_changes/'+c+'~'+i,fields:fields({c,id:i})},updateTransforms:[{fieldPath:'at',setToServerValue:'REQUEST_TIME'}]}));if(lines.length)try{await req(base+':commit',{method:'POST',body:{writes:lines}});}catch{}};
 return {get,getVersioned,compareAndSet,list,chunks:id=>list('reports/'+id+'/chunks'),transaction:async fn=>{for(let attempt=0;attempt<3;attempt++){const tx=(await req(base+':beginTransaction',{method:'POST',body:{options:{readWrite:{}}}})).transaction,writes=[];try{const result=await fn({get:(c,i)=>get(c,i,tx),set:(c,i,v)=>writes.push({update:{name:db+'/documents/'+path(c,i),fields:fields(v)}}),delete:(c,i)=>writes.push({delete:db+'/documents/'+path(c,i)})});if(writes.length){await req(base+':commit',{method:'POST',body:{transaction:tx,writes}});await tell(writes);}else await req(base+':rollback',{method:'POST',body:{transaction:tx}});return result;}catch(e){try{await req(base+':rollback',{method:'POST',body:{transaction:tx}});}catch{}if(e.status===409&&attempt<2&&!e.public)continue;throw e;}}throw error('Modifications concurrentes.',409);},create:async(c,i,v)=>req(base+':commit',{method:'POST',body:{writes:[{update:{name:db+'/documents/'+path(c,i),fields:fields(v)},currentDocument:{exists:false}}]}}),createMany:async(c,items)=>req(base+':commit',{method:'POST',body:{writes:items.map(({id,value})=>({update:{name:db+'/documents/'+path(c,id),fields:fields(value)},currentDocument:{exists:false}}))}})};
}
export async function authenticateRaw(key,{fetcher=(...args)=>fetch(...args)}={}){
 const m=secretPattern.exec(key??'');if(!m)throw error('Clé Ivalis requise.',401);
 let result;try{result=await fetcher(authEndpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:m[1]+'@ivalis-mcp.invalid',password:m[2],returnSecureToken:true}),redirect:'error'});}catch{throw error('Authentification indisponible.',503);}
 if(!result.ok)throw error('Clé Ivalis invalide ou révoquée.',result.status===400||result.status===401?401:503);
 const {localId,idToken}=await result.json();if(!localId||!idToken)throw error('Authentification indisponible.',503);const store=firestoreStore(idToken,{fetcher});let grant;try{grant=await store.get('mcp_keys',localId);}catch{throw error('Clé non autorisée ou révoquée.',401);}
 if(!grant||grant.active!==true||!['muse','journal'].includes(grant.scope))throw error('Clé non autorisée ou révoquée.',401);
 return{uid:localId,scope:grant.scope,ownerUid:grant.owner_uid??null,store};
}
const encoder=new TextEncoder(),aad=encoder.encode('ivalis-atelier-mcp:v2');
async function master(secret){if(!/^[a-f0-9]{64}$/.test(secret??''))throw error('Passerelle non configurée.',503);const raw=Uint8Array.from(secret.match(/../g),x=>parseInt(x,16));return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);}
const b64url=b=>encodeBytes(b).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const fromUrl=s=>decodeBytes(s.replaceAll('-','+').replaceAll('_','/').padEnd(Math.ceil(s.length/4)*4,'='));
export async function seal(raw,secret){if(!secretPattern.test(raw))throw error('Clé technique invalide.',401);const key=await master(secret),iv=crypto.getRandomValues(new Uint8Array(12));const data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,encoder.encode(raw)));const all=new Uint8Array(iv.length+data.length);all.set(iv);all.set(data,iv.length);return 'ivi_mcp_v2_'+b64url(all);}
export async function unseal(wrapped,secret){if(!/^ivi_mcp_v2_[A-Za-z0-9_-]{80,220}$/.test(wrapped??''))throw error('Clé Ivalis requise.',401);const key=await master(secret);try{const bytes=fromUrl(wrapped.slice('ivi_mcp_v2_'.length));const raw=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:aad},key,bytes.slice(12)));if(!secretPattern.test(raw))throw Error('format');return raw;}catch{throw error('Clé Ivalis invalide.',401);}}
export async function authenticate(request,env,{fetcher=(...args)=>fetch(...args)}={}){if(request.headers.has('Origin')||request.headers.has('Sec-Fetch-Site'))throw error('Requête serveur uniquement.',403);const wrapped=/^Bearer (.+)$/.exec(request.headers.get('Authorization')??'')?.[1];return authenticateRaw(await unseal(wrapped,env?.MCP_MASTER_KEY),{fetcher});}
export async function wrapCredential(request,env,{fetcher=(...args)=>fetch(...args)}={}){const raw=/^Bearer (.+)$/.exec(request.headers.get('Authorization')??'')?.[1];const grant=await authenticateRaw(raw,{fetcher});return {scope:grant.scope,key:await seal(raw,env?.MCP_MASTER_KEY)};}
