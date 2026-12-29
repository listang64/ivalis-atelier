import test from 'node:test';
import assert from 'node:assert/strict';
import {loreImageHandler} from './lore-images.js';
const id='11111111-1111-4111-8111-111111111111',asset='22222222-2222-4222-8222-222222222222';
const idea={id,state:'active',edit_rev:2,vote_round:3,details:'une idée',title:'Khatarn'};
const rows=new Map([['lore_ideas/'+id,idea]]);
const store={get:async(c,i)=>rows.get(c+'/'+i),getVersioned:async(c,i)=>rows.has(c+'/'+i)?{data:rows.get(c+'/'+i),updateTime:'test-version'}:null,compareAndSet:async(c,i,v,version)=>{assert.equal(version,rows.has(c+'/'+i)?'test-version':undefined);rows.set(c+'/'+i,v);}};
let cloudCalls=[],role='nico';
const config={cloud:'test-at-atelier',key:'123456789012',secret:'fictional-secret-123456'};
const handler=loreImageHandler({authorize:async request=>{if(request.headers.get('Authorization')!=='Bearer TEST')throw Object.assign(Error('Refus'),{public:true,status:403});return{store,role};},newId:()=>asset,fetcher:async(url,options)=>{
 cloudCalls.push({url,options});
 if(url.endsWith('/ping'))return Response.json({status:'ok'});
 if(url.endsWith('/upload'))return Response.json({public_id:'ivalis-atelier/lore/'+id+'/'+asset,type:'authenticated',format:'webp'});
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
 assert.deepEqual(rows.get('lore_ideas/'+id),{...idea,image_asset:asset,edit_rev:3});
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
