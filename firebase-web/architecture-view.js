import {Network,DataSet} from 'vis-network/standalone/esm/vis-network.js';
const $=id=>document.getElementById(id);
const view=$('architectureView'),canvas=$('archCanvas'),controls=$('archControls'),search=$('archSearch'),select=$('archCommunity');
const palette=['#a78bfa','#38bdf8','#34d399','#fbbf24','#fb7185','#818cf8','#2dd4bf','#f472b6','#f97316','#60a5fa','#a3e635','#c084fc'];
let network=null,graph=null,meta=null,groups=[],groupMap=new Map(),nodeMap=new Map(),adj=new Map(),degree=new Map(),loading=false,full=false,lastCheck=0,searchTimer;
const fmt=new Intl.DateTimeFormat('fr-FR',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Paris'});
const text=(id,value)=>{$(id).textContent=value;};
const makeOption=(label,value)=>{const a=document.createElement('option');a.value=value;a.textContent=label;return a;};
const normalize=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const status=s=>text('archStatus',s);
function install(data){
 graph=data.graph;meta=data.meta;groupMap=new Map();nodeMap=new Map();adj=new Map();degree=new Map();
 for(const x of graph.nodes){nodeMap.set(x.id,x);adj.set(x.id,new Set());degree.set(x.id,0);if(!groupMap.has(x.community))groupMap.set(x.community,{id:x.community,name:x.community_name||'Communauté '+x.community,nodes:[]});const g=groupMap.get(x.community);if(x.community_name)g.name=x.community_name;g.nodes.push(x);}
 for(const e of graph.links){adj.get(e.source)?.add(e.target);adj.get(e.target)?.add(e.source);degree.set(e.source,(degree.get(e.source)||0)+1);degree.set(e.target,(degree.get(e.target)||0)+1);}
 groups=[...groupMap.values()].sort((a,b)=>b.nodes.length-a.nodes.length);groups.forEach((g,i)=>g.color=palette[i%palette.length]);
 const current=select.value;select.replaceChildren(makeOption('Toutes les communautés',''),...groups.map(g=>makeOption(g.name+' · '+g.nodes.length,g.id)));
 if(groupMap.has(current))select.value=current;
 text('archMeta',fmt.format(new Date(meta.created_at))+(meta.commit?' · commit '+meta.commit.slice(0,8):' · import Graphify'));
 text('archCounts',graph.nodes.length.toLocaleString('fr-FR')+' nœuds · '+graph.links.length.toLocaleString('fr-FR')+' liens · '+groups.length+' communautés');
 controls.hidden=false;canvas.hidden=false;draw();
}
function draw(){
 if(!graph||view.hidden)return;
 network?.destroy();network=null;canvas.replaceChildren();let vnodes=[],vedges=[],label='';
 const q=normalize(search.value.trim()),group=select.value;
 let selected=group?groupMap.get(group)?.nodes??[]:graph.nodes;
 if(q){
  const found=selected.filter(n=>normalize(n.label+' '+n.source_file+' '+n.id).includes(q));const ids=new Set(found.map(n=>n.id));
  for(const n of found)for(const id of adj.get(n.id)||[])if(!group||nodeMap.get(id)?.community===group)ids.add(id);
  selected=graph.nodes.filter(n=>ids.has(n.id));label=found.length+' résultat(s) et leurs connexions';
 }
 if(!selected.length){text('archHint','Aucun résultat');text('archDetail','');return;}
 const summary=selected.length>1800&&!q&&!group;
 if(summary){
  const totals=new Map();for(const e of graph.links){const a=nodeMap.get(e.source).community,b=nodeMap.get(e.target).community;if(a===b)continue;const key=JSON.stringify([a,b].sort());totals.set(key,(totals.get(key)||0)+1);}
  vnodes=groups.map(g=>({id:'group:'+g.id,label:g.name+' ('+g.nodes.length+')',color:g.color,value:Math.max(1,g.nodes.length)}));
  vedges=[...totals].map(([key,n])=>{const [a,b]=JSON.parse(key);return {from:'group:'+a,to:'group:'+b,width:Math.min(7,1+Math.log(n)),color:{color:'#54526d',opacity:.65}};});
  label='Vue des communautés : touche une bulle pour explorer ses nœuds.';
 }else{
  const ids=new Set(selected.map(n=>n.id)),showAll=selected.length<=400;
  const maxDeg=Math.max(1,...selected.map(n=>degree.get(n.id)||0));
  const large=selected.length>1800;
  vnodes=selected.map((n,i)=>{const d=degree.get(n.id)||0,c=groupMap.get(n.community)?.color||palette[0],lbl=q||showAll||d>=maxDeg*.12?n.label:'';return {id:n.id,label:lbl,value:Math.max(1,d),color:{background:c,border:c,highlight:{background:'#ffffff',border:c}},...(large?{x:(i%100)*140-7000,y:Math.floor(i/100)*90,fixed:true}:{} )};});
  vedges=graph.links.filter(e=>ids.has(e.source)&&ids.has(e.target)).map(e=>({from:e.source,to:e.target,dashes:e.confidence!=='EXTRACTED',width:e.confidence==='EXTRACTED'?1.5:1,color:{color:'#9396bc',opacity:e.confidence==='EXTRACTED'?.55:.25}}));
  label=label||selected.length+' nœuds · '+vedges.length+' liens dans cette vue';
  if(large)label+=' · disposition fixe pour préserver les performances';
 }
 text('archHint',label);text('archDetail','Sélectionne un nœud pour afficher sa source et ses liens.');
 network=new Network(canvas,{nodes:new DataSet(vnodes),edges:new DataSet(vedges)},{
  layout:{randomSeed:42,improvedLayout:vnodes.length<1000},
  nodes:{shape:'dot',font:{color:'#ece8ff',size:13,strokeWidth:3,strokeColor:'#111224'},scaling:{min:6,max:26}},
  edges:{smooth:vnodes.length<1200?{type:'continuous'}:false,selectionWidth:2},
  interaction:{hover:true,multiselect:false,hideEdgesOnDrag:vnodes.length>800,hideEdgesOnZoom:vnodes.length>800},
  physics:vnodes.length>1800?false:{enabled:true,stabilization:{iterations:180,fit:true},solver:'barnesHut',barnesHut:{gravitationalConstant:-4200,springLength:115,springConstant:.025,damping:.3}}
 });
 network.on('stabilizationIterationsDone',()=>{network?.setOptions({physics:{enabled:false}});});
 network.on('selectNode',({nodes})=>{const id=nodes[0];if(summary){select.value=id.slice(6);search.value='';draw();return;}
  const n=nodeMap.get(id);if(!n)return;const outgoing=graph.links.filter(x=>x.source===id||x.target===id);const details=[n.label,groupMap.get(n.community)?.name,n.source_file+(n.source_location?' · '+n.source_location:''),outgoing.length+' connexion(s)',...outgoing.slice(0,12).map(e=>(e.source===id?'→ ':'← ')+(nodeMap.get(e.source===id?e.target:e.source)?.label||'')+(e.relation?' · '+e.relation:'')+(e.confidence!=='EXTRACTED'?' · '+e.confidence:''))].filter(Boolean);text('archDetail',details.join('\n'));
 });
}
async function load(force=false){
 if(view.hidden||loading||(!force&&Date.now()-lastCheck<15000))return;loading=true;lastCheck=Date.now();
 if(!graph)status('Chargement du graphe…');
 try{const mr=await fetch('/api/architecture/meta',{cache:'no-store'}),latest=await mr.json();if(!mr.ok)throw Error(latest.error||'Graphe indisponible.');
  if(graph&&latest?.rev===meta.rev){status('Graphe Graphify synchronisé.');return;}
  const r=latest?await fetch('/api/architecture',{cache:'no-store'}):null,d=r?await r.json():null;if(r&&!r.ok)throw Error(d.error||'Graphe indisponible.');
  if(!d){status('Aucun export enregistré. Importe le fichier graphify-out/graph.json ou publie-le depuis ton agent de code.');controls.hidden=true;canvas.hidden=true;return;}
  if(!graph||meta.rev!==d.meta.rev)install(d);status('Graphe Graphify synchronisé.');
 }catch(e){status(e.message||'Impossible de charger le graphique.');}finally{loading=false;}
}
select.onchange=draw;search.oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(draw,180);};
$('archReset').onclick=()=>{select.value='';search.value='';draw();};$('archRefresh').onclick=()=>load(true);
$('archPlus').onclick=()=>network?.moveTo({scale:network.getScale()*1.25,animation:false});
$('archMinus').onclick=()=>network?.moveTo({scale:network.getScale()/1.25,animation:false});$('archFit').onclick=()=>network?.fit({animation:false});
function setFull(value){full=value;view.classList.toggle('architecture-full',full);$('archFull').textContent=full?'Quitter le plein écran':'Plein écran';if(network){network.redraw();network.fit({animation:false});}}
$('archFull').onclick=()=>setFull(!full);window.addEventListener('keydown',e=>{if(full&&e.key==='Escape')setFull(false);});
const owner=$('accessIdentity').textContent==='Nico';$('archImport').hidden=!owner;
$('archFile').onchange=async()=>{const f=$('archFile').files[0];if(!f)return;$('archFile').disabled=true;try{
 if(f.size>15*1024*1024)throw Error('Fichier trop volumineux (15 Mio maximum).');
 const raw=await f.text();status('Importation du graphe…');
 const r=await fetch('/api/architecture',{method:'PUT',body:JSON.stringify({graph:raw,commit:$('archCommit').value.trim().toLowerCase()})});const d=await r.json();if(!r.ok)throw Error(d.error||'Import impossible.');
 await load(true);
 }catch(e){status(e.message||'Impossible d’importer.');}finally{$('archFile').value='';$('archFile').disabled=false;}
};
function route(){if(location.hash==='#architecture'){requestAnimationFrame(()=>{void load(true);if(graph)network?.redraw();});}else if(full)setFull(false);}
window.addEventListener('hashchange',route);document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load();});
setInterval(()=>{if(!document.hidden)void load();},60000);route();
