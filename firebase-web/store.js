import {initializeApp} from 'firebase/app';
import {resolveVerifiedRole,forgetRole} from './role.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged} from 'firebase/auth';
import {getFirestore,doc,collection,query,where,getDocFromServer,getDocsFromServer,runTransaction,onSnapshot} from 'firebase/firestore';
export const config={apiKey:'AIzaSyBV-6IZ0n_BQgvnL6JC7a9CUYp0P1QKt6c',authDomain:'ivalis-atelier.firebaseapp.com',projectId:'ivalis-atelier',storageBucket:'ivalis-atelier.firebasestorage.app',messagingSenderId:'190296412721',appId:'1:190296412721:web:5de9608e47d7d2a3b77b10'};
const app=initializeApp(config);export const auth=getAuth(app);export const db=getFirestore(app);
export function connectGoogle(){const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});return signInWithPopup(auth,provider);}
function browserStorage(){try{return globalThis.localStorage;}catch{return null;}}
export const logout=()=>{forgetRole(browserStorage());return signOut(auth);};export const observe=fn=>onAuthStateChanged(auth,fn);
export function resolveRole(user=auth.currentUser){return resolveVerifiedRole({uid:user?.uid,storage:browserStorage(),check:async role=>{const hit=await getDocFromServer(doc(db,'task_recap_seen',role));return hit.exists()&&hit.data().viewer_role===role;}});}
const ref=(c,id)=>doc(db,c,id);const unpack=s=>s.exists()?s.data():null;
// Listen only while the Lore tab is visible. The snapshot is a change signal;
 // normal authenticated projections still read the actual data and apply roles.
export function watchLoreChanges(role,notify){
 const refs=[collection(db,'lore_ideas'),query(collection(db,'lore_idea_reads'),where('viewer_role','==',role))];
 const unsubs=refs.map(ref=>{let first=true;return onSnapshot(ref,{includeMetadataChanges:true},snap=>{
  if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
  if(first||snap.docChanges().length){first=false;notify();}
 },()=>{});});
 return ()=>unsubs.forEach(stop=>stop());
}
export const store={
 get:async(c,id)=>unpack(await getDocFromServer(ref(c,id))),
 list:async(c,filter)=>{const a=collection(db,c);return (await getDocsFromServer(filter?query(a,where(...filter)):a)).docs.map(x=>x.data());},
 chunks:async id=>(await getDocsFromServer(collection(db,'reports',id,'chunks'))).docs.map(x=>{const d=x.data();return {...d,bytes:d.bytes.toUint8Array()};}),
 transaction:fn=>runTransaction(db,tr=>fn({get:async(c,id)=>unpack(await tr.get(ref(c,id))),set:(c,id,data)=>tr.set(ref(c,id),data),delete:(c,id)=>tr.delete(ref(c,id))}))
};
