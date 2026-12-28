// Deterministic constellation layout, preserving original parent links and all
// newer cross-links. Components are packed together without overlapping tiles.
export const tileWidth=224,tileHeight=128;
const pad=38,gap=36,TAU=2*Math.PI;
const order=(a,b)=>b.average-a.average||b.vote_count-a.vote_count||a.created_at-b.created_at||a.id.localeCompare(b.id);
const pair=(a,b)=>[a,b].sort().join('_');
export function layoutLore(ideas,relations=[]){
 const sorted=[...ideas].sort(order),byId=new Map(sorted.map(i=>[i.id,i])),edges=new Map(),adj=new Map(sorted.map(i=>[i.id,[]])),incoming=new Set();
 function add(from,to){const a=byId.get(from),b=byId.get(to);if(!a||!b||from===to||a.category!==b.category||a.state!==b.state||edges.has(pair(from,to)))return;edges.set(pair(from,to),{from,to});adj.get(from).push(to);adj.get(to).push(from);incoming.add(to);}
 for(const i of sorted)add(i.parent_id,i.id);for(const l of [...relations].sort((a,b)=>pair(a.from,a.to).localeCompare(pair(b.from,b.to))))add(l.from,l.to);
 for(const v of adj.values())v.sort((a,b)=>order(byId.get(a),byId.get(b)));
 // Choose original parents first, followed by any unvisited cyclic groups.
 const rootOrder=[...sorted.filter(i=>!incoming.has(i.id)),...sorted.filter(i=>incoming.has(i.id))],seen=new Set(),boxes=[];let rowX=pad,rowY=pad,rowHeight=0,maxX=0,maxY=0;
 function free(x,y,placed){return placed.every(b=>Math.abs(x-b.x)>=tileWidth+gap||Math.abs(y-b.y)>=tileHeight+gap);}
 for(const root of rootOrder){if(seen.has(root.id))continue;const local=[{idea:root,x:0,y:0,angle:-Math.PI/2,root:true}];seen.add(root.id);
   for(let j=0;j<local.length;j++){const p=local[j],kids=adj.get(p.idea.id).filter(k=>!seen.has(k));const n=kids.length;if(!n)continue;const sweep=p.root?TAU:Math.PI*1.35,mid=p.root?-Math.PI/2+.24:p.angle;const initial=Math.max(300,(tileWidth+gap)*n/sweep);
     for(let k=0;k<n;k++){const id=kids[k];if(seen.has(id))continue;seen.add(id);const theta=p.root?mid+k*TAU/n:mid+(n===1?0:(k/(n-1)-.5)*sweep);let x,y,a,r=initial;
       // First available slot near the parent; test several directions before increasing distance.
       search:for(;;r+=105){for(const offset of [0,.16,-.16,.33,-.33,.55,-.55,.8,-.8]){a=theta+offset;x=p.x+Math.cos(a)*r;y=p.y+Math.sin(a)*r;if(free(x,y,local))break search;}}
       local.push({idea:byId.get(id),x,y,angle:a});
     }
   }
   const minX=Math.min(...local.map(b=>b.x)),minY=Math.min(...local.map(b=>b.y)),w=Math.max(...local.map(b=>b.x))-minX+tileWidth,h=Math.max(...local.map(b=>b.y))-minY+tileHeight;
   if(rowX>pad&&rowX+w>1320){rowX=pad;rowY+=rowHeight+100;rowHeight=0;}
   for(const b of local)boxes.push({idea:b.idea,x:b.x-minX+rowX,y:b.y-minY+rowY});maxX=Math.max(maxX,rowX+w);maxY=Math.max(maxY,rowY+h);rowX+=w+88;rowHeight=Math.max(rowHeight,h);
 }
 const positions=new Map(boxes.map(b=>[b.idea.id,b]));const links=[...edges.values()].map(({from,to})=>({from:positions.get(from),to:positions.get(to)}));
 return {boxes,links,width:Math.max(320,maxX+pad),height:Math.max(250,maxY+pad)};
}
export function wirePath(from,to){const ax=from.x+tileWidth/2,ay=from.y+tileHeight/2,bx=to.x+tileWidth/2,by=to.y+tileHeight/2,dx=bx-ax,dy=by-ay;const t=Math.min(tileWidth/2/Math.abs(dx),tileHeight/2/Math.abs(dy));const x1=ax+dx*t,y1=ay+dy*t,x2=bx-dx*t,y2=by-dy*t;return `M${x1} ${y1} L${x2} ${y2}`;}
