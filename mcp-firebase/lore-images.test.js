import test from 'node:test';
import assert from 'node:assert/strict';
import {loreImageHandler} from './lore-images.js';
const id='11111111-1111-4111-8111-111111111111',asset='22222222-2222-4222-8222-222222222222';
const idea={id,state:'active',edit_rev:2,vote_round:3,details:'une idée',title:'Khatarn'};
const rows=new Map([['lore_ideas/'+id,idea]]);
const store={get:async(c,i)=>rows.get(c+'/'+i),getVersioned:async(c,i)=>rows.has(c+'/'+i)?{data:rows.get(c+'/'+i),updateTime:'test-version'}:null,compareAndSet:async(c,i,v,version)=>{assert.equal(version,rows.has(c+'/'+i)?'test-version':undefined);rows.set(c+'/'+i,v);}};
let cloudCalls=[],role='nico',nextAsset=asset,failDestroy=false,raceImageVersion=null;
const config={cloud:'test-at-atelier',key:'123456789012',secret:'fictional-secret-123456'};
const handler=loreImageHandler({authorize:async request=>{if(request.headers.get('Authorization')!=='Bearer TEST')throw Object.assign(Error('Refus'),{public:true,status:403});return{store,role};},newId:()=>nextAsset,fetcher:async(url,options)=>{
 cloudCalls.push({url,options});
 if(url.includes('/resources/image/authenticated/'))return raceImageVersion?Response.json({version:raceImageVersion}):Response.json({error:{}},{status:404});
 if(url.endsWith('/ping'))return Response.json({status:'ok'});
 if(url.endsWith('/upload'))return Response.json({public_id:options.body.get('public_id'),type:'authenticated',format:'webp'});
 if(url.endsWith('/destroy')&&failDestroy)return Response.json({error:'temporary'},{status:502});
 if(url.includes('/image/authenticated/'))return new Response(new Uint8Array([82,73,70,70]),{headers:{'Content-Type':'image/webp'}});
 return Response.json({result:'ok'});
}});
const env={MCP_MASTER_KEY:'ab'.repeat(32)},base='https://worker.test/api/lore-image/';
const call=(path,method='GET',body,auth=true,origin='https://listang64.github.io')=>handler(new Request(base+path,{method,headers:{Origin:origin,...(auth?{Authorization:'Bearer TEST'}:{})},...(body?{body}:{})}),env);
test('Cloudinary secret configured by Nico and stored encrypted; no anonymous or Ben setup',async()=>{
 assert.equal((await call('config','GET',null,false)).status,403);
 assert.equal((await call('config','GET',null,true,'https://evil.test')).status,403);
 role='ben';assert.equal((await call('config','POST',JSON.stringify(config))).status,403);role='nico';
 assert.equal((await call('config','POST',JSON.stringify(config))).status,200);
 const row=rows.get('lore_image_settings/cloudinary');assert.ok(row.sealed);assert.ok(!JSON.stringify(row).includes(config.secret));assert.ok(!JSON.stringify(row).includes(config.key));
 role='ben';assert.deepEqual(await (await call('config')).json(),{configured:true,canConfigure:false});
});
test('upload validates file and revision then attaches private image without resetting votes',async()=>{
 assert.equal((await call(id+'?rev=1','POST',new Uint8Array([255,216,255,...Array(20).fill(0)]))).status,409);
 assert.equal((await call(id+'?rev=2','POST',new Uint8Array([60,115,118,103]))).status,400);
 const r=await call(id+'?rev=2','POST',new Uint8Array([255,216,255,...Array(20).fill(0)]));assert.equal(r.status,201,await r.clone().text());
 assert.deepEqual(rows.get('lore_ideas/'+id),{...idea,image_asset:asset,image_cleanup:null,edit_rev:3});
 const upload=cloudCalls.find(c=>c.url.endsWith('/upload'));assert.equal(upload.options.body.get('type'),'authenticated');assert.equal(upload.options.body.get('format'),'webp');assert.ok(upload.options.body.get('signature'));assert.equal(upload.options.body.get('api_key'),config.key);
 assert.equal((await call(id+'?size=thumb','GET',null,false)).status,403);
 const thumb=await call(id+'?size=thumb');assert.equal(thumb.status,200);assert.equal(thumb.headers.get('Cache-Control'),'private, no-store');assert.equal(thumb.headers.get('Content-Type'),'image/webp');
 const big=await call(id);assert.equal(big.status,200);
 assert.ok(cloudCalls.some(c=>c.url.includes('/image/authenticated/s--')&&c.url.includes('/c_limit,w_360,h_240/v1/')));
 assert.ok(cloudCalls.some(c=>c.url.includes('/c_limit,w_2400,h_2400/v1/')));
});

