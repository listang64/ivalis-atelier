import {sameLoreGroup,loreTileDimensions} from './lore-types.js';
// Balanced constellation layout. A connected component gets one central hub;
// the neighbours form regular, score-ranked rings and subbranches spread outward.
export const tileWidth=224,tileHeight=180;
const pad=42,gap=38,protectedRadius=510,TAU=Math.PI*2;
// Independent constellations keep a clearly visible corridor of empty space.
// This affects only packing between components, never their internal geometry.
const clusterGap=320;
const stable=(a,b)=>a.created_at-b.created_at||a.id.localeCompare(b.id);
const rated=(a,b)=>b.average-a.average||b.vote_count-a.vote_count||stable(a,b);
const pair=(a,b)=>[a,b].sort().join('_');
const sameSpace=(a,b)=>a&&b&&sameLoreGroup(a.category,b.category)&&a.state===b.state;
const extra=p=>p.idea?.space_extra===true;
// Fixed centre anchors keep the viewport and parent distances stable. Only
// direct children count, independent of votes, filters or descendants.
export const loreParentScale=count=>1+Math.min(3,Math.max(0,count)*3/11);
const scale=p=>p.scale??1;
const halfWidth=p=>tileWidth*scale(p)/2,halfHeight=p=>tileHeight*scale(p)/2;
const keepout=p=>Math.max(protectedRadius,Math.hypot(halfWidth(p),halfHeight(p))+gap);
const cardHalo=Math.hypot(tileWidth/2,tileHeight/2)+gap;
const halo=p=>extra(p)?keepout(p):Math.hypot(halfWidth(p),halfHeight(p))+gap;
const separated=(a,b,linked=()=>false)=>{const spacious=extra(a)||extra(b);if(spacious&&!linked(a,b)&&Math.hypot(a.x-b.x,a.y-b.y)<Math.max(extra(a)?keepout(a):0,extra(b)?keepout(b):0))return false;const spacing=gap*(spacious?2:1);return Math.abs(a.x-b.x)>=halfWidth(a)+halfWidth(b)+spacing||Math.abs(a.y-b.y)>=halfHeight(a)+halfHeight(b)+spacing;};
const point=(p,angle,r)=>({x:p.x+Math.cos(angle)*r,y:p.y+Math.sin(angle)*r,angle});
// Keep dense hubs readable: balance each available ring instead of filling the
// first ring completely and leaving an isolated last satellite on the next.
function ringCounts(n,full){const first=full?10:5,step=full?6:3;if(n<=first)return[n];const caps=[];let total=0;for(let i=0;total<n;i++){const c=first+i*step;caps.push(c);total+=c;}let left=n,remaining=total;return caps.map(c=>{const amount=Math.min(left,Math.max(1,Math.round(left*c/remaining)));left-=amount;remaining-=c;return amount;});}
// Liang-Barsky segment/rectangle collision, to favour unobstructed spokes.
function crosses(a,b,rect){const dx=b.x-a.x,dy=b.y-a.y;let lo=0,hi=1;for(const [p,q] of [[-dx,a.x-(rect.x-halfWidth(rect)-5)],[dx,(rect.x+halfWidth(rect)+5)-a.x],[-dy,a.y-(rect.y-halfHeight(rect)-5)],[dy,(rect.y+halfHeight(rect)+5)-a.y]]){if(!p){if(q<0)return false;continue;}const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return false;}return lo<.999&&hi>.001;}
function centrality(id,adj){const d=new Map([[id,0]]),q=[id];let sum=0;for(let i=0;i<q.length;i++){const n=q[i],dist=d.get(n);sum+=dist;for(const next of adj.get(n)){if(!d.has(next)){d.set(next,dist+1);q.push(next);}}}return sum;}
function hubFor(group,adj,byId,childrenCount){const max=Math.max(...group.map(id=>adj.get(id).length)),candidates=group.filter(id=>adj.get(id).length===max);const sums=new Map(candidates.map(id=>[id,centrality(id,adj)]));return candidates.sort((a,b)=>sums.get(a)-sums.get(b)||(childrenCount.get(b)??0)-(childrenCount.get(a)??0)||stable(byId.get(a),byId.get(b)))[0];}
// Put the heavier subbranches opposite one another to keep the visual mass balanced.
function assignSlots(ids,angles,size,byId,preferred){const todo=[...ids].sort((a,b)=>size.get(b)-size.get(a)||rated(byId.get(a),byId.get(b))),spots=angles.map((a,i)=>({a,i})),out=[];let x=0,y=0;for(const id of todo){const w=Math.sqrt(size.get(id));spots.sort((a,b)=>out.length===0&&preferred!==undefined&&size.get(id)>1?Math.cos(b.a-preferred)-Math.cos(a.a-preferred)||a.i-b.i:Math.hypot(x+w*Math.cos(a.a),y+w*Math.sin(a.a))-Math.hypot(x+w*Math.cos(b.a),y+w*Math.sin(b.a))||a.i-b.i);const {a,i}=spots.shift();out.push({id,angle:a,i});x+=w*Math.cos(a);y+=w*Math.sin(a);}return out.sort((a,b)=>a.i-b.i);}
function placeRing(parent,ids,placed,size,byId,{full,ring,lastRadius,corridors=[],maxRadius=Infinity,linked,node}){
 const n=ids.length,mid=full?-Math.PI/2+.24:parent.angle;
 const baseRadius=Math.max((full?255:230)*(extra(parent)||ids.some(id=>byId.get(id).space_extra===true)?2:1),lastRadius?lastRadius+Math.hypot(tileWidth+gap,tileHeight+gap)*.84:0);
 const startAngles=(offset,sweep)=>Array.from({length:n},(_,i)=>full?mid+offset+TAU*i/n:mid+offset+(n===1?0:(i/(n-1)-.5)*sweep));
 let best;
 // Every candidate ring is accepted as a unit: even spacing and distance,
 // never pushing just one sibling far out of alignment.
 for(let radius=baseRadius;radius<=maxRadius;radius+=28){let chosen=null;const offsets=full?Array.from({length:16},(_,i)=>(i+(ring%2?.5:0))*TAU/n/16):[0,.12,-.12,.24,-.24,.36,-.36,.5,-.5,.7,-.7,.9,-.9,1.15,-1.15,1.45,-1.45,1.75,-1.75];const sweeps=full?[TAU]:n===1?[0]:[.5,.65,.8,.9,1,1.1,1.2,1.35,1.5].map(x=>x*Math.PI);
   for(const sweep of sweeps)for(const offset of offsets){const angles=startAngles(offset,sweep),pts=assignSlots(ids,angles,size,byId,full?undefined:parent.angle).map(({id,angle})=>({...node(id),...point(parent,angle,radius)}));if(pts.some((p,i)=>!placed.every(b=>separated(p,b,linked))||pts.slice(0,i).some(b=>!separated(p,b,linked))||corridors.some(([a,b])=>crosses(a,b,p))))continue;
     const obstruction=pts.reduce((sum,p)=>sum+placed.filter(b=>b!==parent&&crosses(parent,p,b)).length,0);
     const dx=pts.reduce((s,p)=>s+p.x-parent.x,0)/n,dy=pts.reduce((s,p)=>s+p.y-parent.y,0)/n;
     const score=obstruction*200+(full?Math.hypot(dx,dy)*.1:Math.abs(offset)*20+Math.abs(sweep-Math.PI)*5)+Math.abs(offset)*.01;
     if(!chosen||score<chosen.score)chosen={angles,radius,score,obstruction};
   }
   // Stay on the closest viable ring. A wire detour is preferable to
   // sending a child far away even though a closer free position exists.
   if(chosen){best=chosen;break;}
 }
 if(!best)return null;
 return {radius:best.radius,nodes:assignSlots(ids,best.angles,size,byId,full?undefined:parent.angle).map(({id,angle})=>({...node(id),...point(parent,angle,best.radius)}))};
}
// Preserve the real creation hierarchy. Additional relations can connect separate
// families, but never reverse a parent-child chain merely because a child has
// more links than its original parent.
function hierarchy(group,adj,byId,childrenCount,edges){
 const centre=group.find(id=>byId.get(id).category==='world'&&byId.get(id).title?.trim().toUpperCase()==='IVALIS');
 const groupSet=new Set(group),parent=new Map(),rootOf=id=>{while(parent.has(id))id=parent.get(id);return id;};
 for(const id of [...group].sort((a,b)=>stable(byId.get(a),byId.get(b)))){const p=byId.get(id).parent_id;if(groupSet.has(p)&&adj.get(id).includes(p)&&rootOf(p)!==id)parent.set(id,p);}
 if(!parent.size){const hub=centre??hubFor(group,adj,byId,childrenCount),tree=new Map(group.map(id=>[id,[]])),queue=[hub],seen=new Set(queue);for(let i=0;i<queue.length;i++)for(const id of [...adj.get(queue[i])].sort((a,b)=>stable(byId.get(a),byId.get(b)))){if(seen.has(id))continue;seen.add(id);queue.push(id);tree.get(queue[i]).push(id);}return {hub,tree,queue};}
 // Pick the original root of the largest actual family as the centre.
 if(centre){let child=centre,p=parent.get(child);parent.delete(child);while(p){const next=parent.get(p);parent.set(p,child);child=p;p=next;}}
 const counts=new Map();for(const id of group){const r=rootOf(id);counts.set(r,(counts.get(r)??0)+1);}
 const hub=centre??[...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a)||adj.get(b).length-adj.get(a).length||stable(byId.get(a),byId.get(b)))[0];
 const connected=new Set(group.filter(id=>rootOf(id)===hub));
 // Join other original families only at their roots, via a real connecting edge.
 // Secondary cross-links remain visible, without stealing any existing child.
 while(connected.size<group.length){const options=edges.filter(e=>groupSet.has(e.from)&&groupSet.has(e.to)&&connected.has(e.from)!==connected.has(e.to)).map(e=>{const inside=connected.has(e.from)?e.from:e.to,outside=inside===e.from?e.to:e.from,root=rootOf(outside);return {inside,outside,root,direct:outside===root};});
   if(!options.length)break;options.sort((a,b)=>Number(b.direct)-Number(a.direct)||(counts.get(b.root)??0)-(counts.get(a.root)??0)||stable(byId.get(a.inside),byId.get(b.inside))||stable(byId.get(a.root),byId.get(b.root)));const {inside,root}=options[0];parent.set(root,inside);for(const id of group)if(rootOf(id)===hub)connected.add(id);
 }
 const tree=new Map(group.map(id=>[id,[]]));for(const [id,p] of parent)tree.get(p).push(id);const queue=[hub];for(let j=0;j<queue.length;j++)queue.push(...tree.get(queue[j]));return {hub,tree,queue};
}
// For a growing satellite branch, create the room at its source instead of
// throwing its children onto long, bent spokes. Slide only along the original
// parent-to-child ray, reserve its unobstructed wire, and settle the first
// complete ring as a unit. Subsequent placements must keep that corridor free.
function expandBranch(node,parent,kids,placed,size,byId,corridors,linked,makeNode){
 const first=ringCounts(kids.length,true)[0],batch=kids.slice(0,first),dx=node.x-parent.x,dy=node.y-parent.y,old=Math.hypot(dx,dy);if(!old)return null;
 const others=placed.filter(p=>p!==node),axis=Math.atan2(dy,dx);
 const spacing=extra(node)||batch.some(id=>byId.get(id).space_extra===true)?2:1;
 // Try the closest feasible extension with a compact, full satellite ring.
 // Large families still have score-ranked outer rings, just like the root.
 // The search limit must leave room for a larger parent, but the
 // ring still starts at the usual radius and only grows on collision.
 const clearance=Math.hypot(halfWidth(node)+Math.max(...batch.map(id=>halfWidth(makeNode(id))))+gap,halfHeight(node)+Math.max(...batch.map(id=>halfHeight(makeNode(id))))+gap);
 const ringLimit=Math.max(410,Math.ceil(first*57),Math.ceil(clearance)+28)*spacing;
 let best=null;
 for(let shift=0;shift<=Math.max(950,ringLimit*1.6);shift+=42){
   const candidate={...node,...point(parent,axis,old+shift)};
   if(!others.every(p=>separated(candidate,p,linked))||corridors.some(([a,b])=>crosses(a,b,candidate)))continue;
   if(others.some(p=>p!==parent&&crosses(parent,candidate,p)))continue;
   const paths=[...corridors,[parent,candidate]];
   const result=placeRing(candidate,batch,[...others,candidate],size,byId,{full:true,ring:0,lastRadius:0,corridors:paths,maxRadius:ringLimit,linked,node:makeNode});
   if(!result)continue;
   if(result.nodes.some(p=>others.some(b=>crosses(candidate,p,b))))continue;
   const cost=shift+result.radius*1.6;
   if(!best||cost<best.cost)best={candidate,result,first,cost};
   if(best&&shift+255*spacing*1.6>best.cost)break;
 }
 if(!best)return null;
 Object.assign(node,best.candidate);
 corridors.push([parent,node]);
 return best;
}
// Exact intersection check for the straight-line drawing. A shared
// endpoint is allowed, but overlapping rays and any other contact are not.
const orient=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const closeToZero=n=>Math.abs(n)<1e-5;
const onSegment=(a,b,c)=>closeToZero(orient(a,b,c))&&c.x>=Math.min(a.x,b.x)-1e-5&&c.x<=Math.max(a.x,b.x)+1e-5&&c.y>=Math.min(a.y,b.y)-1e-5&&c.y<=Math.max(a.y,b.y)+1e-5;
export function straightEdgesCross(a,b,c,d){
 const shared=[a,b].find(p=>p===c||p===d||p.idea?.id!==undefined&&(p.idea.id===c.idea?.id||p.idea.id===d.idea?.id));
 if(shared){const same=p=>p===shared||p.idea?.id!==undefined&&p.idea.id===shared.idea?.id,u=same(a)?b:a,v=same(c)?d:c;return closeToZero(orient(shared,u,v))&&((u.x-shared.x)*(v.x-shared.x)+(u.y-shared.y)*(v.y-shared.y))>0;}
 const o1=orient(a,b,c),o2=orient(a,b,d),o3=orient(c,d,a),o4=orient(c,d,b);
 return ((o1>0&&o2<0||o1<0&&o2>0)&&(o3>0&&o4<0||o3<0&&o4>0))||onSegment(a,b,c)||onSegment(a,b,d)||onSegment(c,d,a)||onSegment(c,d,b);
}
function planar(local,tree){
 const pos=new Map(local.map(p=>[p.idea.id,p])),wires=[];for(const [id,kids] of tree)for(const kid of kids){const a=pos.get(id),b=pos.get(kid);if(!a||!b)return false;if(local.some(p=>p!==a&&p!==b&&crosses(a,b,p)))return false;if(wires.some(([c,d])=>straightEdgesCross(a,b,c,d)))return false;wires.push([a,b]);}
 return true;
}
// Dense constellations are built bottom-up. Each child and ALL its descendants
// occupy a private angular sector seen from the parent, including an incoming
// corridor. The padded bounding disk lies wholly inside that sector. Sectors
// never overlap, so straight spokes cannot cross or pass through other cards.
// The inner/outer ring still follows votes for ordinary siblings; a full
// subbranch may slide farther out along its own straight spoke.
function sectorLayout(hub,tree,byId,node){
 const pack=(id,root)=>{
  const idea=byId.get(id),centre={...node(id),x:0,y:0,angle:0},kids=[...tree.get(id)].sort((a,b)=>rated(byId.get(a),byId.get(b)));
  const ownHalo=halo(centre);
  if(!kids.length)return {nodes:[centre],radius:ownHalo,breadth:ownHalo};
  const items=kids.map(k=>({id:k,pack:pack(k,false),ring:0}));
  let cursor=0;for(const [ring,n] of ringCounts(items.length,true).entries()){for(const it of items.slice(cursor,cursor+n))it.ring=ring;cursor+=n;}
  // Reserve a little asymmetric space on the incoming side of every
  // non-root hub so the parent wire can enter without hitting a satellite.
  const sweep=root?TAU:TAU-Math.PI/3,mid=root?-Math.PI/2+.24:0;
  // Alternate larger families around the hub. Give them more angular
  // width than a leaf without starving other siblings of their own sectors.
  const ordered=[...items].sort((a,b)=>b.pack.breadth-a.pack.breadth||rated(byId.get(a.id),byId.get(b.id)));
  const slots=[];for(let i=0;i<ordered.length;i++){if(i%2)slots.unshift(ordered[i]);else slots.push(ordered[i]);}
  const total=slots.reduce((s,it)=>s+Math.sqrt(it.pack.breadth/cardHalo),0);
  let angle=mid-sweep/2;
  for(const it of slots){const span=sweep*Math.sqrt(it.pack.breadth/cardHalo)/total;it.angle=angle+span/2;angle+=span;
   // Reserve every padded card in the whole branch, not an oversized
   // circular envelope. In the branch's local coordinates the distance
   // to the nearest sector boundary is (r+x)sin(half)-|y|cos(half).
   // This keeps long outward-growing branches compact even at depth.
   const half=Math.min(Math.PI/2,span/2),sn=Math.sin(half),cs=Math.cos(half);
   it.minimum=Math.max(...it.pack.nodes.map((p,j)=>{
     const h=halo(p);
     const sector=(h+Math.abs(p.y)*cs)/sn-p.x;
     const clearance=(idea.space_extra&&j>0?keepout(centre):Math.hypot(halfWidth(centre),halfHeight(centre))+gap)+h-p.x;
     return Math.max(sector,clearance);
   }));
  }
  const rings=[];for(const it of items){const leaf=it.pack.nodes.length===1;let r=rings[it.ring]??0;if(leaf)r=Math.max(r,it.minimum,(idea.space_extra?510:255));rings[it.ring]=r;}
  for(let n=0;n<rings.length;n++)rings[n]=Math.max(rings[n]??0,n?rings[n-1]+cardHalo*1.65:(idea.space_extra?510:255));
  const outer=rings.at(-1),nodes=[centre];
  for(const it of slots){
   const branched=it.pack.nodes.length>1;
   let r=Math.max(rings[it.ring],it.minimum,idea.space_extra?keepout(centre):0);
   if(branched)r=Math.max(r,outer+Math.min(260,it.pack.breadth*.45));
   const x=Math.cos(it.angle)*r,y=Math.sin(it.angle)*r,co=Math.cos(it.angle),si=Math.sin(it.angle);
   for(const p of it.pack.nodes)nodes.push({...p,x:x+p.x*co-p.y*si,y:y+p.x*si+p.y*co,angle:p.angle+it.angle});
  }
  return {nodes,radius:Math.max(ownHalo,...nodes.map(p=>Math.hypot(p.x,p.y)+halo(p))),breadth:Math.max(ownHalo,...nodes.map(p=>Math.abs(p.y)+halo(p)))};
 };
 return pack(hub,true).nodes;
}
function orientForViewport(local,aspect){
 if(!Number.isFinite(aspect)||aspect<=0||local.length<2)return local;
 let best=local,score=-Infinity;
 for(let k=0;k<12;k++){const a=k*Math.PI/12,co=Math.cos(a),si=Math.sin(a),rot=local.map(p=>({...p,x:p.x*co-p.y*si,y:p.x*si+p.y*co,angle:p.angle+a}));
   const w=Math.max(...rot.map(p=>Math.abs(p.x)+(extra(p)?keepout(p):halfWidth(p)))),h=Math.max(...rot.map(p=>Math.abs(p.y)+(extra(p)?keepout(p):halfHeight(p))));
   const fit=Math.min(aspect/(2*w+2*pad),1/(2*h+2*pad));if(fit>score+1e-10){best=rot;score=fit;}
 }
 return best;
}
function arrange(group,adj,byId,childrenCount,edges,aspect,scaleParents){
 const {hub,tree,queue}=hierarchy(group,adj,byId,childrenCount,edges);
 const desiredScale=id=>scaleParents?loreParentScale(tree.get(id).length):1;
 const linked=(a,b)=>adj.get(a.idea.id).includes(b.idea.id);
 const size=new Map();for(const id of [...queue].reverse())size.set(id,1+tree.get(id).reduce((s,c)=>s+size.get(c),0));
 const isTree=edges.filter(e=>tree.has(e.from)&&tree.has(e.to)).length===group.length-1, dense=isTree&&[...tree].some(([id,kids])=>kids.length>=(id===hub?6:5)&&kids.some(k=>tree.get(k).length));
 function place(node){
 let local=[{...node(hub),x:0,y:0,angle:0}];const corridors=[],parents=new Map(),placedById=new Map([[hub,local[0]]]);
 for(const [id,kids] of tree)for(const kid of kids)parents.set(kid,id);
 const addNodes=nodes=>{local.push(...nodes);for(const n of nodes)placedById.set(n.idea.id,n);};
 if(!dense)for(let j=0;j<local.length;j++){
   const p=local[j],kids=tree.get(p.idea.id).sort((a,b)=>rated(byId.get(a),byId.get(b)));if(!kids.length)continue;
   let offset=0,lastRadius=0,ring=0,full=j===0;
   // Small branches stay on their original compact ring. A branch with
   // several satellites may move outward independently, never bending its link.
   if(j!==0&&kids.length>=5){
     const grown=expandBranch(p,placedById.get(parents.get(p.idea.id)),kids,local,size,byId,corridors,linked,node);
     if(grown){addNodes(grown.result.nodes);offset=grown.first;lastRadius=grown.result.radius;ring=1;full=true;}
   }
   for(const count of ringCounts(kids.length,full).slice(ring)){const batch=kids.slice(offset,offset+count);const result=placeRing(p,batch,local,size,byId,{full,ring,lastRadius,corridors,linked,node});addNodes(result.nodes);offset+=count;lastRadius=result.radius;ring++;}
 }
 if(isTree&&(dense||!planar(local,tree)))local=orientForViewport(sectorLayout(hub,tree,byId,node),aspect);
 return local;
 }
 // Start from the exact layout of equal-sized cards. Grow around each
 // unchanged centre; only recompute positioning if a real collision occurs.
 const original=place(id=>({idea:byId.get(id),scale:1}));
 let local=original.map(p=>({...p,scale:desiredScale(p.idea.id)}));
 const clear=local.every((p,i)=>local.slice(0,i).every(q=>separated(p,q,linked)))&&(!isTree||planar(local,tree));
 if(!clear&&scaleParents)local=place(id=>({idea:byId.get(id),scale:desiredScale(id)}));
 // Symmetric bounds about the hub: each group occupies a centred visual area.
 const halfW=Math.max(...local.map(p=>Math.abs(p.x)+(extra(p)?keepout(p):halfWidth(p)))),halfH=Math.max(...local.map(p=>Math.abs(p.y)+(extra(p)?keepout(p):halfHeight(p))));
 return {local,w:halfW*2,h:halfH*2,halfW,halfH,hub};
}
export function layoutLore(ideas,relations=[],{aspect,scaleParents=true}={}){
 const sorted=[...ideas].sort(stable),byId=new Map(sorted.map(i=>[i.id,i])),edges=new Map(),adj=new Map(sorted.map(i=>[i.id,[]])),childrenCount=new Map();
 function add(from,to){const a=byId.get(from),b=byId.get(to);if(!sameSpace(a,b)||from===to||edges.has(pair(from,to)))return;edges.set(pair(from,to),{from,to});adj.get(from).push(to);adj.get(to).push(from);childrenCount.set(from,(childrenCount.get(from)??0)+1);}
 for(const i of sorted)add(i.parent_id,i.id);for(const l of [...relations].sort((a,b)=>pair(a.from,a.to).localeCompare(pair(b.from,b.to))))add(l.from,l.to);
 const seen=new Set(),groups=[];
 for(const i of sorted){if(seen.has(i.id))continue;const group=[i.id];seen.add(i.id);for(let j=0;j<group.length;j++)for(const id of adj.get(group[j])){if(seen.has(id))continue;seen.add(id);group.push(id);}groups.push(arrange(group,adj,byId,childrenCount,[...edges.values()],aspect,scaleParents));}
 // Pack the largest groups first, centre each row and align the groups by their
 // hubs rather than collecting every independent card on the far left.
 groups.sort((a,b)=>Number(byId.get(b.hub).category==='world'&&byId.get(b.hub).title?.trim().toUpperCase()==='IVALIS')-Number(byId.get(a.hub).category==='world'&&byId.get(a.hub).title?.trim().toUpperCase()==='IVALIS')||b.local.length-a.local.length||stable(byId.get(a.hub),byId.get(b.hub)));
 const target=Math.max(850,...groups.map(g=>g.w),Math.sqrt(groups.reduce((sum,g)=>sum+(g.w+clusterGap)*(g.h+clusterGap),0)*1.3));
 const rows=[];for(const g of groups){let row=rows.at(-1);if(!row||row.w+clusterGap+g.w>target){row={groups:[],w:0,h:0};rows.push(row);}row.w+=(row.groups.length?clusterGap:0)+g.w;row.h=Math.max(row.h,g.h);row.groups.push(g);}
 let width=Math.max(320,...rows.map(r=>r.w+2*pad));const boxes=[];let y=pad;
 for(const row of rows){let x=(width-row.w)/2;for(const g of row.groups){for(const b of g.local)boxes.push({idea:b.idea,scale:b.scale,x:x+g.halfW+b.x-tileWidth/2,y:y+row.h/2+b.y-tileHeight/2});x+=g.w+clusterGap;}y+=row.h+clusterGap;}
 let height=Math.max(250,y-clusterGap+pad);
 const core=boxes.find(b=>b.idea.category==='world'&&b.idea.title?.trim().toUpperCase()==='IVALIS');
 if(core){const cx=core.x+tileWidth/2,cy=core.y+tileHeight/2,halfW=Math.max(cx,width-cx),halfH=Math.max(cy,height-cy);for(const b of boxes){b.x+=halfW-cx;b.y+=halfH-cy;}width=2*halfW;height=2*halfH;}
 const positions=new Map(boxes.map(b=>[b.idea.id,b]));const links=[...edges.values()].map(({from,to})=>({from:positions.get(from),to:positions.get(to)}));
 return {boxes,links,width,height};
}
// Always draw a single straight segment between the visible tile boundaries.
// Placement, not a bent wire, is responsible for making room.
export function wirePath(from,to){
 const center=b=>({x:b.x+tileWidth/2,y:b.y+tileHeight/2}),a=center(from),b=center(to);
 const port=(p,q,box)=>{const dx=q.x-p.x,dy=q.y-p.y,{w,h,shape}=loreTileDimensions(box.idea.category),s=scale(box);const t=s*(shape==='circle'?w/2/Math.hypot(dx,dy):shape==='hexagon'?Math.min(h/2/Math.abs(dy),1/(Math.abs(dx)/(w/2)+Math.abs(dy)/h)):Math.min(w/2/Math.abs(dx),h/2/Math.abs(dy)));return {x:p.x+dx*t,y:p.y+dy*t};};
 const p=port(a,b,from),q=port(b,a,to);
 return `M${p.x} ${p.y} L${q.x} ${q.y}`;
}

