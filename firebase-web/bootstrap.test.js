import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

// Run the real startup path against a synthetic document and controlled
// backend promises, never a production account or real Atelier data.
const fake={};
globalThis.__ivalisBootTest=fake;
const mocks={
 './store.js':"const f=globalThis.__ivalisBootTest;export const store={list:(...a)=>f.list(...a)},auth=f.auth={currentUser:null},resolveRole=(u)=>f.resolveRole(u),observe=(fn)=>{f.observe=fn;},connectGoogle=async()=>{},logout=async()=>{};",
 './muse-ui.js':"export function installMuseUI(){}"
};
const hook=registerHooks({resolve(specifier,context,next){
 if(context.parentURL?.endsWith('/firebase-web/bootstrap-core.js')&&mocks[specifier])return {url:'data:text/javascript,'+encodeURIComponent(mocks[specifier]),shortCircuit:true};
 return next(specifier,context);
}});
const {start}=await import('./bootstrap-core.js');
hook.deregister();
const defer=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function setup(){
 const elements=new Map(),eventListeners=new Map();
 const element=()=>({hidden:false,textContent:'',innerHTML:'',append(){}});
 const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
 get('privateApp').hidden=true;
 globalThis.document={getElementById:get,querySelector:get,createElement:element};
 globalThis.location={href:'https://example.test/atelier/',hash:'',reload(){}};
 globalThis.window={fetch:async()=>({ok:false}),addEventListener:(event,fn)=>eventListeners.set(event,fn)};
 const user={uid:'test-user'},rights=defer(),patches=defer(),reads=[];
 fake.auth.currentUser=user;fake.resolveRole=()=>rights.promise;fake.list=c=>{reads.push(c);return patches.promise;};
 let modules=0;start(async()=>{modules++;});
 return {get,rights,patches,reads,user,modules:()=>modules,route:hash=>{location.hash=hash;eventListeners.get('hashchange')?.();}};
}
test('startup checks access first, opens board without downloading patch history',async()=>{
 const app=setup(),opening=fake.observe(app.user);
 assert.equal(app.get('privateApp').hidden,true);assert.equal(app.modules(),0);
 app.rights.resolve('ben');await opening;
 assert.equal(app.get('privateApp').hidden,false);assert.equal(app.get('accessGate').hidden,true);assert.equal(app.get('accessIdentity').textContent,'Ben');assert.equal(app.modules(),1);assert.deepEqual(app.reads,[]);
 app.route('#patch-note');assert.deepEqual(app.reads,['patch_notes']);assert.match(app.get('.patch-list').textContent,/Chargement/);
 app.patches.resolve([{version:668,date:'2026-12-27',title:'Version fictive',changes:['Test']}]);await new Promise(setImmediate);assert.match(app.get('.patch-list').innerHTML,/Version fictive/);
});
test('failed authorization keeps private UI hidden and fetches no patch history',async()=>{
 const app=setup(),opening=fake.observe(app.user);
 app.rights.reject(new Error('Accès refusé'));await opening;
 assert.equal(app.get('privateApp').hidden,true);assert.equal(app.get('accessGate').hidden,false);assert.equal(app.get('accessStatus').textContent,'Accès refusé');assert.equal(app.modules(),0);assert.deepEqual(app.reads,[]);
});
test('direct access to patch tab opens only after authorization; failed history does not block the rest',async()=>{
 const app=setup();location.hash='#patch-note';const opening=fake.observe(app.user);app.rights.resolve('nico');await opening;
 assert.equal(app.get('privateApp').hidden,false);assert.equal(app.modules(),1);assert.deepEqual(app.reads,['patch_notes']);
 app.patches.reject(new Error('offline'));await new Promise(setImmediate);assert.match(app.get('.patch-list').textContent,/Impossible/);assert.equal(app.get('privateApp').hidden,false);
});

test('extra header inset is exclusive to iPadOS, including desktop-mode Safari',async()=>{
 const {isIPadDevice}=await import('./header.js');
 assert.equal(isIPadDevice({userAgent:'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)',platform:'iPad',maxTouchPoints:5}),true);
 assert.equal(isIPadDevice({userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X)',platform:'MacIntel',maxTouchPoints:5}),true);
 assert.equal(isIPadDevice({userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)',platform:'iPhone',maxTouchPoints:5}),false);
 assert.equal(isIPadDevice({userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:0}),false);
 assert.equal(isIPadDevice({userAgent:'Android',platform:'Linux armv8',maxTouchPoints:5}),false);
});
