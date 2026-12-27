import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveVerifiedRole,forgetRole} from './role.js';
const denied=()=>Object.assign(new Error('denied'),{code:'permission-denied'});
const storage=()=>{const values=new Map();return {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};};
const checkRole=(allowed,calls)=>async role=>{calls.push(role);if(role!==allowed)throw denied();return true;};
test('cold login validates both roles concurrently, then remembers the verified one for one server check',async()=>{
 const mem=storage(),calls=[];let release;
 const blocking=new Promise(r=>release=r);
 const result=resolveVerifiedRole({uid:'ben',storage:mem,check:async role=>{calls.push(role);if(role==='nico') return blocking;return true;}});
 assert.equal(await result,'ben');assert.deepEqual(calls,['nico','ben']);release(false);
 calls.length=0;assert.equal(await resolveVerifiedRole({uid:'ben',storage:mem,check:checkRole('ben',calls)}),'ben');assert.deepEqual(calls,['ben']);
});
test('a stored role never bypasses revocation and another account cannot inherit it',async()=>{
 const mem=storage(),calls=[];await resolveVerifiedRole({uid:'a',storage:mem,check:checkRole('nico',calls)});
 calls.length=0;await assert.rejects(resolveVerifiedRole({uid:'a',storage:mem,check:checkRole(null,calls)}),{code:'permission-denied'});assert.deepEqual(calls,['nico','ben']);
 await resolveVerifiedRole({uid:'a',storage:mem,check:checkRole('nico',[])});
 calls.length=0;assert.equal(await resolveVerifiedRole({uid:'b',storage:mem,check:checkRole('ben',calls)}),'ben');assert.deepEqual(calls,['nico','ben']);
});
test('changed role is checked and remembered; logout clears hint',async()=>{
 const mem=storage(),calls=[];await resolveVerifiedRole({uid:'a',storage:mem,check:checkRole('nico',[])});
 assert.equal(await resolveVerifiedRole({uid:'a',storage:mem,check:checkRole('ben',calls)}),'ben');assert.deepEqual(calls,['nico','ben']);
 forgetRole(mem);calls.length=0;await resolveVerifiedRole({uid:'a',storage:mem,check:checkRole('ben',calls)});assert.deepEqual(calls,['nico','ben']);
});
test('network failures never grant access and unavailable browser storage is harmless',async()=>{
 const mem=storage();await resolveVerifiedRole({uid:'a',storage:mem,check:checkRole('nico',[])});
 await assert.rejects(resolveVerifiedRole({uid:'a',storage:mem,check:async()=>{throw Error('offline');}}),/offline/);
 const broken={getItem(){throw Error('storage');},setItem(){throw Error('storage');},removeItem(){throw Error('storage');}};
 assert.equal(await resolveVerifiedRole({uid:'a',storage:broken,check:checkRole('nico',[])}),'nico');forgetRole(broken);
 await assert.rejects(resolveVerifiedRole({uid:null,storage:mem,check:async()=>true}),{code:'permission-denied'});
});
