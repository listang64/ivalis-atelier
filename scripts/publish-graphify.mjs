// Exécuter depuis le dépôt Ivalis, après une génération Graphify.
// Le secret existant doit être fourni par le coffre-fort ou l'environnement,
// jamais dans le code source ni dans les arguments affichés.
import {readFile,stat} from 'node:fs/promises';
import {watch} from 'node:fs';
import {resolve,dirname,basename} from 'node:path';
import {execFileSync} from 'node:child_process';
const args=process.argv.slice(2),keepWatching=args.includes('--watch');
const path=resolve(args.find(x=>x!=='--watch')||'graphify-out/graph.json');
const key=process.env.IVALIS_ATELIER_KEY;
if(!key||!key.startsWith('ivi_mcp_v2_')){console.error('Configurer IVALIS_ATELIER_KEY dans un coffre-fort ou secret d’environnement.');process.exit(1);}
const endpoint=new URL('https://ivalis-atelier-mcp.listang8864.workers.dev/api/architecture');
async function send(){
 const info=await stat(path);if(info.size>15*1024*1024)throw Error('Export Graphify > 15 Mio.');
 const bytes=await readFile(path);const parsed=JSON.parse(bytes.toString('utf8'));if(!Array.isArray(parsed.nodes)||!Array.isArray(parsed.links??parsed.edges))throw Error('Export graph.json incomplet.');
 let commit='';try{commit=execFileSync('git',['rev-parse','HEAD'],{cwd:dirname(path),encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{}
 const url=new URL(endpoint);if(/^[a-f0-9]{40}$/.test(commit))url.searchParams.set('commit',commit);
 const r=await fetch(url,{method:'PUT',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:bytes,redirect:'error',signal:AbortSignal.timeout(120000)});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Publication refusée ('+r.status+').');
 console.log('Graphify '+(data.created?'publié':'déjà synchronisé')+' : '+data.node_count+' nœuds, '+data.link_count+' liens, révision '+data.rev+'.');
}
if(!keepWatching){try{await send();}catch(e){console.error(e.message);process.exitCode=1;}}
else{
 let timer,running=false,pending=false;
 const run=async()=>{if(running){pending=true;return;}running=true;try{await send();}catch(e){console.error(e.message);}finally{running=false;if(pending){pending=false;queue();}}};
 const queue=()=>{clearTimeout(timer);timer=setTimeout(run,1200);};
 watch(dirname(path),(_,name)=>{if(!name||name===basename(path))queue();});await run();
}
