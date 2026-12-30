import {initializeApp} from 'firebase/app';
import {resolveVerifiedRole,forgetRole} from './role.js';
import {createLive} from './live.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged} from 'firebase/auth';
import {getFirestore,doc,collection,query,where,getDocFromServer,getDocsFromServer,runTransaction,onSnapshot} from 'firebase/firestore';
export const config={apiKey:'AIzaSyBV-6IZ0n_BQgvnL6JC7a9CUYp0P1QKt6c',authDomain:'ivalis-atelier.firebaseapp.com',projectId:'ivalis-atelier',storageBucket:'ivalis-atelier.firebasestorage.app',messagingSenderId:'190296412721',appId:'1:190296412721:web:5de9608e47d7d2a3b77b10'};
const app=initializeApp(config);export const auth=getAuth(app);export const db=getFirestore(app);
export function connectGoogle(){const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});return signInWithPopup(auth,provider);}
function browserStorage(){try{return globalThis.localStorage;}catch{return null;}}
export const logout=()=>{forgetRole(browserStorage());return signOut(auth);};export const observe=fn=>onAuthStateChanged(auth,fn);
export function resolveRole(user=auth.currentUser){return resolveVerifiedRole({uid:user?.uid,storage:browserStorage(),check:async role=>{const hit=await getDocFromServer(doc(db,'task_recap_seen',role));return hit.exists()&&hit.data().viewer_role===role;}});}
const ref=(c,id)=>doc(db,c,id);const unpack=s=>s.exists()?s.data():null;
let announce=()=>{};
// Called with the name of a collection as soon as something in it changes.
export const onChange=fn=>{announce=fn;};
const live=createLive({changed:c=>announce(c),listen:({c,filter,id},next,fail)=>{const all=collection(db,c),options={includeMetadataChanges:true};
 if(id)return onSnapshot(ref(c,id),options,snap=>next({fromCache:snap.metadata.fromCache,changes:[{id,data:unpack(snap)}]}),fail);
 return onSnapshot(filter?query(all,where(...filter)):all,options,snap=>next({fromCache:snap.metadata.fromCache,changes:snap.docChanges().map(x=>({id:x.doc.id,data:x.type==='removed'?null:x.doc.data()}))}),fail);}});
const read=async(c,id)=>unpack(await getDocFromServer(ref(c,id)));
export const store={
 get:async(c,id)=>{if(c==='prompt_notebook')return live.doc(c,id);const known=live.peek(c,id);return known===undefined?read(c,id):known;},
 list:live.list,
 // For documents changed by the image server rather than by this page.
 sync:async(c,id)=>{const show=live.plan(c,id);show(await read(c,id));},
 chunks:async id=>(await getDocsFromServer(collection(db,'reports',id,'chunks'))).docs.map(x=>{const d=x.data();return {...d,bytes:d.bytes.toUint8Array()};}),
 transaction:async fn=>{let writes=[];const result=await runTransaction(db,tr=>{writes=[];return fn({get:async(c,id)=>unpack(await tr.get(ref(c,id))),
  set:(c,id,data)=>{tr.set(ref(c,id),data);writes.push([live.plan(c,id),data]);},delete:(c,id)=>{tr.delete(ref(c,id));writes.push([live.plan(c,id),null]);}});});
  for(const [show,data] of writes)show(data);return result;}
};