// A wash belongs to a connected component, never to a vote or a category.
// The layout already separates component rectangles by 320 units. Keeping
// every pigment mask inside a 145-unit expansion makes overlap impossible,
// even when one component is large, asymmetrical, or contains a scaled hub.
const washMargin=145;
const washPalette=[32,184,275,112,8,219,332,48,161,250,352,96,145,199,295,18];
const washHash=text=>{let h=2166136261;for(const c of String(text)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;};
const hueDistance=(a,b)=>Math.min(Math.abs(a-b),360-Math.abs(a-b));
const washCentre=b=>({x:b.x+tileWidth/2,y:b.y+tileHeight/2});
const nfmt=n=>Math.round(n*100)/100;
function washLobe(b){
 const c=washCentre(b),w=tileWidth*(b.scale??1)/2+115,h=tileHeight*(b.scale??1)/2+115,seed=washHash(b.idea.id),exponent=Math.max(.64,.86-((b.scale??1)-1)*.07),points=[];
 // Slightly irregular superellipse: broad, rounded lobes surround each card,
 // while its original centre, dimensions, and interactive hitbox stay intact.
 for(let i=0;i<32;i++){const a=i*Math.PI/16,co=Math.cos(a),si=Math.sin(a),jitter=1+.014*Math.sin(a*3+seed%17)+.01*Math.cos(a*5+seed%23);
  points.push({x:c.x+Math.sign(co)*Math.pow(Math.abs(co),exponent)*w*jitter,y:c.y+Math.sign(si)*Math.pow(Math.abs(si),exponent)*h*jitter});}
 const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2}),p=mid(points.at(-1),points[0]);let d='M '+nfmt(p.x)+' '+nfmt(p.y);
 for(let i=0;i<points.length;i++){const a=points[i],m=mid(a,points[(i+1)%points.length]);d+=' Q '+nfmt(a.x)+' '+nfmt(a.y)+' '+nfmt(m.x)+' '+nfmt(m.y);}
 return d+' Z';
}
function washBounds(boxes){
 const minX=Math.min(...boxes.map(b=>washCentre(b).x-tileWidth*(b.scale??1)/2))-washMargin,maxX=Math.max(...boxes.map(b=>washCentre(b).x+tileWidth*(b.scale??1)/2))+washMargin;
 const minY=Math.min(...boxes.map(b=>washCentre(b).y-tileHeight*(b.scale??1)/2))-washMargin,maxY=Math.max(...boxes.map(b=>washCentre(b).y+tileHeight*(b.scale??1)/2))+washMargin;
 return {x:minX,y:minY,w:maxX-minX,h:maxY-minY};
}
const washDistance=(a,b)=>Math.hypot(Math.max(0,a.x-b.x-b.w,b.x-a.x-a.w),Math.max(0,a.y-b.y-b.h,b.y-a.y-a.h));
export function loreWatercolors(layout){
 const byId=new Map(layout.boxes.map(b=>[b.idea.id,b])),adj=new Map(layout.boxes.map(b=>[b.idea.id,[]]));
 for(const {from,to} of layout.links){adj.get(from.idea.id)?.push(to.idea.id);adj.get(to.idea.id)?.push(from.idea.id);}
 const seen=new Set(),groups=[];
 for(const start of [...layout.boxes].sort((a,b)=>stable(a.idea,b.idea))){
  const id=start.idea.id;if(seen.has(id))continue;
  const ids=[id];seen.add(id);
  for(let i=0;i<ids.length;i++)for(const child of adj.get(ids[i]))if(!seen.has(child)){seen.add(child);ids.push(child);}
  const members=ids.map(i=>byId.get(i)),set=new Set(ids),seed=washHash(id),bounds=washBounds(members);
  const links=layout.links.filter(l=>set.has(l.from.idea.id)&&set.has(l.to.idea.id)).map(l=>({from:washCentre(l.from),to:washCentre(l.to),width:230+washHash(pair(l.from.idea.id,l.to.idea.id))%31}));
  // Fill wedges between close, neighboring branches of a hub so a
  // constellation reads as one generous flowing stain, not a series
  // of individual squares or thin sticks. Long distant branches retain
  // their curved, distinct extensions rather than a giant convex hull.
  const fans=[];
  for(const node of members){
   const c=washCentre(node),neighbors=adj.get(node.idea.id).map(id=>{const p=washCentre(byId.get(id));return {...p,angle:Math.atan2(p.y-c.y,p.x-c.x),r:Math.hypot(p.x-c.x,p.y-c.y)};}).sort((a,b)=>a.angle-b.angle);
   if(neighbors.length<2)continue;
   for(let j=0;j<neighbors.length;j++){const a=neighbors[j],b=neighbors[(j+1)%neighbors.length],angle=(b.angle-a.angle+TAU)%TAU,dist=Math.hypot(a.x-b.x,a.y-b.y);
    if(angle>0&&angle<Math.PI*.61&&dist<Math.max(470,Math.min(850,(a.r+b.r)*.58)))fans.push([c,a,b]);}
  }
  groups.push({id,ids,seed,bounds,lobes:members.map(washLobe),links,fans});
 }
 // Prefer distinct hues, choosing the most contrasting one among nearby
 // constellations. Reuse across very large maps is distant, never adjacent.
 const used=new Set();
 for(let i=0;i<groups.length;i++){
  const g=groups[i],near=groups.slice(0,i).filter(p=>washDistance(g.bounds,p.bounds)<360);
  const candidates=washPalette.map((h,k)=>({h,k,contrast:near.length?Math.min(...near.map(p=>hueDistance(h,p.hue))):180,unused:!used.has(h),tie:(k+g.seed)%washPalette.length}));
  candidates.sort((a,b)=>Number(b.contrast>=48)-Number(a.contrast>=48)||Number(b.unused)-Number(a.unused)||b.contrast-a.contrast||a.tie-b.tie);
  g.hue=candidates[0].h;used.add(g.hue);
 }
 return groups;
}
