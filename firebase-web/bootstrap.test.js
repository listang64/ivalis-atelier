import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

// Run the real startup path against a synthetic document and controlled
// backend promises, never a production account or real Atelier data.
const fake={};
globalThis.__ivalisBootTest=fake;
const mocks={
 './store.js':"const f=globalThis.__ivalisBootTest;export const store={list:(...a)=>f.list(...a)},auth=f.auth={currentUser:null},resolveRole=(u)=>f.resolveRole(u),observe=(fn)=>{f.observe=fn;},connectGoogle=async()=>{},logout=async()=>{},watchLoreChanges=(role,notify)=>f.watch(role,notify);",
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
 const add=(event,fn)=>{if(!eventListeners.has(event))eventListeners.set(event,[]);eventListeners.get(event).push(fn);};
 globalThis.document={getElementById:get,querySelector:get,createElement:element,hidden:false,addEventListener:add};
 globalThis.location={href:'https://example.test/atelier/',hash:'',reload(){}};
 globalThis.window={fetch:async()=>({ok:false}),addEventListener:add,dispatchEvent:event=>{for(const fn of eventListeners.get(event.type)??[])fn(event);}};
 const user={uid:'test-user'},rights=defer(),patches=defer(),reads=[];
 fake.auth.currentUser=user;fake.resolveRole=()=>rights.promise;fake.list=c=>{reads.push(c);return patches.promise;};
 const watches=[];fake.watch=(role,notify)=>{const w={role,notify,stopped:false};watches.push(w);return ()=>{w.stopped=true;};};
 let modules=0;start(async()=>{modules++;});
 return {get,rights,patches,reads,user,watches,modules:()=>modules,route:hash=>{location.hash=hash;for(const fn of eventListeners.get('hashchange')??[])fn();},visibility:hidden=>{document.hidden=hidden;for(const fn of eventListeners.get('visibilitychange')??[])fn();}};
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

test('live Lore subscription starts only on the visible authorized Lore tab and stops on departure',async()=>{
 const app=setup(),opening=fake.observe(app.user);app.rights.resolve('ben');await opening;
 assert.equal(app.watches.length,0);app.route('#lore');assert.equal(app.watches.length,1);assert.equal(app.watches[0].role,'ben');
 app.visibility(true);assert.equal(app.watches[0].stopped,true);app.visibility(false);
 assert.equal(app.watches.length,2);app.route('#board');assert.equal(app.watches[1].stopped,true);
});
