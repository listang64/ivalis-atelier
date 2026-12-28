import {sameLoreGroup,loreTileDimensions} from './lore-types.js';
// Balanced constellation layout. A connected component gets one central hub;
// the neighbours form regular, score-ranked rings and subbranches spread outward.
export const tileWidth=224,tileHeight=180;
const pad=42,gap=38,protectedRadius=510,TAU=Math.PI*2,clusterGap=100;
const stable=(a,b)=>a.created_at-b.created_at||a.id.localeCompare(b.id);
const rated=(a,b)=>b.average-a.average||b.vote_count-a.vote_count||stable(a,b);
const pair=(a,b)=>[a,b].sort().join('_');
const sameSpace=(a,b)=>a&&b&&sameLoreGroup(a.category,b.category)&&a.state===b.state;
const extra=p=>p.idea?.space_extra===true;
const separated=(a,b,linked=()=>false)=>{const spacious=extra(a)||extra(b);if(spacious&&!linked(a,b)&&Math.hypot(a.x-b.x,a.y-b.y)<protectedRadius)return false;const spacing=gap*(spacious?2:1);return Math.abs(a.x-b.x)>=tileWidth+spacing||Math.abs(a.y-b.y)>=tileHeight+spacing;};
const point=(p,angle,r)=>({x:p.x+Math.cos(angle)*r,y:p.y+Math.sin(angle)*r,angle});
// Keep dense hubs readable: balance each available ring instead of filling the
// first ring completely and leaving an isolated last satellite on the next.
function ringCounts(n,full){const first=full?10:5,step=full?6:3;if(n<=first)return[n];const caps=[];let total=0;for(let i=0;total<n;i++){const c=first+i*step;caps.push(c);total+=c;}let left=n,remaining=total;return caps.map(c=>{const amount=Math.min(left,Math.max(1,Math.round(left*c/remaining)));left-=amount;remaining-=c;return amount;});}
// Liang-Barsky segment/rectangle collision, to favour unobstructed spokes.
function crosses(a,b,rect){const dx=b.x-a.x,dy=b.y-a.y;let lo=0,hi=1;for(const [p,q] of [[-dx,a.x-(rect.x-tileWidth/2-5)],[dx,(rect.x+tileWidth/2+5)-a.x],[-dy,a.y-(rect.y-tileHeight/2-5)],[dy,(rect.y+tileHeight/2+5)-a.y]]){if(!p){if(q<0)return false;continue;}const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return false;}return lo<.999&&hi>.001;}
function centrality(id,adj){const d=new Map([[id,0]]),q=[id];let sum=0;for(let i=0;i<q.length;i++){const n=q[i],dist=d.get(n);sum+=dist;for(const next of adj.get(n)){if(!d.has(next)){d.set(next,dist+1);q.push(next);}}}return sum;}
function hubFor(group,adj,byId,childrenCount){const max=Math.max(...group.map(id=>adj.get(id).length)),candidates=group.filter(id=>adj.get(id).length===max);const sums=new Map(candidates.map(id=>[id,centrality(id,adj)]));return candidates.sort((a,b)=>sums.get(a)-sums.get(b)||(childrenCount.get(b)??0)-(childrenCount.get(a)??0)||stable(byId.get(a),byId.get(b)))[0];}
// Put the heavier subbranches opposite one another to keep the visual mass balanced.
function assignSlots(ids,angles,size,byId,preferred){const todo=[...ids].sort((a,b)=>size.get(b)-size.get(a)||rated(byId.get(a),byId.get(b))),spots=angles.map((a,i)=>({a,i})),out=[];let x=0,y=0;for(const id of todo){const w=Math.sqrt(size.get(id));spots.sort((a,b)=>out.length===0&&preferred!==undefined&&size.get(id)>1?Math.cos(b.a-preferred)-Math.cos(a.a-preferred)||a.i-b.i:Math.hypot(x+w*Math.cos(a.a),y+w*Math.sin(a.a))-Math.hypot(x+w*Math.cos(b.a),y+w*Math.sin(b.a))||a.i-b.i);const {a,i}=spots.shift();out.push({id,angle:a,i});x+=w*Math.cos(a);y+=w*Math.sin(a);}return out.sort((a,b)=>a.i-b.i);}
function placeRing(parent,ids,placed,size,byId,{full,ring,lastRadius,corridors=[],maxRadius=Infinity,linked}){
 const n=ids.length,mid=full?-Math.PI/2+.24:parent.angle;
 const baseRadius=Math.max((full?255:230)*(extra(parent)||ids.some(id=>byId.get(id).space_extra===true)?2:1),lastRadius?lastRadius+Math.hypot(tileWidth+gap,tileHeight+gap)*.84:0);
 const startAngles=(offset,sweep)=>Array.from({length:n},(_,i)=>full?mid+offset+TAU*i/n:mid+offset+(n===1?0:(i/(n-1)-.5)*sweep));
 let best;
 // Every candidate ring is accepted as a unit: even spacing and distance,
 // never pushing just one sibling far out of alignment.
 for(let radius=baseRadius;radius<=maxRadius;radius+=28){let chosen=null;const offsets=full?Array.from({length:16},(_,i)=>(i+(ring%2?.5:0))*TAU/n/16):[0,.12,-.12,.24,-.24,.36,-.36,.5,-.5,.7,-.7,.9,-.9,1.15,-1.15,1.45,-1.45,1.75,-1.75];const sweeps=full?[TAU]:n===1?[0]:[.5,.65,.8,.9,1,1.1,1.2,1.35,1.5].map(x=>x*Math.PI);
   for(const sweep of sweeps)for(const offset of offsets){const angles=startAngles(offset,sweep),pts=assignSlots(ids,angles,size,byId,full?undefined:parent.angle).map(({id,angle})=>({idea:byId.get(id),...point(parent,angle,radius)}));if(pts.some((p,i)=>!placed.every(b=>separated(p,b,linked))||pts.slice(0,i).some(b=>!separated(p,b,linked))||corridors.some(([a,b])=>crosses(a,b,p))))continue;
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
 return {radius:best.radius,nodes:assignSlots(ids,best.angles,size,byId,full?undefined:parent.angle).map(({id,angle})=>({idea:byId.get(id),...point(parent,angle,best.radius)}))};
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
function expandBranch(node,parent,kids,placed,size,byId,corridors,linked){
 const first=ringCounts(kids.length,true)[0],batch=kids.slice(0,first),dx=node.x-parent.x,dy=node.y-parent.y,old=Math.hypot(dx,dy);if(!old)return null;
 const others=placed.filter(p=>p!==node),axis=Math.atan2(dy,dx);
 const spacing=extra(node)||batch.some(id=>byId.get(id).space_extra===true)?2:1;
 // Try the closest feasible extension with a compact, full satellite ring.
 // Large families still have score-ranked outer rings, just like the root.
 const ringLimit=Math.max(410,Math.ceil(first*57))*spacing;
 let best=null;
 for(let shift=0;shift<=Math.max(950,ringLimit*1.6);shift+=42){
   const candidate={...node,...point(parent,axis,old+shift)};
   if(!others.every(p=>separated(candidate,p,linked))||corridors.some(([a,b])=>crosses(a,b,candidate)))continue;
   if(others.some(p=>p!==parent&&crosses(parent,candidate,p)))continue;
   const paths=[...corridors,[parent,candidate]];
   const result=placeRing(candidate,batch,[...others,candidate],size,byId,{full:true,ring:0,lastRadius:0,corridors:paths,maxRadius:ringLimit,linked});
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
function arrange(group,adj,byId,childrenCount,edges){
 const {hub,tree,queue}=hierarchy(group,adj,byId,childrenCount,edges);
 const linked=(a,b)=>adj.get(a.idea.id).includes(b.idea.id);
 const size=new Map();for(const id of [...queue].reverse())size.set(id,1+tree.get(id).reduce((s,c)=>s+size.get(c),0));
 const local=[{idea:byId.get(hub),x:0,y:0,angle:0}],corridors=[],parents=new Map(),placedById=new Map([[hub,local[0]]]);
 for(const [id,kids] of tree)for(const kid of kids)parents.set(kid,id);
 const addNodes=nodes=>{local.push(...nodes);for(const n of nodes)placedById.set(n.idea.id,n);};
 for(let j=0;j<local.length;j++){
   const p=local[j],kids=tree.get(p.idea.id).sort((a,b)=>rated(byId.get(a),byId.get(b)));if(!kids.length)continue;
   let offset=0,lastRadius=0,ring=0,full=j===0;
   // Small branches stay on their original compact ring. A branch with
   // several satellites may move outward independently, never bending its link.
   if(j!==0&&kids.length>=5){
     const grown=expandBranch(p,placedById.get(parents.get(p.idea.id)),kids,local,size,byId,corridors,linked);
     if(grown){addNodes(grown.result.nodes);offset=grown.first;lastRadius=grown.result.radius;ring=1;full=true;}
   }
   for(const count of ringCounts(kids.length,full).slice(ring)){const batch=kids.slice(offset,offset+count);const result=placeRing(p,batch,local,size,byId,{full,ring,lastRadius,corridors,linked});addNodes(result.nodes);offset+=count;lastRadius=result.radius;ring++;}
 }
 // Symmetric bounds about the hub: each group occupies a centred visual area.
 const halfW=Math.max(...local.map(p=>Math.abs(p.x)+(extra(p)?protectedRadius-tileWidth/2:0)))+tileWidth/2,halfH=Math.max(...local.map(p=>Math.abs(p.y)+(extra(p)?protectedRadius-tileHeight/2:0)))+tileHeight/2;
 return {local,w:halfW*2,h:halfH*2,halfW,halfH,hub};
}
export function layoutLore(ideas,relations=[]){
 const sorted=[...ideas].sort(stable),byId=new Map(sorted.map(i=>[i.id,i])),edges=new Map(),adj=new Map(sorted.map(i=>[i.id,[]])),childrenCount=new Map();
 function add(from,to){const a=byId.get(from),b=byId.get(to);if(!sameSpace(a,b)||from===to||edges.has(pair(from,to)))return;edges.set(pair(from,to),{from,to});adj.get(from).push(to);adj.get(to).push(from);childrenCount.set(from,(childrenCount.get(from)??0)+1);}
 for(const i of sorted)add(i.parent_id,i.id);for(const l of [...relations].sort((a,b)=>pair(a.from,a.to).localeCompare(pair(b.from,b.to))))add(l.from,l.to);
 const seen=new Set(),groups=[];
 for(const i of sorted){if(seen.has(i.id))continue;const group=[i.id];seen.add(i.id);for(let j=0;j<group.length;j++)for(const id of adj.get(group[j])){if(seen.has(id))continue;seen.add(id);group.push(id);}groups.push(arrange(group,adj,byId,childrenCount,[...edges.values()]));}
 // Pack the largest groups first, centre each row and align the groups by their
 // hubs rather than collecting every independent card on the far left.
 groups.sort((a,b)=>Number(byId.get(b.hub).category==='world'&&byId.get(b.hub).title?.trim().toUpperCase()==='IVALIS')-Number(byId.get(a.hub).category==='world'&&byId.get(a.hub).title?.trim().toUpperCase()==='IVALIS')||b.local.length-a.local.length||stable(byId.get(a.hub),byId.get(b.hub)));
 const target=Math.max(850,...groups.map(g=>g.w),Math.sqrt(groups.reduce((sum,g)=>sum+(g.w+clusterGap)*(g.h+clusterGap),0)*1.3));
 const rows=[];for(const g of groups){let row=rows.at(-1);if(!row||row.w+clusterGap+g.w>target){row={groups:[],w:0,h:0};rows.push(row);}row.w+=(row.groups.length?clusterGap:0)+g.w;row.h=Math.max(row.h,g.h);row.groups.push(g);}
 let width=Math.max(320,...rows.map(r=>r.w+2*pad));const boxes=[];let y=pad;
 for(const row of rows){let x=(width-row.w)/2;for(const g of row.groups){for(const b of g.local)boxes.push({idea:b.idea,x:x+g.halfW+b.x-tileWidth/2,y:y+row.h/2+b.y-tileHeight/2});x+=g.w+clusterGap;}y+=row.h+clusterGap;}
 let height=Math.max(250,y-clusterGap+pad);
 const core=boxes.find(b=>b.idea.category==='world'&&b.idea.title?.trim().toUpperCase()==='IVALIS');
 if(core){const cx=core.x+tileWidth/2,cy=core.y+tileHeight/2,halfW=Math.max(cx,width-cx),halfH=Math.max(cy,height-cy);for(const b of boxes){b.x+=halfW-cx;b.y+=halfH-cy;}width=2*halfW;height=2*halfH;}
 const positions=new Map(boxes.map(b=>[b.idea.id,b]));const links=[...edges.values()].map(({from,to})=>({from:positions.get(from),to:positions.get(to)}));
 return {boxes,links,width,height};
}
// Keep outer-ring spokes legible: if a straight connection crosses another
// vignette, route it around the nearest free corner(s) instead of under it.
export function wirePath(from,to,boxes=[]){
 const center=b=>({x:b.x+tileWidth/2,y:b.y+tileHeight/2}),a=center(from),b=center(to),obstacles=boxes.filter(x=>x.idea.id!==from.idea.id&&x.idea.id!==to.idea.id).map(center);
 const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y),clear=(p,q)=>!obstacles.some(o=>crosses(p,q,o));
 let points=[a,b];if(!clear(a,b)){
   const hits=obstacles.filter(o=>crosses(a,b,o)).slice(0,8),corners=hits.flatMap(o=>[-1,1].flatMap(sx=>[-1,1].map(sy=>({x:o.x+sx*(tileWidth/2+17),y:o.y+sy*(tileHeight/2+17)}))));let best=Infinity;
   const consider=path=>{let d=0;for(let i=1;i<path.length;i++){if(!clear(path[i-1],path[i]))return;d+=distance(path[i-1],path[i]);}if(d<best){best=d;points=path;}};
   for(const c of corners)consider([a,c,b]);if(best===Infinity)for(const c of corners)for(const d of corners)if(c!==d)consider([a,c,d,b]);
 }
 const port=(p,q,kind)=>{const dx=q.x-p.x,dy=q.y-p.y,{w,h,shape}=loreTileDimensions(kind);const t=shape==='circle'?w/2/Math.hypot(dx,dy):shape==='diamond'?1/(Math.abs(dx)/(w/2)+Math.abs(dy)/(h/2)):Math.min(w/2/Math.abs(dx),h/2/Math.abs(dy));return {x:p.x+dx*t,y:p.y+dy*t};};
 points[0]=port(a,points[1],from.idea.category);points[points.length-1]=port(b,points.at(-2),to.idea.category);let path=`M${points[0].x} ${points[0].y}`;
 for(let i=1;i<points.length-1;i++){const p=points[i],prev=points[i-1],next=points[i+1],r=Math.min(9,distance(p,prev)/3,distance(p,next)/3);const before={x:p.x+(prev.x-p.x)*r/distance(p,prev),y:p.y+(prev.y-p.y)*r/distance(p,prev)},after={x:p.x+(next.x-p.x)*r/distance(p,next),y:p.y+(next.y-p.y)*r/distance(p,next)};path+=` L${before.x} ${before.y} Q${p.x} ${p.y} ${after.x} ${after.y}`;}
 return path+` L${points.at(-1).x} ${points.at(-1).y}`;
}
