// A stable, compact forest. A child belongs to a single idea in its category.
// Hidden, missing or malformed parents are treated as roots, without losing the idea.
export const tileWidth=224,tileHeight=128;
const dx=tileWidth+42,dy=tileHeight+86,pad=34;
const order=(a,b)=>b.average-a.average||b.vote_count-a.vote_count||a.created_at-b.created_at||a.id.localeCompare(b.id);
export function layoutLore(ideas){
  const sorted=[...ideas].sort(order),byId=new Map(sorted.map(i=>[i.id,i]));
  const children=new Map(sorted.map(i=>[i.id,[]])),roots=[],parent=new Map();
  for(const i of sorted){const p=byId.get(i.parent_id);if(p&&p.id!==i.id&&p.category===i.category&&p.state===i.state)parent.set(i.id,p.id);}
  // Defend against malformed legacy data; break cycles deterministically.
  for(const i of sorted){const seen=new Set([i.id]);let p=parent.get(i.id);while(p){if(seen.has(p)){parent.delete(i.id);break;}seen.add(p);p=parent.get(p);}}
  for(const i of sorted){const p=parent.get(i.id);if(p)children.get(p).push(i);else roots.push(i);}
  const boxes=[],links=[];let rowX=pad,rowY=pad,rowHeight=0,maxX=0,maxY=0;
  function measure(i){const kids=children.get(i.id).map(measure);return {idea:i,kids,span:Math.max(1,kids.reduce((n,k)=>n+k.span,0)),depth:1+Math.max(0,...kids.map(k=>k.depth))};}
  function place(t,x,y){const box={idea:t.idea,x:x+(t.span-1)*dx/2,y};boxes.push(box);let cursor=x;for(const k of t.kids){const child=place(k,cursor,y+dy);links.push({from:box,to:child});cursor+=k.span*dx;}return box;}
  for(const root of roots){const t=measure(root),w=t.span*dx-42,h=t.depth*dy-86;
    if(rowX>pad&&rowX+w>1320){rowX=pad;rowY+=rowHeight+100;rowHeight=0;}
    place(t,rowX,rowY);maxX=Math.max(maxX,rowX+w);maxY=Math.max(maxY,rowY+h);rowX+=w+66;rowHeight=Math.max(rowHeight,h);
  }
  return {boxes,links,width:Math.max(320,maxX+pad),height:Math.max(250,maxY+pad)};
}