test('remove only the attached private asset after a fresh revision; preserve text and votes',async()=>{
 const existing=rows.get('lore_ideas/'+id);
 assert.equal(existing.image_asset,asset);
 const destroys=()=>cloudCalls.filter(c=>c.url.endsWith('/destroy'));
 assert.equal((await call(id+'?rev=2&asset='+asset,'DELETE')).status,409);
 assert.equal((await call(id+'?rev=3&asset='+crypto.randomUUID(),'DELETE')).status,409);
 assert.equal((await call(id+'?rev=3&asset='+asset,'DELETE',null,false)).status,403);
 assert.equal(destroys().length,0);
 const res=await call(id+'?rev=3&asset='+asset,'DELETE');assert.equal(res.status,200,await res.clone().text());
 assert.deepEqual(await res.json(),{removed:true,cloudDeleted:true});
 assert.deepEqual(rows.get('lore_ideas/'+id),{...existing,image_asset:null,edit_rev:4});
 assert.equal(destroys().length,1);assert.equal(destroys()[0].options.body.get('public_id'),'ivalis-atelier/lore/'+id+'/'+asset);
 assert.equal(destroys()[0].options.body.get('type'),'authenticated');assert.equal(destroys()[0].options.body.get('invalidate'),'true');
 assert.equal((await call(id+'?size=thumb')).status,404);
 assert.equal((await call(id+'?rev=3&asset='+asset,'DELETE')).status,409);
 assert.equal(destroys().length,1);
});

test('replacement removes the old file; provider failures retain the exact cleanup target until retry',async()=>{
 const png=new Uint8Array([255,216,255,...Array(20).fill(0)]);
 nextAsset=crypto.randomUUID();const first=nextAsset;
 assert.equal((await call(id+'?rev=4','POST',png)).status,201);
 nextAsset=crypto.randomUUID();const second=nextAsset;
 const start=cloudCalls.length;
 const r=await call(id+'?rev=5','POST',png);assert.equal(r.status,201,await r.clone().text());assert.equal((await r.json()).cloudDeleted,true);
 assert.equal(rows.get('lore_ideas/'+id).image_cleanup,null);assert.equal(rows.get('lore_ideas/'+id).image_asset,second);
 const deletion=cloudCalls.slice(start).find(x=>x.url.endsWith('/destroy'));
 assert.equal(deletion.options.body.get('public_id'),'ivalis-atelier/lore/'+id+'/'+first);
 nextAsset=crypto.randomUUID();const third=nextAsset;failDestroy=true;
 const failed=await call(id+'?rev=6','POST',png);assert.equal(failed.status,201);assert.equal((await failed.json()).cloudDeleted,false);
 assert.equal(rows.get('lore_ideas/'+id).image_asset,third);assert.equal(rows.get('lore_ideas/'+id).image_cleanup,second);
 assert.equal((await call(id+'?cleanup=1','POST',undefined,false)).status,403);
 assert.equal((await call(id+'?rev=7','POST',png)).status,503);
 failDestroy=false;assert.deepEqual(await (await call(id+'?cleanup=1','POST')).json(),{cloudDeleted:true});
 assert.equal(rows.get('lore_ideas/'+id).image_cleanup,null);assert.equal(rows.get('lore_ideas/'+id).edit_rev,7);
 assert.equal(rows.get('lore_ideas/'+id).image_asset,third);
 assert.equal(cloudCalls.filter(x=>x.url.endsWith('/destroy')).at(-1).options.body.get('public_id'),'ivalis-atelier/lore/'+id+'/'+second);
 failDestroy=true;const deleted=await call(id+'?rev=7&asset='+third,'DELETE');assert.deepEqual(await deleted.json(),{removed:true,cloudDeleted:false});
 assert.equal(rows.get('lore_ideas/'+id).image_cleanup,third);assert.equal(rows.get('lore_ideas/'+id).image_asset,null);
 failDestroy=false;assert.deepEqual(await (await call(id+'?cleanup=1','POST')).json(),{cloudDeleted:true});
 assert.equal(rows.get('lore_ideas/'+id).image_cleanup,null);
});

