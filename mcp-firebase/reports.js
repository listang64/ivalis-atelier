const maxBytes=10*1024*1024,blockSize=350000;
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
export const digest=async b=>hex(await crypto.subtle.digest('SHA-256',b));
const err=(message,status=400)=>Object.assign(new Error(message),{public:true,status});
export function validDate(date){if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;const d=new Date(date+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===date;}
export function pdfBytes(encoded){if(typeof encoded!=='string'||encoded.length>Math.ceil(maxBytes/3)*4||encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw err('PDF base64 invalide.');try{return Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));}catch{throw err('PDF base64 invalide.');}}
export async function requestPDF(request){if(!/^application\/pdf(?:;|$)/i.test(request.headers.get('Content-Type')??''))throw err('Type PDF requis.',415);if(!request.body||Number(request.headers.get('Content-Length'))>maxBytes)throw err('PDF trop volumineux.',413);const a=[];let total=0;const rd=request.body.getReader();for(;;){const {done,value}=await rd.read();if(done)break;total+=value.byteLength;if(total>maxBytes){await rd.cancel();throw err('PDF trop volumineux.',413);}a.push(value);}const b=new Uint8Array(total);let n=0;for(const x of a){b.set(x,n);n+=x.length;}return b;}
export async function reportMeta(store,source,date){if(!validDate(date))throw err('Date invalide.');const old=await store.get('reports',source+'_'+date);if(!old)throw err('Édition introuvable.',404);return {date,bytes:old.size,sha256:old.sha256,source};}
export async function publishPDF(store,source,date,b,uid){
 if(!['muse','journal'].includes(source)||!validDate(date)||!(b instanceof Uint8Array)||!b.length||b.length>maxBytes)throw err('PDF ou date invalide.');const dec=new TextDecoder();if(!dec.decode(b.slice(0,5)).startsWith('%PDF-')||!dec.decode(b.slice(-2048)).includes('%%EOF'))throw err('Le fichier n’est pas un PDF valide.');const sha256=await digest(b),rid=source+'_'+date,old=await store.get('reports',rid);const result={date,bytes:b.byteLength,sha256,source};if(old){if(old.sha256!==sha256||old.size!==b.length)throw err('Une autre édition existe déjà. Aucun écrasement.',409);return {...result,created:false};}
 const count=Math.ceil(b.length/blockSize);if(count>31)throw err('PDF trop volumineux.',413);
 const collection='reports/'+rid+'/chunks',entries=[];
 for(let i=0;i<count;i++){const id=String(i).padStart(4,'0'),chunk=b.slice(i*blockSize,(i+1)*blockSize);entries.push({id,value:{index:i,bytes:chunk,source,sha256,publisher_uid:uid}});}
 const matches=async(prior,entry)=>prior&&prior.index===entry.value.index&&prior.bytes instanceof Uint8Array&&prior.bytes.byteLength===entry.value.bytes.byteLength&&prior.sha256===sha256&&await digest(prior.bytes)===await digest(entry.value.bytes);
 for(let attempt=0;attempt<2;attempt++){
  const existing=new Map((await store.list(collection)).map(x=>[x.index,x]));const missing=[];for(const entry of entries){const prior=existing.get(entry.value.index);if(prior){if(!await matches(prior,entry))throw err('Des morceaux d’une autre édition existent déjà. Aucun écrasement.',409);}else missing.push(entry);}
  try{for(let i=0;i<missing.length;i+=8){const batch=missing.slice(i,i+8);if(store.createMany)await store.createMany(collection,batch);else for(const entry of batch)await store.create(collection,entry.id,entry.value);}break;}catch(e){if(attempt===1)throw e;}
 }
 const final=new Map((await store.list(collection)).map(x=>[x.index,x]));for(const entry of entries)if(!await matches(final.get(entry.value.index),entry))throw err('Relecture du PDF impossible.',503);

 try{await store.create('reports',rid,{date,source,filename:source+'-'+date+'.pdf',size:b.length,sha256,chunk_count:count,mime_type:'application/pdf',publisher_uid:uid});}catch(e){const other=await store.get('reports',rid);if(other?.sha256!==sha256)throw e;return {...result,created:false};}
 const check=await reportMeta(store,source,date);if(check.sha256!==sha256||check.bytes!==b.length)throw err('Publication non confirmée.',503);return {...result,created:true};
}
