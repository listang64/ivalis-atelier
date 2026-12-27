// The remembered role is a routing hint ONLY. Firebase must confirm it on
// every launch. Never put access tokens, personal data or board content here.
const KEY='ivalis-atelier-role-hint-v1';
const roles=['nico','ben'];
const denied=()=>Object.assign(new Error('Ce compte Google n’est pas autorisé dans Ivalis Atelier.'),{code:'permission-denied'});
export function forgetRole(storage){try{storage?.removeItem(KEY);}catch{}}
function readHint(storage,uid){
 try{const hint=JSON.parse(storage?.getItem(KEY)??'null');return hint?.uid===uid&&roles.includes(hint.role)?hint.role:null;}catch{return null;}
}
function remember(storage,uid,role){try{storage?.setItem(KEY,JSON.stringify({uid,role}));}catch{}}
export async function resolveVerifiedRole({uid,storage,check}){
 if(!uid)throw denied();
 const verify=async role=>{try{if(await check(role))return role;}catch(e){if(e.code!=='permission-denied')throw e;}throw denied();};
 const hint=readHint(storage,uid);
 let role;
 if(hint){
  try{role=await verify(hint);}
  catch(e){if(e.code!=='permission-denied')throw e;forgetRole(storage);role=await verify(roles.find(r=>r!==hint));}
 }else{
  try{role=await Promise.any(roles.map(verify));}
  catch(e){throw e.errors?.find(x=>x.code!=='permission-denied')??denied();}
 }
 remember(storage,uid,role);
 return role;
}