test('race reference image: one private slot per race and sex, replaced in place, removed on demand',async()=>{
 const png=new Uint8Array([255,216,255,...Array(20).fill(0)]),slot='ivalis-atelier/races/vargen_femelle',since=cloudCalls.length,sent=()=>cloudCalls.slice(since);
 raceImageVersion=null;const none=await call('race/vargen_femelle');assert.equal(none.status,204);assert.ok(none.headers.get('Access-Control-Allow-Origin'));
 assert.equal((await call('race/elfe_male','POST',png)).status,404);assert.equal((await call('race/vargen_femelle','POST',png,false)).status,403);
 assert.equal((await call('race/vargen_femelle','POST',new Uint8Array([60,115,118,103]))).status,400);
 assert.equal(sent().filter(x=>x.options?.method==='POST').length,0);
 role='ben';assert.equal((await call('race/vargen_femelle','POST',png)).status,201);role='nico';assert.equal((await call('race/vargen_femelle','POST',png)).status,201);
 const uploads=sent().filter(x=>x.url.endsWith('/upload')).map(x=>x.options.body);assert.equal(uploads.length,2);
 for(const b of uploads){assert.equal(b.get('public_id'),slot);assert.equal(b.get('overwrite'),'true');assert.equal(b.get('invalidate'),'true');assert.equal(b.get('type'),'authenticated');}
 raceImageVersion=1798600000;const shown=await call('race/vargen_femelle');assert.equal(shown.status,200);assert.equal(shown.headers.get('Content-Type'),'image/webp');
 assert.ok(sent().some(x=>x.url.includes('/c_limit,w_1024,h_1024/v1798600000/'+slot+'.webp')));
 assert.deepEqual(await (await call('race/vargen_femelle','DELETE')).json(),{removed:true});assert.equal(sent().at(-1).options.body.get('public_id'),slot);
 failDestroy=true;assert.equal((await call('race/vargen_femelle','DELETE')).status,502);failDestroy=false;
});
test('the image server accepts exactly the race profiles offered by the Atelier',async()=>{
 const {loreRaceProfiles,loreAgeProfiles}=await import('../firebase-web/lore-prompt.js');raceImageVersion=null;
 for(const p of [...loreRaceProfiles,...loreAgeProfiles])assert.equal((await call('race/'+p.id)).status,204);
});

test('Ophior age images keep separate private Cloudinary slot names',async()=>{
 const png=new Uint8Array([255,216,255,...Array(20).fill(0)]),since=cloudCalls.length;
 for(const age of ['un','deux','trois','quatre'])assert.equal((await call('race/ophior_age_'+age,'POST',png)).status,201);
 const slots=cloudCalls.slice(since).filter(x=>x.url.endsWith('/upload')).map(x=>x.options.body.get('public_id'));
 assert.deepEqual(slots,['un','deux','trois','quatre'].map(a=>'ivalis-atelier/races/ophior_age_'+a));
 assert.equal((await call('race/ophior_age_cinq','POST',png)).status,404);
 assert.equal((await call('race/ophior_age_un','POST',png,false)).status,403);
});
