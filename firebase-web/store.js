import {initializeApp} from 'firebase/app';
import {resolveVerifiedRole,forgetRole} from './role.js';
import {createLive} from './live.js';
import {createCopy,copiedCollections,deviceStorage} from './lore-copy.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged} from 'firebase/auth';
import {getFirestore,doc,collection,query,where,getDocFromServer,getDocsFromServer,runTransaction,onSnapshot,setDoc,serverTimestamp,orderBy,limit,Timestamp,getAggregateFromServer,count,sum} from 'firebase/firestore';
export const config={apiKey:'AIzaSyBV-6IZ0n_BQgvnL6JC7a9CUYp0P1QKt6c',authDomain:'ivalis-atelier.firebaseapp.com',projectId:'ivalis-atelier',storageBucket:'ivalis-atelier.firebasestorage.app',messagingSenderId:'190296412721',appId:'1:190296412721:web:5de9608e47d7d2a3b77b10'};
const app=initializeApp(config);export const auth=getAuth(app);export const db=getFirestore(app);
export function connectGoogle(){const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});return signInWithPopup(auth,provider);}
function browserStorage(){try{return globalThis.localStorage;}catch{return null;}}
export const logout=async()=>{forgetRole(browserStorage());await deviceStorage.clear().catch(()=>{});return signOut(auth);};export const observe=fn=>onAuthStateChanged(auth,fn);
export function resolveRole(user=auth.currentUser){return resolveVerifiedRole({uid:user?.uid,storage:browserStorage(),check:async role=>{const hit=await getDocFromServer(doc(db,'task_recap_seen',role));return hit.exists()&&hit.data().viewer_role===role;}});}
const ref=(c,id)=>doc(db,c,id);const unpack=s=>s.exists()?s.data():null;
let announce=()=>{};
// Called with the name of a collection as soon as something in it changes.
export const onChange=fn=>{announce=fn;};
const live=createLive({changed:c=>announce(c),listen:({c,filter,id},next,fail)=>{const all=collection(db,c),options={includeMetadataChanges:true};
 if(id)return onSnapshot(ref(c,id),options,snap=>next({fromCache:snap.metadata.fromCache,changes:[{id,data:unpack(snap)}]}),fail);
 return onSnapshot(filter?query(all,where(...filter)):all,options,snap=>next({fromCache:snap.metadata.fromCache,changes:snap.docChanges().map(x=>({id:x.doc.id,data:x.type==='removed'?null:x.doc.data()}))}),fail);}});
const read=async(c,id)=>unpack(await getDocFromServer(ref(c,id)));
const changes=collection(db,'lore_changes');
const copy=createCopy({storage:deviceStorage,changed:c=>announce(c),fetchDoc:read,
 fetchAll:async(c,filter)=>(await getDocsFromServer(filter?query(collection(db,c),where(...filter)):collection(db,c))).docs.map(x=>({id:x.id,data:x.data()})),
 latest:async()=>(await getDocsFromServer(query(changes,orderBy('at','desc'),limit(1)))).docs[0]?.data().at.toMillis()??0,
 totals:async(c,field)=>(await getAggregateFromServer(collection(db,c),{count:count(),sum:sum(field)})).data(),
 follow:(at,next,fail)=>onSnapshot(query(changes,where('at','>',Timestamp.fromMillis(Math.max(0,at)))),{includeMetadataChanges:true},snap=>next(snap.docChanges().filter(x=>x.type!=='removed'&&x.doc.data().at).map(x=>{const d=x.doc.data();return {c:d.c,id:d.id,at:d.at.toMillis()};}),snap.metadata.fromCache),fail)});
const line=(c,id)=>[ref('lore_changes',c+'~'+id),{c,id,at:serverTimestamp()}];
// Without the device copy (rules not updated yet) the line is only a courtesy
// to the other devices: its refusal changes nothing.
const note=(c,id)=>{if(copiedCollections.includes(c))void setDoc(...line(c,id)).catch(()=>{});};
const plan=(c,id)=>copy.on&&copiedCollections.includes(c)?copy.plan(c,id):live.plan(c,id);
export const store={
 identify:copy.identify,
 get:async(c,id)=>{if(c==='prompt_notebook')return live.doc(c,id);let known=copy.peek(c,id);if(known===undefined)known=live.peek(c,id);return known===undefined?read(c,id):known;},
 list:async(c,filter)=>await copy.open(c)?copy.list(c):live.list(c,filter),
 // For documents changed by the image server rather than by this page.
 sync:async(c,id)=>{const show=plan(c,id);show(await read(c,id));note(c,id);},
 chunks:async id=>(await getDocsFromServer(collection(db,'reports',id,'chunks'))).docs.map(x=>{const d=x.data();return {...d,bytes:d.bytes.toUint8Array()};}),
 transaction:async fn=>{let writes=[];const dated=copy.on;const result=await runTransaction(db,async tr=>{writes=[];const done=await fn({get:async(c,id)=>unpack(await tr.get(ref(c,id))),
  set:(c,id,data)=>{tr.set(ref(c,id),data);writes.push([c,id,plan(c,id),data]);},delete:(c,id)=>{tr.delete(ref(c,id));writes.push([c,id,plan(c,id),null]);}});
  if(dated)for(const [c,id] of writes)if(copiedCollections.includes(c))tr.set(...line(c,id));return done;});
  for(const [c,id,show,data] of writes){show(data);if(!dated)note(c,id);}return result;}
};
