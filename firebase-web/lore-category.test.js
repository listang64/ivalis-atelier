import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loreSections} from './lore-map.js';
test('three visible lore maps and preserved creation types',()=>{
 assert.deepEqual(loreSections.map(x=>x[0]),['world','scenarios','other']);
 const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
 for(const [key,label] of loreSections)assert.ok(html.includes('<option value="'+key+'">'+label+'</option>'));
});

import {layoutLore,tileWidth,tileHeight,wirePath,straightEdgesCross,loreParentScale} from './lore-layout.js';
test('automatic forest layout has no overlapping tiles and places linked ideas below parents',()=>{const ideas=Array.from({length:80},(_,i)=>({id:String(i),category:'monsters',state:'active',average:i%5+1,vote_count:1,created_at:i,...(i%4?{parent_id:String(Math.floor((i-1)/3))}:{})}));const g=layoutLore(ideas);assert.equal(g.boxes.length,ideas.length);assert.equal(g.links.length,60);for(const l of g.links)assert.notEqual(l.from.idea.id,l.to.idea.id);for(let i=0;i<g.boxes.length;i++)for(let j=i+1;j<g.boxes.length;j++){const a=g.boxes[i],b=g.boxes[j];assert.ok(Math.abs(a.x-b.x)>=tileWidth*(a.scale+b.scale)/2||Math.abs(a.y-b.y)>=tileHeight*(a.scale+b.scale)/2);}assert.deepEqual(layoutLore([...ideas].reverse()),g);});
test('missing or archived parent and malformed cycles retain all ideas',()=>{const base={category:'monsters',state:'active',average:3,vote_count:1,created_at:0};const ideas=[{...base,id:'a',parent_id:'b'},{...base,id:'b',parent_id:'a'},{...base,id:'c',parent_id:'missing'},{...base,id:'d',parent_id:'d'}];const g=layoutLore(ideas);assert.equal(g.boxes.length,4);assert.equal(g.links.length,1);});

test('linked groups form a constellation around the parent and preserve cross links',()=>{const base={category:'monsters',state:'active',average:4,vote_count:1,created_at:0};const ideas=[{...base,id:'a'},{...base,id:'b',parent_id:'a'},{...base,id:'c',parent_id:'a'},{...base,id:'d',parent_id:'a'},{...base,id:'e',parent_id:'a'},{...base,id:'f'}];const links=[{from:'a',to:'f'},{from:'b',to:'c'}];const g=layoutLore(ideas,links),root=g.boxes.find(b=>b.idea.id==='a');assert.equal(g.links.length,6);assert.ok(g.boxes.some(b=>b.x<root.x));assert.ok(g.boxes.some(b=>b.x>root.x));assert.ok(g.boxes.some(b=>b.y<root.y));assert.ok(g.boxes.some(b=>b.y>root.y));for(let i=0;i<g.boxes.length;i++)for(let j=i+1;j<g.boxes.length;j++){const a=g.boxes[i],b=g.boxes[j];assert.ok(Math.abs(a.x-b.x)>=tileWidth*(a.scale+b.scale)/2||Math.abs(a.y-b.y)>=tileHeight*(a.scale+b.scale)/2);}assert.deepEqual(layoutLore([...ideas].reverse(),[...links].reverse()),g);});

test('dominant idea is centred even if a peripheral idea was proposed first',()=>{
 const base={category:'monsters',state:'active',average:3,vote_count:1};const ideas=[{...base,id:'old',created_at:0},{...base,id:'hub',created_at:1},{...base,id:'b',created_at:2},{...base,id:'c',created_at:3},{...base,id:'d',created_at:4}];
 const related=[{from:'old',to:'hub'},{from:'hub',to:'b'},{from:'hub',to:'c'},{from:'hub',to:'d'}];const g=layoutLore(ideas,related);const h=g.boxes.find(b=>b.idea.id==='hub');assert.equal(g.boxes[0].idea.id,'hub');assert.ok(Math.abs(h.x+tileWidth/2-g.width/2)<.01);assert.ok(Math.abs(h.y+tileHeight/2-g.height/2)<.01);const distances=g.boxes.filter(b=>b!==h).map(b=>Math.hypot(b.x-h.x,b.y-h.y));assert.ok(Math.max(...distances)-Math.min(...distances)<.001);assert.equal(g.boxes.filter(b=>b.x<h.x).length,2);assert.equal(g.boxes.filter(b=>b.x>h.x).length,2);
});
test('large constellations use score-ranked inner and outer rings; no overlaps or edge losses',()=>{
 const base={category:'monsters',state:'active',vote_count:1};const hub={...base,id:'hub',created_at:0,average:3};const ideas=[hub,...Array.from({length:24},(_,i)=>({...base,id:'n'+i,created_at:i+1,average:(24-i)/5,parent_id:'hub'}))];const g=layoutLore(ideas);const h=g.boxes.find(b=>b.idea.id==='hub');const peers=g.boxes.filter(b=>b!==h).sort((a,b)=>b.idea.average-a.idea.average);const ring=peers.map(b=>Math.round(Math.hypot(b.x-h.x,b.y-h.y)));assert.ok(new Set(ring).size>1);for(let i=1;i<ring.length;i++)assert.ok(ring[i]>=ring[i-1]);assert.equal(g.links.length,24);assert.equal(g.boxes.length,25);for(let i=0;i<g.boxes.length;i++)for(let j=i+1;j<g.boxes.length;j++){const a=g.boxes[i],b=g.boxes[j];assert.ok(Math.abs(a.x-b.x)>=tileWidth*(a.scale+b.scale)/2||Math.abs(a.y-b.y)>=tileHeight*(a.scale+b.scale)/2);}assert.deepEqual(layoutLore([...ideas].reverse()),g);
});

test('wires always remain straight even when the layout is being evaluated',()=>{const a={idea:{id:'a'},x:0,y:0},b={idea:{id:'b'},x:800,y:0},c={idea:{id:'c'},x:400,y:0};assert.ok(!wirePath(a,b,[a,b]).includes('Q'));assert.ok(!wirePath(a,b,[a,b,c]).includes('Q'));});

test('mixed world types are connected in one stable layout without data migration',()=>{const base={state:'active',average:4,vote_count:1,created_at:1};const ideas=[{...base,id:'a',category:'world'},{...base,id:'m',category:'monsters',parent_id:'a'},{...base,id:'p',category:'characters'},{...base,id:'s',category:'scenarios'}];const links=[{from:'m',to:'p'},{from:'p',to:'s'}];const g=layoutLore(ideas,links);assert.equal(g.links.length,2);assert.equal(g.boxes.length,4);assert.deepEqual(g,layoutLore([...ideas].reverse(),[...links].reverse()));});

test('extra space doubles the local linked distance and restores the original arrangement',()=>{const base={category:'world',state:'active',average:4,vote_count:1,created_at:1};const a={...base,id:'a'},b={...base,id:'b',parent_id:'a',created_at:2};const normal=layoutLore([a,b]),expanded=layoutLore([{...a,space_extra:true},b]);const dist=g=>Math.hypot(g.boxes[0].x-g.boxes[1].x,g.boxes[0].y-g.boxes[1].y);assert.ok(dist(expanded)>=dist(normal)*1.95);assert.equal(expanded.links.length,1);const restored=layoutLore([{...a,space_extra:false},b]);assert.deepEqual(restored.boxes.map(p=>[p.x,p.y]),normal.boxes.map(p=>[p.x,p.y]));});

test('original parent remains central even when a subregion has more children; direct children stay close',()=>{
 const base={category:'world',state:'active',vote_count:1,average:4};const ideas=[{...base,id:'ivalis',created_at:1},{...base,id:'terres',created_at:2,parent_id:'ivalis',average:5},{...base,id:'desert',created_at:3,parent_id:'ivalis'},{...base,id:'vallee',created_at:4,parent_id:'ivalis'},{...base,id:'capital',created_at:5,parent_id:'terres'},{...base,id:'lac',created_at:6,parent_id:'terres'},{...base,id:'loup',created_at:7,parent_id:'terres',category:'monsters'}];const g=layoutLore(ideas);assert.equal(g.boxes[0].idea.id,'ivalis');const boxes=new Map(g.boxes.map(b=>[b.idea.id,b])),distance=(a,b)=>Math.hypot(boxes.get(a).x-boxes.get(b).x,boxes.get(a).y-boxes.get(b).y);const direct=['terres','desert','vallee'].map(id=>distance(id,'ivalis'));assert.ok(Math.max(...direct)-Math.min(...direct)<.001);assert.ok(Math.max(...direct)<350+tileWidth/2*(boxes.get("ivalis").scale+boxes.get("terres").scale-2));for(const id of ['capital','lac','loup'])assert.ok(distance(id,'terres')<400+tileWidth/2*(boxes.get('terres').scale-1));assert.equal(g.links.length,6);for(let i=0;i<g.boxes.length;i++)for(let j=i+1;j<g.boxes.length;j++){const a=g.boxes[i],b=g.boxes[j];assert.ok(Math.abs(a.x-b.x)>=tileWidth*(a.scale+b.scale)/2||Math.abs(a.y-b.y)>=tileHeight*(a.scale+b.scale)/2);}});

test('a named world nucleus stays central and four mixed children use a compact balanced arc',()=>{
 const base={category:'world',state:'active',vote_count:1,average:4};
 const ideas=[{...base,id:'a',title:'IVALIS',created_at:1},{...base,id:'b',created_at:2,parent_id:'a',average:5},{...base,id:'c',created_at:3,parent_id:'a'},{...base,id:'d',created_at:4,parent_id:'a'},{...base,id:'e',created_at:5,parent_id:'b'},{...base,id:'f',created_at:6,parent_id:'b',average:3},{...base,id:'g',created_at:7,parent_id:'b',category:'monsters',average:5},{...base,id:'h',created_at:8,parent_id:'b',category:'characters',average:3}];
 const g=layoutLore(ideas);const b=new Map(g.boxes.map(x=>[x.idea.id,x]));const dist=(a,c)=>Math.hypot(b.get(a).x-b.get(c).x,b.get(a).y-b.get(c).y);
 assert.equal(g.boxes[0].idea.id,'a');
 for(const ids of [['a','b','c','d'],['b','e','f','g','h']]){const ds=ids.slice(1).map(id=>dist(ids[0],id));assert.ok(Math.max(...ds)<350+tileWidth/2*(b.get(ids[0]).scale+Math.max(...ids.slice(1).map(id=>b.get(id).scale))-2),ds.join(','));assert.ok(Math.max(...ds)-Math.min(...ds)<.001);}
 assert.ok(g.width<1500,g.width);assert.ok(g.height<1800,g.height);
 assert.ok(Math.abs(b.get('a').x+tileWidth/2-g.width/2)<.01);assert.ok(Math.abs(b.get('a').y+tileHeight/2-g.height/2)<.01);
 const unrelated={...base,id:'independent',created_at:9};const expanded=layoutLore([...ideas,unrelated]);assert.equal(expanded.links.length,g.links.length);const core=expanded.boxes.find(x=>x.idea.id==='a');assert.ok(Math.abs(core.x+tileWidth/2-expanded.width/2)<.01);assert.ok(Math.abs(core.y+tileHeight/2-expanded.height/2)<.01);
});
test('explicit IVALIS nucleus takes precedence over a larger linked original family without creating links',()=>{
 const base={category:'world',state:'active',vote_count:1,average:4};
 const ideas=[{...base,id:'region',created_at:1},{...base,id:'b',parent_id:'region',created_at:2},{...base,id:'c',parent_id:'region',created_at:3},{...base,id:'core',title:'IVALIS',created_at:4}];
 const g=layoutLore(ideas,[{from:'region',to:'core'}]);assert.equal(g.boxes[0].idea.id,'core');assert.equal(g.links.length,3);
});

test('growing branch extends on a straight axis and gives six satellites one compact circle',()=>{
 const base={category:'world',state:'active',vote_count:1,average:4};
 const baseIdeas=[{...base,id:'a',title:'IVALIS',created_at:1},{...base,id:'b',created_at:2,parent_id:'a',average:5},{...base,id:'c',created_at:3,parent_id:'a'},{...base,id:'d',created_at:4,parent_id:'a'},{...base,id:'e',created_at:5,parent_id:'b'},{...base,id:'f',created_at:6,parent_id:'b',average:3},{...base,id:'g',created_at:7,parent_id:'b',category:'monsters',average:5},{...base,id:'h',created_at:8,parent_id:'b',category:'characters',average:3}];
 for(const spaced of [false,true]){
   const ideas=[...baseIdeas,...Array.from({length:6},(_,i)=>({...base,id:'test'+i,created_at:9+i,parent_id:'e',average:1}))].map(i=>({...i,space_extra:spaced&&i.id==='b'}));
   const g=layoutLore(ideas),pos=new Map(g.boxes.map(b=>[b.idea.id,b])),dist=(a,b)=>Math.hypot(pos.get(a).x-pos.get(b).x,pos.get(a).y-pos.get(b).y);
   const childDistances=Array.from({length:6},(_,i)=>dist('e','test'+i));
   assert.ok(dist('b','e')>dist('b','h')+100);assert.ok(Math.max(...childDistances)<400+tileWidth/2*(pos.get('e').scale-1)+20,childDistances.join(','));assert.ok(Math.max(...childDistances)-Math.min(...childDistances)<.001);
   const path=(a,b)=>wirePath(pos.get(a),pos.get(b),g.boxes);assert.ok(!path('b','e').includes('Q'));for(let i=0;i<6;i++)assert.ok(!path('e','test'+i).includes('Q'));
   for(let i=0;i<g.boxes.length;i++)for(let j=i+1;j<g.boxes.length;j++){const a=g.boxes[i],b=g.boxes[j];assert.ok(Math.abs(a.x-b.x)>=tileWidth*(a.scale+b.scale)/2||Math.abs(a.y-b.y)>=tileHeight*(a.scale+b.scale)/2);}
   assert.deepEqual(layoutLore([...ideas].reverse()),g);
 }
});
test('extra space keeps both indirect descendants and independent components outside the protected nucleus',()=>{
 const base={category:'world',state:'active',vote_count:1,average:4};
 const ideas=[{...base,id:'a',title:'IVALIS',created_at:1,space_extra:true},{...base,id:'b',created_at:2,parent_id:'a'},{...base,id:'c',created_at:3,parent_id:'a'},{...base,id:'d',created_at:4,parent_id:'b'},{...base,id:'e',created_at:5,parent_id:'b'},{...base,id:'f',created_at:6},{...base,id:'g',created_at:7,parent_id:'f'}];
 const g=layoutLore(ideas),pos=new Map(g.boxes.map(b=>[b.idea.id,b])),dist=(a,b)=>Math.hypot(pos.get(a).x-pos.get(b).x,pos.get(a).y-pos.get(b).y);
 for(const id of ['d','e','f','g'])assert.ok(dist('a',id)>=510,id+': '+dist('a',id));
 assert.equal(g.links.length,5);assert.equal(g.boxes.length,7);
});

import {parentCandidates,loreParentMap} from './lore-types.js';
test('parent selector sorts by distance, excluding self and descendants',()=>{
 const base={category:'world',state:'active',created_at:1,title:'Test'};
 const a={...base,id:'a'},b={...base,id:'b'},c={...base,id:'c'},d={...base,id:'d',parent_id:'a'},e={...base,id:'e',category:'other'};
 const boxes=[{idea:a,x:0,y:0},{idea:b,x:1000,y:0},{idea:c,x:50,y:0},{idea:d,x:10,y:0}];
 assert.deepEqual(parentCandidates(a,[a,b,c,d,e],{boxes}).map(i=>i.id),['c','b']);
 const old=[{from:'a',to:'b',created_at:1},{from:'c',to:'b',created_at:2}];assert.equal(loreParentMap([a,b,c],old).get('b'),'a');assert.equal(loreParentMap([a,{...b,parent_id:null},c],old).has('b'),false);
});

import {isLoreAwaitingVote} from './lore-map.js';
test('the red pulse covers unread content and pending votes; only places are dashed',()=>{
 assert.equal(isLoreAwaitingVote({state:'active',own_rating:null,average:5}),true);
 assert.equal(isLoreAwaitingVote({state:'active',own_rating:1,average:1}),false);
 assert.equal(isLoreAwaitingVote({state:'archived',own_rating:null,average:3}),false);
 const css=readFileSync(new URL('./lore-map.css',import.meta.url),'utf8');
 assert.match(css,/\.lore-tile:is\(\.lore-unread-idea,\.lore-awaiting\)::after\s*\{/);
 assert.match(css,/animation:lore-vote-pulse 2\.8s ease-in-out infinite/);
 const js=readFileSync(new URL('./lore-map.js',import.meta.url),'utf8');
 assert.match(js,/else if\(place\)\{const outline=svg\('svg'\)/);
 assert.doesNotMatch(js,/else if\(awaiting\|\|place\)/);
 assert.doesNotMatch(css,/lore-awaiting[^{}]+\{[^{}]*stroke-dasharray/);
 assert.match(css,/prefers-reduced-motion:reduce[\s\S]*\.lore-tile:is\(\.lore-unread-idea,\.lore-awaiting\)::after\{animation:none/);
});

// Independent checks on every rendered line, including contact with a
// third tile's conservative rectangle. A line may share its own endpoint.
function assertPlanarForest(g){
 const center=b=>({idea:b.idea,scale:b.scale,x:b.x+tileWidth/2,y:b.y+tileHeight/2});
 const points=new Map(g.boxes.map(b=>[b.idea.id,center(b)]));
 const wires=g.links.map(l=>[points.get(l.from.idea.id),points.get(l.to.idea.id)]);
 for(let i=0;i<wires.length;i++){const [a,b]=wires[i];for(let j=i+1;j<wires.length;j++)assert.ok(!straightEdgesCross(a,b,...wires[j]),'Crossing '+a.idea.id+'–'+b.idea.id);
  for(const p of points.values()){if(p===a||p===b)continue;const corners=[{x:p.x-tileWidth*p.scale/2,y:p.y-tileHeight*p.scale/2},{x:p.x+tileWidth*p.scale/2,y:p.y-tileHeight*p.scale/2},{x:p.x+tileWidth*p.scale/2,y:p.y+tileHeight*p.scale/2},{x:p.x-tileWidth*p.scale/2,y:p.y+tileHeight*p.scale/2}];for(let j=0;j<4;j++)assert.ok(!straightEdgesCross(a,b,corners[j],corners[(j+1)%4]),'Wire through '+p.idea.id);}
  assert.match(wirePath(g.links[i].from,g.links[i].to),/^M[-.\de+]+ [-.\de+]+ L[-.\de+]+ [-.\de+]+$/);
 }
 for(let i=0;i<g.boxes.length;i++)for(let j=i+1;j<g.boxes.length;j++){const a=g.boxes[i],b=g.boxes[j];assert.ok(Math.abs(a.x-b.x)>=tileWidth*(a.scale+b.scale)/2||Math.abs(a.y-b.y)>=tileHeight*(a.scale+b.scale)/2,'overlap');}
}
test('second ring reserves the regional family’s own sector, every straight wire remains clear',()=>{
 const b={category:'world',state:'active',average:3,vote_count:1};
 for(const n of [8,10,11,12,16,25])for(const extra of [false,true]){
   const ideas=[{...b,id:'root',title:'IVALIS',created_at:1,average:5,space_extra:extra},{...b,id:'region',created_at:2,parent_id:'root',average:4},...Array.from({length:n-1},(_,i)=>({...b,id:'region'+i,parent_id:'root',created_at:i+3,average:2+(i%3)})),...Array.from({length:4},(_,i)=>({...b,id:'child'+i,parent_id:'region',created_at:50+i,category:i===0?'monsters':i===1?'characters':'world'}))];
   const g=layoutLore(ideas);assert.equal(g.boxes.length,ideas.length);assert.equal(g.links.length,ideas.length-1);assertPlanarForest(g);
   const p=new Map(g.boxes.map(x=>[x.idea.id,x])),dist=(a,b)=>Math.hypot(p.get(a).x-p.get(b).x,p.get(a).y-p.get(b).y);
   assert.ok(dist('root','region')>Math.max(...ideas.filter(x=>x.parent_id==='root'&&x.id!=='region').map(x=>dist('root',x.id))));
   const ordinary=ideas.filter(i=>i.parent_id==='root'&&i.id!=='region').sort((a,b)=>b.average-a.average||a.created_at-b.created_at);for(let i=1;i<ordinary.length;i++)assert.ok(dist('root',ordinary[i].id)>=dist('root',ordinary[i-1].id)-.001);
   if(extra)for(const child of ideas.filter(x=>x.parent_id==='region'))assert.ok(dist('root',child.id)>=510);
   assert.deepEqual(layoutLore([...ideas].reverse()),g);
 }
});
test('varied multi-level trees never cross straight connections or overlap',()=>{
 const b={category:'world',state:'active',average:3,vote_count:1};
 for(let seed=1;seed<=15;seed++){
  let r=seed;const next=()=>{r=(r*1664525+1013904223)>>>0;return r/4294967296;};
  const ideas=[{...b,id:'root',title:'IVALIS',created_at:0}];for(let i=1;i<32;i++){const parent=ideas[Math.floor(next()*i)];ideas.push({...b,id:'node'+i,parent_id:parent.id,created_at:i,category:['world','monsters','characters'][Math.floor(next()*3)],average:1+Math.floor(next()*5),space_extra:next()<.08});}
  const g=layoutLore(ideas);assert.equal(g.links.length,31);assertPlanarForest(g);
 }
});
test('a desktop-wide sector drawing rotates without losing planarity or parent placement',()=>{
 const b={category:'world',state:'active',average:3,vote_count:1},ideas=[{...b,id:'root',title:'IVALIS',created_at:1},{...b,id:'branch',parent_id:'root',created_at:2},...Array.from({length:10},(_,i)=>({...b,id:'leaf'+i,parent_id:'root',created_at:i+3})),...Array.from({length:4},(_,i)=>({...b,id:'child'+i,parent_id:'branch',created_at:30+i}))];
 const portrait=layoutLore(ideas,[],{aspect:.6}),desktop=layoutLore(ideas,[],{aspect:2});assertPlanarForest(portrait);assertPlanarForest(desktop);assert.ok(desktop.width>desktop.height);
 const fit=g=>Math.min(2/g.width,1/g.height);assert.ok(fit(desktop)>=fit(portrait));
});

import {resizeLoreViewport} from './lore-map.js';
test('entering and leaving full screen fits the overview or preserves the panned centre',()=>{
 const layout={width:1000,height:800},small={w:350,h:400},large={w:390,h:844},s=(350-28)/1000;
 const fitted={s,x:(350-1000*s)/2,y:(400-800*s)/2};
 const expanded=resizeLoreViewport(fitted,small,large,layout);assert.ok(expanded.s>s);
 assert.deepEqual(resizeLoreViewport(expanded,large,small,layout),fitted);
 const panned={s:1.4,x:-80,y:31};const next=resizeLoreViewport(panned,small,large,layout);
 assert.equal(next.s,panned.s);assert.equal(next.x,panned.x+20);assert.equal(next.y,panned.y+222);
 assert.deepEqual(resizeLoreViewport(next,large,small,layout),panned);
});

test('review rendering preserves plain text and accents without marking unchanged words',async()=>{
 const {nextLoreReview,reviewRuns,pendingLoreReview}=await import('./lore-review.js');
 const old={title:'Ville',details:'Un lac gelé. 🐺',vote_round:0},next={title:'Ville',details:'Un lac immense. 🐺'};
 const review_changes=nextLoreReview(old,next,{},'ben');
 const review=pendingLoreReview({...next,vote_round:1,review_changes},'nico',null);
 assert.deepEqual(reviewRuns(next.details,review.details),[{text:'Un lac ',changed:false},{text:'immense',changed:true},{text:'. 🐺',changed:false}]);
 assert.equal(pendingLoreReview({...next,vote_round:1,review_changes},'nico',4),null);
 assert.equal(pendingLoreReview({...next,vote_round:1,review_changes},'ben',null),null);
});

test('Lore prompt preserves the complete idea text and Ivalis visual style',async()=>{
 const {loreImagePrompt,ivalisVisualStyle}=await import('./lore-prompt.js');
 const idea={title:'Terres givrées',details:'Climat rude.\n- Hiver très long.'};
 const prompt=loreImagePrompt(idea);
 assert.ok(prompt.includes(idea.title+'\n\n'+idea.details));
 assert.ok(prompt.indexOf(ivalisVisualStyle)<prompt.indexOf('SUJET À ILLUSTRER'));assert.match(prompt,/jamais d[’']armure de plates médiévale/i);assert.ok(prompt.includes('Aucun texte, titre, logo ou inscription.'));
});

test('independent groups have a visible clearance without stretching their own links',()=>{
 const base={category:'world',state:'active',vote_count:1,average:3};
 const main=[{...base,id:'root',title:'IVALIS',created_at:1},...Array.from({length:11},(_,i)=>({...base,id:'region'+i,parent_id:'root',created_at:2+i})),...Array.from({length:4},(_,i)=>({...base,id:'site'+i,parent_id:'region0',created_at:13+i,category:i===0?'monsters':'world'}))];
 const separate=[{...base,id:'past',title:'Un passé',created_at:20},{...base,id:'person',category:'characters',parent_id:'past',created_at:21}];
 const single=[{...base,id:'independent',created_at:22}];
 const sets=[main,separate,single],bounds=boxes=>({left:Math.min(...boxes.map(b=>b.x+tileWidth*(1-b.scale)/2)),right:Math.max(...boxes.map(b=>b.x+tileWidth*(1+b.scale)/2)),top:Math.min(...boxes.map(b=>b.y+tileHeight*(1-b.scale)/2)),bottom:Math.max(...boxes.map(b=>b.y+tileHeight*(1+b.scale)/2))});
 for(const aspect of [1.5,.65,2.1]){
  const layout=layoutLore(sets.flat(),[],{aspect}),pos=new Map(layout.boxes.map(b=>[b.idea.id,b]));
  const rectangles=sets.map(s=>bounds(s.map(i=>pos.get(i.id))));
  for(let i=0;i<rectangles.length;i++)for(let j=i+1;j<rectangles.length;j++){
   const a=rectangles[i],b=rectangles[j];assert.ok(Math.max(b.left-a.right,a.left-b.right,b.top-a.bottom,a.top-b.bottom)>=319.99,'Independent components need an empty corridor');
  }
  for(const s of sets){
   const isolated=layoutLore(s,[],{aspect}),first=isolated.boxes[0],combined=pos.get(first.idea.id);
   for(const b of isolated.boxes){const p=pos.get(b.idea.id);assert.ok(Math.abs((p.x-combined.x)-(b.x-first.x))<.001);assert.ok(Math.abs((p.y-combined.y)-(b.y-first.y))<.001);}
  }
  assert.equal(layout.links.length,main.length-1+separate.length-1);
  assert.ok(Math.abs(pos.get('root').x+tileWidth/2-layout.width/2)<.01);
  assert.ok(Math.abs(pos.get('root').y+tileHeight/2-layout.height/2)<.01);
  for(let i=0;i<layout.links.length;i++)for(let j=i+1;j<layout.links.length;j++){const a=layout.links[i],b=layout.links[j];assert.equal(straightEdgesCross(a.from,a.to,b.from,b.to),false);}
 }
});

test('direct child counts enlarge the root and intermediate parents, capped at four times, with straight clear wires',()=>{
 const base={category:'world',state:'active',average:3,vote_count:1};
 const ideas=[{...base,id:'root',title:'IVALIS',created_at:0},...Array.from({length:11},(_,i)=>({...base,id:'region'+i,parent_id:'root',created_at:i+1})),...Array.from({length:4},(_,i)=>({...base,id:'site'+i,parent_id:'region0',created_at:i+12,category:i===0?'monsters':i===1?'characters':'world'})),{...base,id:'clans',parent_id:'site2',created_at:16},...Array.from({length:3},(_,i)=>({...base,id:'clan'+i,parent_id:'clans',created_at:i+17})),{...base,id:'independent',created_at:20}];
 for(const aspect of [.6,1.33,2]){
  const g=layoutLore(ideas,[],{aspect}),pos=new Map(g.boxes.map(b=>[b.idea.id,b]));
  assert.equal(pos.get('root').scale,4);assert.equal(pos.get('region0').scale,loreParentScale(4));assert.equal(pos.get('clans').scale,loreParentScale(3));assert.equal(pos.get('clan0').scale,1);assert.equal(pos.get('independent').scale,1);assert.equal(loreParentScale(100),4);
  assertPlanarForest(g);
  for(const b of g.boxes){const x=b.x+tileWidth/2,y=b.y+tileHeight/2;assert.ok(x-tileWidth*b.scale/2>=0&&x+tileWidth*b.scale/2<=g.width&&y-tileHeight*b.scale/2>=0&&y+tileHeight*b.scale/2<=g.height);}
  assert.deepEqual(layoutLore([...ideas].reverse(),[],{aspect}),g);
 }
 const from={idea:{category:'world'},x:0,y:0,scale:4},to={idea:{category:'world'},x:1000,y:0,scale:1};
 assert.equal(wirePath(from,to),'M560 90 L1000 90');
 assert.equal(loreParentScale(0),1);assert.equal(loreParentScale(11),4);for(let n=1;n<11;n++)assert.ok(Math.abs((loreParentScale(n)-1)-3*n/11)<1e-8);
});

test('roomy parent tiles enlarge in place with identical centre-to-centre connections',()=>{
 const base={category:'world',state:'active',average:3,vote_count:1},ideas=[{...base,id:'root',title:'IVALIS',created_at:0},...Array.from({length:20},(_,i)=>({...base,id:'child'+i,parent_id:'root',created_at:i+1}))];
 const before=layoutLore(ideas,[],{scaleParents:false}),after=layoutLore(ideas);
 const relative=g=>g.links.map(({from,to})=>[to.idea.id,to.x-from.x,to.y-from.y]);
 const a=relative(before),b=relative(after);
 for(let i=0;i<a.length;i++){assert.equal(a[i][0],b[i][0]);assert.ok(Math.abs(a[i][1]-b[i][1])<.001);assert.ok(Math.abs(a[i][2]-b[i][2])<.001);}
 assert.equal(after.boxes[0].scale,4);assertPlanarForest(after);
});
test('tight parent tiles only extend links enough to keep the cards apart',()=>{
 const base={category:'world',state:'active',average:3,vote_count:1},ideas=[{...base,id:'root',title:'IVALIS',created_at:0},...Array.from({length:3},(_,i)=>({...base,id:'child'+i,parent_id:'root',created_at:i+1}))];
 const before=layoutLore(ideas,[],{scaleParents:false}),after=layoutLore(ideas),distance=g=>Math.hypot(g.links[0].to.x-g.links[0].from.x,g.links[0].to.y-g.links[0].from.y);
 assert.ok(distance(after)>=distance(before));assert.ok(distance(after)-distance(before)<100);assertPlanarForest(after);
});
test('wire currents use fast staggered stable timing and respect reduced motion',async()=>{
 const {loreFlowTiming}=await import('./lore-map.js'),timings=Array.from({length:12},(_,i)=>loreFlowTiming('root','child'+i));
 assert.ok(new Set(timings.map(t=>t.duration)).size>5);assert.ok(new Set(timings.map(t=>t.begin)).size>5);assert.deepEqual(loreFlowTiming('root','child3'),timings[3]);
 for(const t of timings){assert.ok(parseFloat(t.duration)>=.583&&parseFloat(t.duration)<1.05);assert.ok(parseFloat(t.begin)<=0);}
 for(let i=0;i<timings.length;i++){let hash=2166136261;for(const c of 'root>child'+i)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;assert.ok(Math.abs(parseFloat(timings[i].duration)*3-(1.75+(hash%140)/100))<.0016);}
 const css=readFileSync(new URL('./lore-map.css',import.meta.url),'utf8');assert.match(css,/lore-flow-overlay[^}]*pointer-events:none/);
 const js=readFileSync(new URL('./lore-map.js',import.meta.url),'utf8');assert.match(js,/createLinearGradient/);assert.match(js,/Math.hypot\(wire.ex-wire.x,wire.ey-wire.y\)/);assert.match(js,/lineWidth=13.8\*view.s/);assert.match(js,/lineWidth=4.8\*view.s/);assert.match(js,/prefers-reduced-motion/);assert.doesNotMatch(js,/flowPulse|animateMotion|animateTransform/);
 const {loreCurrentSegment}=await import('./lore-map.js');const a=loreCurrentSegment(1000,.2),b=loreCurrentSegment(1000,.5);assert.ok(a&&b&&b.start>a.start&&b.end>a.end);assert.equal(loreCurrentSegment(1000,.9),null);assert.ok(Math.abs(b.end-b.start-45)<.00001);for(const length of [80,160,320,640,1280]){const segment=loreCurrentSegment(length,.4);assert.ok(Math.abs(segment.head-segment.tail-45)<.00001);assert.ok(Math.abs(segment.end-segment.start-45)<.00001);}const short=loreCurrentSegment(12,.4);assert.ok(short&&short.end<=12&&short.start>=0);
});

test('focus branches exclude every ancestor and unrelated idea; breadcrumbs include all ancestors',async()=>{
 const {loreBranch,loreAncestry}=await import('./lore-types.js'),base={category:'world',state:'active'};
 const ideas=[{...base,id:'root'},{...base,id:'north',parent_id:'root'},{...base,id:'capital',parent_id:'north'},{...base,id:'monster',category:'monsters',parent_id:'capital'},{...base,id:'person',category:'characters',parent_id:'monster'},{...base,id:'south',parent_id:'root'},{...base,id:'independent'},{...base,id:'archived',state:'archived',parent_id:'capital'}];
 assert.deepEqual(loreBranch(ideas,'capital').map(i=>i.id),['capital','monster','person']);
 assert.deepEqual(loreAncestry(ideas,'capital').map(i=>i.id),['root','north','capital']);
 assert.deepEqual(loreAncestry(ideas,'independent').map(i=>i.id),['independent']);
 assert.deepEqual(loreBranch(ideas,'person').map(i=>i.id),['person']);
 const css=readFileSync(new URL('./lore-map.css',import.meta.url),'utf8');assert.match(css,/lore-map-visibility\.lore-map-hidden\{opacity:0!important;visibility:hidden;pointer-events:none!important;transition:opacity \.24s/);assert.match(css,/lore-fullscreen \.lore-map-navigation \.lore-type-filters\{display:flex/);
});

test('character hexagon wires meet the six straight sides at the correct ports',()=>{
 const from={idea:{id:'hex',category:'characters'},x:0,y:0};
 for(const [dx,dy] of [[500,0],[0,500],[500,500],[-500,200],[125,-500]]){
  const to={idea:{id:'rect',category:'world'},x:dx,y:dy};
  const [x,y]=wirePath(from,to).match(/[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi).map(Number);
  const px=Math.abs(x-tileWidth/2),py=Math.abs(y-tileHeight/2);
  assert.ok(Math.abs(Math.max(py/90,px/112+py/180)-1)<1e-8);
  assert.ok(Math.abs((x-tileWidth/2)*dy-(y-tileHeight/2)*dx)<1e-7);
 }
});

import {matchesLoreSearch} from './lore-map.js';
test('lore text search matches title or full details, ignoring case and accents',()=>{
 const idea={title:'Terres givrées',details:'Un loup argenté.\nL’ancienne forêt.'};
 assert.equal(matchesLoreSearch(idea,'GIVREES'),true);
 assert.equal(matchesLoreSearch(idea,'loup argente'),true);
 assert.equal(matchesLoreSearch(idea,"l'ancienne foret"),true);
 assert.equal(matchesLoreSearch(idea,'volcan'),false);
 assert.equal(matchesLoreSearch(idea,'[.*]'),false);
 assert.equal(matchesLoreSearch(idea,'   '),true);
});

test('image prompts use edited text, correct race and mandatory empty-place constraint without editing idea',async()=>{
 const {loreImagePrompt,loreRaces,loreIdeaPromptText,ivalisVisualStyle}=await import('./lore-prompt.js');
 assert.deepEqual(loreRaces.map(r=>r.name),['Humain','Ondari','Vargen','Ankylar','Ophior','Gob','Éthéré']);
 const idea={category:'characters',title:'Le trappeur',details:'Pelage blanc\nNotes inutiles',is_place:false};
 const copy=structuredClone(idea),race=loreRaces.find(r=>r.name==='Vargen');
 assert.equal(loreIdeaPromptText(idea),'Le trappeur\n\nPelage blanc\nNotes inutiles');
 const prompt=loreImagePrompt(idea,{ideaText:'Vieux trappeur, pelage blanc',race});
 assert.match(prompt,/RACE DU PERSONNAGE : Vargen/);
 assert.ok(prompt.includes(race.appearance));assert.ok(!prompt.includes('Notes inutiles'));assert.ok(!prompt.includes('CONTRAINTE IMPÉRATIVE'));
 assert.deepEqual(idea,copy);assert.ok(prompt.indexOf(ivalisVisualStyle)<prompt.indexOf('SUJET À ILLUSTRER'));
 const place=loreImagePrompt({...idea,category:'world',is_place:true},{ideaText:'Ville et commerces',race});
 assert.match(place,/Aucun personnage ni personne/);assert.doesNotMatch(place,/RACE DU PERSONNAGE/);
 const creature=loreImagePrompt({...idea,category:'monsters'},{ideaText:'Un loup',race});
 assert.doesNotMatch(creature,/RACE DU PERSONNAGE|CONTRAINTE IMPÉRATIVE/);
});
test('image generation uses only the requested OpenAI model, low quality, and local key storage by account',async()=>{
 const {imageModel,imageQuality,localImageKey,saveLocalImageKey,generateLoreImage,imageSize}=await import('./openai-image.js');
 const stored=new Map(),storage={getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)},doc=role=>({getElementById:()=>({textContent:role})});
 saveLocalImageKey('fake-test-key',doc('Nico'),storage);
 assert.equal(localImageKey(doc('Nico'),storage),'fake-test-key');assert.equal(localImageKey(doc('Ben'),storage),'');
 saveLocalImageKey('',doc('Nico'),storage);assert.equal(localImageKey(doc('Nico'),storage),'');
 assert.equal(imageSize({is_place:true,category:'characters'}),'1792x1024');assert.equal(imageSize({category:'characters'}),'1024x1792');assert.equal(imageSize({category:'monsters'}),'1536x1024');
 let calls=0;
 const result=await generateLoreImage({key:'fake-test-key',prompt:'Test simple',size:'1024x1024'},async (url,options)=>{
  calls++;assert.equal(url,'https://api.openai.com/v1/images/generations');assert.equal(options.headers.Authorization,'Bearer fake-test-key');assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
  assert.deepEqual(JSON.parse(options.body),{model:'gpt-image-2.5-flare',quality:'low',size:'1024x1024',n:1,output_format:'png',prompt:'Test simple'});
  return Response.json({data:[{b64_json:'iVBORw0KGgo='}]});
 });
 assert.equal(calls,1);assert.equal(result.type,'image/png');
 await assert.rejects(generateLoreImage({key:'',prompt:'x'},()=>assert.fail('no network')),/clé OpenAI/);
 await assert.rejects(generateLoreImage({key:'fake',prompt:'x'},async()=>new Response('do not show fake', {status:401})),/Clé OpenAI invalide/);
 assert.equal(imageModel,'gpt-image-2.5-flare');assert.equal(imageQuality,'low');
});

test('background image jobs capture their own idea and revision, reject duplicates, continue independently',async()=>{
 const {createLoreImageJobs}=await import('./lore-map.js'),generated=[],uploads=[],stages=[],waiters=new Map();
 const mgr=createLoreImageJobs({
  checkCloud:async()=>{},
  generate:({prompt})=>new Promise(resolve=>{generated.push(prompt);waiters.set(prompt,resolve);}),
  upload:async (idea,blob)=>{uploads.push({id:idea.id,rev:idea.edit_rev,blob});return {cloudDeleted:true};},
  onChange:j=>stages.push([j.id,j.state])
 });
 const a={id:'a',title:'Khatarn',state:'active',edit_rev:4},b={id:'b',title:'Autre',state:'active',edit_rev:7};
 const first=mgr.start(a,{key:'test',prompt:'A',size:'1024x1024'});
 a.edit_rev=99;assert.equal(await mgr.start(a,{prompt:'Duplicate'}),false);
 const second=mgr.start(b,{key:'test',prompt:'B',size:'1024x1024'});
 await Promise.resolve();assert.equal(mgr.holdsPage(),true);assert.deepEqual(generated,['A','B']);
 waiters.get('B')('blobB');await second;assert.equal(mgr.jobs.get('a').state,'generating');
 waiters.get('A')('blobA');await first;
 assert.deepEqual(uploads,[{id:'b',rev:7,blob:'blobB'},{id:'a',rev:4,blob:'blobA'}]);
 assert.equal(mgr.holdsPage(),false);assert.equal(mgr.jobs.get('a').state,'done');assert.equal(mgr.jobs.get('a').blob,null);
 assert.deepEqual(stages.filter(x=>x[0]==='a').map(x=>x[1]),['checking','generating','uploading','done']);
});
test('failed background upload retains image and retries storage only; preflight failure spends nothing',async()=>{
 const {createLoreImageJobs}=await import('./lore-map.js');let generateCount=0,uploadCount=0,ready=false,failUpload=true;
 const mgr=createLoreImageJobs({checkCloud:async()=>{if(!ready)throw Error('Cloudinary non configuré');},generate:async()=>{generateCount++;return 'image';},upload:async(idea,blob)=>{uploadCount++;assert.equal(blob,'image');if(failUpload)throw Error('upload');assert.equal(idea.edit_rev,2);return {cloudDeleted:true};}});
 const i={id:'a',state:'active',edit_rev:1};
 assert.equal(await mgr.start(i,{prompt:'A'}),false);assert.equal(generateCount,0);assert.equal(mgr.holdsPage(),false);
 ready=true;assert.equal(await mgr.start(i,{prompt:'A'}),false);assert.equal(generateCount,1);assert.equal(uploadCount,1);assert.equal(mgr.jobs.get('a').blob,'image');assert.equal(mgr.holdsPage(),true);
 assert.equal(await mgr.start(i,{prompt:'A'}),false);failUpload=false;
 assert.equal(await mgr.retry('a',{...i,edit_rev:2}),true);assert.equal(generateCount,1);assert.equal(uploadCount,2);assert.equal(mgr.holdsPage(),false);
});

test('structured Lore keeps heading/bullet order and exact review offsets; legacy text remains unmarked',async()=>{
 const {loreRows,serializeLoreRows,isStructuredLore,lorePlainText,loreFormatMarker}=await import('./lore-editor.js');
 const rows=[{kind:'bullet',text:'Avant'},{kind:'heading',text:'Commerce'},{kind:'bullet',text:'Échange 🐺'},{kind:'heading',text:'Population'},{kind:'bullet',text:'Après'}];
 const stored=serializeLoreRows(rows);assert.equal(stored,loreFormatMarker+'• Avant\n## Commerce\n• Échange 🐺\n## Population\n• Après');
 assert.ok(isStructuredLore(stored));assert.equal(stored.trim(),stored);assert.equal(lorePlainText(stored),'• Avant\n## Commerce\n• Échange 🐺\n## Population\n• Après');
 const parsed=loreRows(stored);assert.deepEqual(parsed.map(({kind,text})=>({kind,text})),rows);
 for(const r of parsed)assert.equal(stored.slice(r.offset,r.offset+r.text.length),r.text);
 const old='ARCHITECTURE\n- Ancien texte\n## littéral';assert.equal(isStructuredLore(old),false);assert.equal(lorePlainText(old),old);assert.equal(loreRows(old)[2].kind,'bullet');
 assert.deepEqual(loreRows('• Une\n## Groupe\n- Deux',{paste:true}).map(x=>[x.kind,x.text]),[['bullet','Une'],['heading','Groupe'],['bullet','Deux']]);
 const {loreIdeaPromptText}=await import('./lore-prompt.js');assert.equal(loreIdeaPromptText({title:'Ville',details:stored}),'Ville\n\n'+lorePlainText(stored));
 assert.equal(serializeLoreRows([{kind:'bullet',text:' '},{kind:'bullet',text:''}]),'');
});

test('empty legacy bullet markers are editable empty rows without rewriting unedited text',async()=>{
 const {loreRows,serializeLoreRows,loreFormatMarker}=await import('./lore-editor.js');
 const legacy='-\n• \n ·\n- Ancien texte';
 assert.deepEqual(loreRows(legacy).map(r=>r.text),['','','','Ancien texte']);
 const structured=loreFormatMarker+'• \n## Groupe\n• Texte';
 assert.deepEqual(loreRows(structured).map(r=>r.text),['','Groupe','Texte']);
 assert.equal(serializeLoreRows(loreRows(structured)),loreFormatMarker+'## Groupe\n• Texte');
});

test('Lore average displays the next whole number without changing ratings or ordering',async()=>{
 const {displayedLoreScore}=await import('./lore-map.js');
 for(const [average,expected] of [[1,'1'],[1.5,'2'],[2.5,'3'],[3.5,'4'],[4.5,'5'],[5,'5']]){
  const idea={average,vote_count:2};assert.equal(displayedLoreScore(idea),expected);assert.equal(idea.average,average);
 }
 assert.equal(displayedLoreScore({average:0,vote_count:0}),'—');
});

test('the game-style prompt is prioritary, category-specific, configurable and reference-aware',async()=>{
 const {loreImagePrompt,loreRaces}=await import('./lore-prompt.js');
 const idea={category:'characters',title:'Vargen',details:'Pelage',is_place:false};
 const result=loreImagePrompt(idea,{race:loreRaces[2],style:'Mon style du jeu',reference:true});
 assert.ok(result.indexOf('Mon style du jeu')<result.indexOf('SUJET À ILLUSTRER'));
 assert.match(result,/trois quarts.*genoux/);assert.match(result,/Lumière naturelle/);assert.match(result,/ANATOMIE OBLIGATOIRE/);assert.match(result,/IMAGE DE RÉFÉRENCE JOINTE/);
 const place=loreImagePrompt({...idea,is_place:true},{race:loreRaces[2]});
 assert.match(place,/lumière ivoire/);assert.match(place,/sans voile jaune ni sépia/);assert.match(place,/Aucun personnage ni personne/);
 assert.doesNotMatch(place,/ANATOMIE OBLIGATOIRE|moitié droite/);
 const beast=loreImagePrompt({...idea,category:'monsters'});assert.match(beast,/créature en entier/);assert.doesNotMatch(beast,/IMAGE DE RÉFÉRENCE JOINTE/);
});
test('image profile remains local by user and kind; optional reference uses multipart and size-only fallback',async()=>{
 const {localImageProfile,saveLocalImageProfile,imageProfileFor,generateLoreImage}=await import('./openai-image.js');
 const m=new Map(),storage={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)},doc=role=>({getElementById:()=>({textContent:role})});
 const profile=localImageProfile(doc('Nico'),storage);
 profile.style='Style exact du jeu';profile.settings.character={model:'gpt-image-2.5-sunburst',quality:'medium'};
 saveLocalImageProfile(profile,doc('Nico'),storage);
 assert.deepEqual(imageProfileFor({category:'characters'},localImageProfile(doc('Nico'),storage)),{model:'gpt-image-2.5-sunburst',quality:'medium',style:'Style exact du jeu'});
 assert.equal(imageProfileFor({category:'monsters'},localImageProfile(doc('Nico'),storage)).model,'gpt-image-2.5-flare');
 assert.notEqual(localImageProfile(doc('Ben'),storage).style,'Style exact du jeu');
 const reference=new Blob([new Uint8Array([137,80,78,71])],{type:'image/png'});
 const calls=[];
 await generateLoreImage({key:'fake',prompt:'Test',size:'1024x1792',reference,model:'gpt-image-2.5-sunburst',quality:'medium'},async(url,options)=>{
  assert.equal(url,'https://api.openai.com/v1/images/edits');assert.equal(options.headers.Authorization,'Bearer fake');
  assert.equal(options.body.get('image[]').type,'image/png');assert.equal(options.body.get('model'),'gpt-image-2.5-sunburst');assert.equal(options.body.get('quality'),'medium');
  calls.push(options.body.get('size'));
  if(calls.length===1)return Response.json({error:{param:'size'}},{status:400});return Response.json({data:[{b64_json:'iVBORw0KGgo='}]});
 });
 assert.deepEqual(calls,['1024x1792','1024x1536']);
 let count=0;await assert.rejects(generateLoreImage({key:'fake',prompt:'Test',size:'1792x1024'},async()=>{count++;return Response.json({error:{param:'model'}},{status:400});}),/refusé/);assert.equal(count,1);
});
test('the yellow attention filter is personal: unread comment OR pending vote',async()=>{
 const {needsLoreAttention}=await import('./lore-map.js');
 assert.equal(needsLoreAttention({state:'active',own_rating:null,unread_comment:false}),true);
 assert.equal(needsLoreAttention({state:'active',own_rating:4,unread_comment:true}),true);
 assert.equal(needsLoreAttention({state:'active',own_rating:5,unread_comment:false}),false);
 assert.equal(needsLoreAttention({state:'archived',own_rating:null,unread_comment:false}),false);
});

test('the approved game style and anatomy text are byte-faithful to the 28 December export',async()=>{
 const {ivalisVisualStyle,loreRaces,loreRaceAnatomy,loreImagePrompt}=await import('./lore-prompt.js');
 const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619)>>>0;return h.toString(16)};
 assert.equal(ivalisVisualStyle.length,1014);assert.equal(hash(ivalisVisualStyle),'284b1d71');
 const expected={Humain:[0,'811c9dc5'],Ophior:[3395,'5dccc1f0'],'Éthéré':[3976,'b8eb0d3c'],Gob:[2708,'365b6f73'],Vargen:[3139,'aee4ff15'],Ankylar:[1442,'95df62b5'],Ondari:[2008,'d0035535']};
 for(const race of loreRaces){const anatomy=loreRaceAnatomy(race);assert.deepEqual([anatomy.length,hash(anatomy)],expected[race.name]);const prompt=loreImagePrompt({category:'characters',title:'Test',details:''},{race});assert.ok(prompt.includes(ivalisVisualStyle));if(anatomy)assert.ok(prompt.includes(anatomy));else assert.doesNotMatch(prompt,/ANATOMIE OBLIGATOIRE/);}
});
test('new exact game style replaces stale cached defaults while preserving model and quality',async()=>{
 const {localImageProfile,saveLocalImageProfile}=await import('./openai-image.js');const {ivalisVisualStyle}=await import('./lore-prompt.js');
 const m=new Map(),storage={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)},doc={getElementById:()=>({textContent:'Nico'})};
 m.set('ivalis-atelier:openai-image:nico:profile',JSON.stringify({style:'Old style',settings:{character:{model:'gpt-image-2.5-sunburst',quality:'medium'}}}));
 const canonical=localImageProfile(doc,storage);assert.equal(canonical.style,ivalisVisualStyle);assert.equal(canonical.settings.character.quality,'medium');assert.equal(canonical.settings.character.model,'gpt-image-2.5-sunburst');
 canonical.style='Explicit override';saveLocalImageProfile(canonical,doc,storage);assert.equal(localImageProfile(doc,storage).style,'Explicit override');
});

test('individual notes show exact current votes, never rounded average or old comment grade',async()=>{
 const {loreIndividualVotes}=await import('./lore-map.js');
 assert.deepEqual(loreIndividualVotes({average:2.5,own_rating:3,comments:{nico:{rating:3,comment_rating:5},ben:{rating:2}}}).map(x=>x.rating),[3,2]);
 assert.deepEqual(loreIndividualVotes({comments:{nico:{rating:null,comment_rating:5},ben:{rating:4}}}).map(x=>x.rating),[null,4]);
});

test('hiding creatures and characters recursively hides their descendants only, regardless of type',async()=>{
 const {loreHiddenBranches}=await import('./lore-map.js');
 const rows=[{id:'root',category:'world'},{id:'m',category:'monsters',parent_id:'root'},{id:'w',category:'world',parent_id:'m'},{id:'p',category:'characters',parent_id:'w'},{id:'leaf',category:'world',parent_id:'p'},{id:'independent',category:'characters',parent_id:'root'},{id:'still',category:'world',parent_id:'root'}];
 const hidden=(...types)=>[...loreHiddenBranches(rows,new Set(types))].sort();
 assert.deepEqual(hidden('world','characters'),['leaf','m','p','w']);
 assert.deepEqual(hidden('world','monsters'),['independent','leaf','p']);
 assert.deepEqual(hidden('world'),['independent','leaf','m','p','w']);
 assert.deepEqual(hidden('world','monsters','characters'),[]);
 assert.deepEqual(hidden('monsters','characters'),[]);
});

test('chat Enter submits on hardware and touch keyboard, preserves Shift+Enter and IME',async()=>{
 const {bindLoreChatEnter}=await import('./lore-map.js');
 const handlers={},attrs={};const field={setAttribute:(k,v)=>attrs[k]=v,addEventListener:(k,fn)=>handlers[k]=fn};
 let sent=0;bindLoreChatEnter(field,()=>sent++);assert.equal(attrs.enterkeyhint,'send');
 const event=(type,props={})=>{let prevented=false;handlers[type]({cancelable:true,...props,preventDefault:()=>{prevented=true;}});return prevented;};
 assert.equal(event('keydown',{key:'Enter'}),true);assert.equal(sent,1);
 assert.equal(event('keydown',{key:'Enter',shiftKey:true}),false);
 assert.equal(event('beforeinput',{inputType:'insertLineBreak'}),false);event('keyup',{key:'Enter'});assert.equal(sent,1);
 assert.equal(event('beforeinput',{inputType:'insertLineBreak'}),true);assert.equal(sent,2);
 assert.equal(event('beforeinput',{inputType:'insertParagraph'}),true);assert.equal(sent,3);
 assert.equal(event('beforeinput',{inputType:'insertText',data:'\n'}),true);assert.equal(sent,4);
 assert.equal(event('beforeinput',{inputType:'insertFromPaste',data:'a\nb'}),false);
 event('compositionstart');assert.equal(event('keydown',{key:'Enter'}),false);assert.equal(event('beforeinput',{inputType:'insertLineBreak'}),false);event('compositionend');
 assert.equal(event('keydown',{key:'Enter',isComposing:true}),false);assert.equal(sent,4);
});

test('standalone thumbs are rendered as emoji only, not text with thumbs',async()=>{
 const {isThumbOnlyMessage}=await import('./lore-map.js');
 for(const text of ['👍',' 👍 ','👍🏽','👍️'])assert.equal(isThumbOnlyMessage(text),true);
 for(const text of ['Super 👍','👍👍','👍 ok','👎',''])assert.equal(isThumbOnlyMessage(text),false);
});

test('capitalize only the first letter of an edited lore bullet',async()=>{
 const {capitalizeLoreBullet,serializeLoreRows}=await import('./lore-editor.js');
 assert.equal(capitalizeLoreBullet('échanges avec les Vargens'),'Échanges avec les Vargens');
 assert.equal(capitalizeLoreBullet('  « l’hiver est rude »'),'  « L’hiver est rude »');
 assert.equal(capitalizeLoreBullet('3 routes commerciales'),'3 routes commerciales');
 assert.equal(capitalizeLoreBullet('Déjà en place'),'Déjà en place');
 assert.equal(capitalizeLoreBullet(''),'');
 assert.equal(capitalizeLoreBullet('un nom avec iVALIS'),'Un nom avec iVALIS');
 assert.equal(serializeLoreRows([{kind:'bullet',text:'ancienne ligne'}]),'\u2063• ancienne ligne');
});

test('legacy unread inference preserves existing personal masks and does not alert the editor',async()=>{
 const {unreadLoreIdea}=await import('./lore-review.js');
 const idea={state:'active',author:'Ben',title:'X',details:'Test',vote_round:1,review_changes:{round:1,nico:{title:'0',details:'1111',removed:false},ben:{title:'0',details:'0000',removed:false}}};
 assert.equal(unreadLoreIdea(idea,'nico',null,0),true);
 assert.equal(unreadLoreIdea(idea,'nico',null,1),false);
 assert.equal(unreadLoreIdea(idea,'nico',4,0),false);
 assert.equal(unreadLoreIdea({...idea,review_changes:{...idea.review_changes,actor:'nico'}},'nico',null,0),false);
 const {needsLoreAttention}=await import('./lore-map.js');assert.equal(needsLoreAttention({own_rating:4,unread_idea:true}),true);
});

test('one watercolor envelope per connected component, never overlapping neighboring constellations',async()=>{
 const {loreWatercolors}=await import('./lore-layout.js');
 const ideas=[];for(let g=0;g<12;g++)for(let i=0;i<1+(g%5);i++)ideas.push({id:g+'-'+i,title:g===0&&i===0?'IVALIS':'Test '+g+' '+i,category:i%2?'monsters':'world',state:'active',created_at:g*10+i,average:4,vote_count:1,...(i?{parent_id:g+'-'+(i-1)}:{})});
 const layout=layoutLore(ideas,[],{aspect:1.6}),washes=loreWatercolors(layout);
 assert.equal(washes.length,12);assert.equal(new Set(washes.map(w=>w.hue)).size,12);
 assert.deepEqual(washes,loreWatercolors(layoutLore([...ideas].reverse(),[],{aspect:1.6})));
 assert.deepEqual(washes.flatMap(w=>w.ids).sort(),ideas.map(i=>i.id).sort());
 for(const w of washes){assert.ok(w.path.startsWith('M ')&&w.path.includes(' Q ')&&w.path.endsWith(' Z'));assert.equal(w.path.split('M ').length,2);
  const b=w.bounds;for(const p of layout.boxes.filter(p=>w.ids.includes(p.idea.id))){const cx=p.x+tileWidth/2,cy=p.y+tileHeight/2;assert.ok(cx-p.scale*tileWidth/2>=b.x&&cx+p.scale*tileWidth/2<=b.x+b.w&&cy-p.scale*tileHeight/2>=b.y&&cy+p.scale*tileHeight/2<=b.y+b.h);}
 }
 for(let i=0;i<washes.length;i++)for(let j=i+1;j<washes.length;j++){const a=washes[i].bounds,b=washes[j].bounds;assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);}
});

test('large rewritten descriptions avoid quadratic diff allocations and keep exact mask offsets',async()=>{
 const {nextLoreReview,loreDetailsFit}=await import('./lore-review.js');
 const before='Début '+('ancien texte ').repeat(3000)+' fin',after='Début '+('nouveau contenu ').repeat(3000)+' fin';
 assert.equal(loreDetailsFit(after),true);assert.equal(loreDetailsFit('é'.repeat(300000)),false);
 const result=nextLoreReview({title:'Lore',details:before},{title:'Lore',details:after},{},'nico');
 assert.equal(result.ben.details.length,after.length);assert.equal(result.nico.details.length,after.length);assert.ok(result.ben.details.startsWith('000000'));assert.ok(result.ben.details.endsWith('0000'));assert.ok(result.ben.details.includes('1'));assert.ok(!result.nico.details.includes('1'));
});

test('optional race references also compose world, creature and empty-place image prompts',async()=>{
 const {loreImagePrompt,loreRaces,loreRaceAnatomy}=await import('./lore-prompt.js');
 const idea={category:'world',title:'Marché',details:'Marchands de Vargens'},race=loreRaces.find(r=>r.name==='Vargen');
 assert.doesNotMatch(loreImagePrompt(idea),/RACE DE RÉFÉRENCE/);
 const world=loreImagePrompt(idea,{race});
 assert.match(world,/RACE DE RÉFÉRENCE : Vargen/);assert.ok(world.includes(loreRaceAnatomy(race)));assert.doesNotMatch(world,/PORTRAIT IVALIS/);
 const creature=loreImagePrompt({...idea,category:'monsters'},{race,raceText:'Des yeux ambrés.'});assert.match(creature,/Des yeux ambrés\./);assert.match(creature,/CRÉATURE IVALIS/);assert.match(creature,/ni transformer une créature d’une autre espèce/);
 const place=loreImagePrompt({...idea,is_place:true},{race});assert.match(place,/RACE DE RÉFÉRENCE : Vargen/);assert.ok(place.includes(loreRaceAnatomy(race)));assert.match(place,/ne représenter aucun membre de cette race/);assert.match(place,/Aucun personnage ni personne/);
});

test('race profiles offer every Ivalis race by sex and compose the selected shared description',async()=>{
 const {loreRaceProfiles,loreRaceKey,loreRaces,loreImagePrompt}=await import('./lore-prompt.js');
 assert.equal(loreRaceProfiles.length,14);assert.equal(new Set(loreRaceProfiles.map(p=>p.id)).size,14);
 assert.equal(loreRaceKey(loreRaces.at(-1),'femelle'),'ethere_femelle');
 const race=loreRaces.find(r=>r.name==='Vargen');
 const result=loreImagePrompt({title:'Test',details:'Portrait',category:'characters'},{race,sex:'femelle',raceText:'Description femelle personnalisée'});
 assert.match(result,/RACE DU PERSONNAGE : Vargen/);assert.match(result,/SEXE DE RÉFÉRENCE : Femelle/);assert.match(result,/Description femelle personnalisée/);assert.doesNotMatch(result,/constituent|ANATOMIE OBLIGATOIRE — Vargen : Les Vargens/);
 const world=loreImagePrompt({title:'Test',details:'Marché',category:'world'},{race,sex:'male',raceText:'Descriptif mâle'});assert.match(world,/SEXE DE RÉFÉRENCE : Mâle/);assert.match(world,/Descriptif mâle/);
});

test('the race image is sent to OpenAI before the style reference, and the prompt says what each one is for',async()=>{
 const {generateLoreImage}=await import('./openai-image.js'),{loreImagePrompt,loreRaces}=await import('./lore-prompt.js');
 const blob=type=>new Blob([new Uint8Array([1])],{type}),names=[];
 const request=async(url,options)=>{assert.equal(url,'https://api.openai.com/v1/images/edits');names.push(options.body.getAll('image[]').map(f=>f.name));return Response.json({data:[{b64_json:'iVBORw0KGgo='}]});};
 await generateLoreImage({key:'fake',prompt:'x',size:'1024x1024',raceReference:blob('image/webp')},request);
 await generateLoreImage({key:'fake',prompt:'x',size:'1024x1024',raceReference:blob('image/webp'),reference:blob('image/png')},request);
 assert.deepEqual(names,[['race.webp'],['race.webp','reference.png']]);
 const race=loreRaces.find(r=>r.name==='Vargen'),idea={category:'characters',title:'Test',details:'Portrait'},one=loreImagePrompt(idea,{race,sex:'femelle',raceReference:true});
 assert.match(one,/IMAGE DE LA RACE JOINTE : elle montre un exemple de la race Vargen, femelle/);assert.doesNotMatch(one,/première image|IMAGE DE RÉFÉRENCE JOINTE/);
 const two=loreImagePrompt(idea,{race,raceReference:true,reference:true});assert.match(two,/RACE JOINTE \(première image\)/);assert.match(two,/RÉFÉRENCE JOINTE \(seconde image\)/);
 assert.doesNotMatch(loreImagePrompt(idea,{race}),/IMAGE DE LA RACE/);assert.doesNotMatch(loreImagePrompt({...idea,category:'world'},{raceReference:true}),/IMAGE DE LA RACE/);
 assert.match(loreImagePrompt({...idea,is_place:true},{race,raceReference:true}),/ne représenter aucun être vivant/);
});

test('successful image jobs disappear from the background panel without hiding pending jobs or errors',async()=>{
 const {createLoreImageJobs,visibleLoreImageJobs}=await import('./lore-map.js');
 let finish;
 const wait=new Promise(resolve=>finish=resolve);
 const seen=[];
 const mgr=createLoreImageJobs({
  checkCloud:async()=>{},
  generate:async({prompt})=>{if(prompt==='pending')await wait;if(prompt==='error')throw Error('Generation failed');return 'image';},
  upload:async()=>({cloudDeleted:true}),
  onChange:j=>seen.push(j.state)
 });
 const idea=id=>({id,state:'active',edit_rev:1});
 const running=mgr.start(idea('b'),{prompt:'pending'});
 await mgr.start(idea('a'),{prompt:'done'});
 await mgr.start(idea('c'),{prompt:'error'});
 assert.deepEqual(visibleLoreImageJobs(mgr.jobs.values()).map(j=>j.id),['b','c']);
 assert.ok(seen.includes('done'));
 assert.equal(mgr.holdsPage(),true);
 finish();await running;
 assert.equal(mgr.holdsPage(),false);
 assert.deepEqual(visibleLoreImageJobs(mgr.jobs.values()).map(j=>j.id),['c']);
 mgr.dismiss('c');
 assert.deepEqual(visibleLoreImageJobs(mgr.jobs.values()),[]);
});

test('one shared profile per race reuses existing male storage and reference without imposing male sex',async()=>{
 const {loreRaces,loreSharedRaceKey,loreRaceKey,loreRaceProfile,loreImagePrompt}=await import('./lore-prompt.js');
 assert.equal(new Set(loreRaces.map(loreSharedRaceKey)).size,7);
 for(const race of loreRaces){
  assert.equal(loreSharedRaceKey(race),loreRaceKey(race,'male'));
  assert.ok(loreRaceProfile(loreSharedRaceKey(race)));
 }
 const race=loreRaces.find(r=>r.name==='Vargen');
 const result=loreImagePrompt({title:'Test',details:'Portrait d’une Vargen femelle',category:'characters'},{race,raceText:'Descriptif déjà enregistré',raceReference:true});
 assert.match(result,/RACE DU PERSONNAGE : Vargen/);
 assert.match(result,/Descriptif déjà enregistré/);
 assert.match(result,/IMAGE DE LA RACE JOINTE : elle montre un exemple de la race Vargen\./);
 assert.match(result,/Portrait d’une Vargen femelle/);
 assert.match(result,/ne doivent pas imposer un sexe différent/);
 assert.doesNotMatch(result,/SEXE DE RÉFÉRENCE/);
 const source=readFileSync(new URL('./lore-map.js',import.meta.url),'utf8');
 assert.ok(source.includes("'/api/lore-races/'+loreSharedRaceKey(race,age)"));
 assert.ok(source.includes("'race/'+loreSharedRaceKey(race,age)"));
 assert.doesNotMatch(source,/choosePromptSex|raceSexLabel|lore-race-sexes/);
});

test('Ophiors alone have four age-specific profiles and explicit prompt age',async()=>{
 const {loreRaces,loreRaceAges,loreSharedRaceKey,loreRaceProfile,loreImagePrompt}=await import('./lore-prompt.js');
 const race=loreRaces.find(r=>r.name==='Ophior');
 assert.deepEqual(loreRaceAges(race).map(a=>a.id),['un','deux','trois','quatre']);
 const ages=loreRaceAges(race);
 assert.equal(new Set(ages.map(a=>loreSharedRaceKey(race,a.id))).size,4);
 assert.equal(new Set(ages.map(a=>a.description)).size,4);
 for(const a of ages){
  assert.equal(loreRaceProfile(loreSharedRaceKey(race,a.id)).description,a.description);
  const p=loreImagePrompt({title:'Test',details:'Portrait',category:'characters'},{race,age:a.id,raceReference:true});
  assert.ok(p.includes('ÂGE DE LA RACE : '+a.label));
  assert.ok(p.includes(a.description));assert.match(p,/Race exclusivement féminine/);
 }
 for(const r of loreRaces.filter(r=>r!==race))assert.deepEqual(loreRaceAges(r),[]);
 assert.ok(loreRaceProfile('ophior_male'));assert.equal(loreRaceProfile('ophior_age_cinq'),undefined);
});

test('personal image reference supplements race, age and artistic instructions; prompt matches upload order',async()=>{
 const {loreImagePrompt,loreRaces,ivalisVisualStyle}=await import('./lore-prompt.js'),{generateLoreImage}=await import('./openai-image.js');
 const idea={category:'characters',title:'Portrait fictif',details:'Garder le visage et la pose.'},race=loreRaces.find(r=>r.name==='Ophior');
 const blob=(type,byte)=>new Blob([new Uint8Array([byte])],{type}),raceReference=blob('image/webp',1),reference=blob('image/png',2),subjectReference=blob('image/jpeg',3);
 for(let flags=0;flags<8;flags++){
  const raceOn=!!(flags&1),styleOn=!!(flags&2),personalOn=!!(flags&4);
  const prompt=loreImagePrompt(idea,{race,age:'trois',raceText:'ANATOMIE_PERSONNALISEE_COMPLETE',raceReference:raceOn,reference:styleOn,subjectReference:personalOn});
  for(const s of ['ANATOMIE_PERSONNALISEE_COMPLETE','Troisième âge','Garder le visage et la pose.',ivalisVisualStyle,'PORTRAIT IVALIS'])assert.ok(prompt.includes(s));
  const names=[...(raceOn?['race.webp']:[]),...(styleOn?['reference.png']:[]),...(personalOn?['personnelle.jpg']:[])],labels=[...(raceOn?['IMAGE DE LA RACE JOINTE']:[]),...(styleOn?['IMAGE DE RÉFÉRENCE JOINTE']:[]),...(personalOn?['IMAGE PERSONNELLE JOINTE']:[])];
  labels.forEach((s,i)=>assert.ok(prompt.includes(s+(labels.length>1?' ('+['première','seconde','troisième'][i]+' image)':''))));
  assert.equal(prompt.includes('IMAGE PERSONNELLE JOINTE'),personalOn);
  await generateLoreImage({key:'fake',prompt,size:'1024x1024',raceReference:raceOn?raceReference:null,reference:styleOn?reference:null,subjectReference:personalOn?subjectReference:null},async(url,options)=>{
   if(names.length){assert.match(url,/\/edits$/);assert.equal(options.body.get('prompt'),prompt);assert.deepEqual(options.body.getAll('image[]').map(f=>f.name),names);}
   else{assert.match(url,/\/generations$/);assert.equal(JSON.parse(options.body).prompt,prompt);}
   return Response.json({data:[{b64_json:'iVBORw0KGgo='}]});
  });
 }
 assert.match(loreImagePrompt({...idea,is_place:true},{race,subjectReference:true}),/Ne reprendre que les éléments du décor, sans aucun personnage/);
 await assert.rejects(generateLoreImage({key:'fake',prompt:'Test',subjectReference:blob('text/plain',1)},()=>assert.fail('Network must not run')),/Référence invalide/);
});

test('background image job retains all three distinct references after the composer closes',async()=>{
 const {createLoreImageJobs}=await import('./lore-map.js');let ready,received;
 const personal=new Blob(['subject'],{type:'image/png'}),race=new Blob(['race'],{type:'image/png'}),style=new Blob(['style'],{type:'image/png'});
 const manager=createLoreImageJobs({checkCloud:()=>new Promise(resolve=>{ready=resolve;}),generate:async args=>{received=args;return 'generated';},upload:async(idea,blob)=>{assert.equal(blob,'generated');assert.equal(idea.id,'reference-test');return {};}});
 const task=manager.start({id:'reference-test',state:'active'},{key:'fake',prompt:'Complete prompt',subjectReference:personal,raceReference:race,reference:style});
 ready();assert.equal(await task,true);assert.equal(received.subjectReference,personal);assert.equal(received.raceReference,race);assert.equal(received.reference,style);assert.equal(received.prompt,'Complete prompt');
});
test('groups: branches of IVALIS and independent constellations, never a lone idea; one hue each, kept when a group is added',async()=>{
 const {loreGroups}=await import('./lore-types.js');const idea=(id,parent_id=null,title=id,n=0)=>({id,parent_id,title,category:'world',state:'active',created_at:n});
 const ideas=[idea('core',null,'IVALIS',0),idea('nord','core','Nord',1),idea('ville','nord','Ville',2),idea('tour','ville','Tour',3),idea('seule','core','Seule',4),idea('ile',null,'Île',5),idea('port','ile','Port',6),idea('perdue',null,'Perdue',7)];
 const groups=loreGroups(ideas);assert.deepEqual(groups.map(g=>[g.id,[...g.ids].sort()]),[['nord',['nord','tour','ville']],['ile',['ile','port']]]);
 assert.notEqual(groups[0].hue,groups[1].hue);
 const more=loreGroups([...ideas,idea('sud','core','Sud',8),idea('cap','sud','Cap',9)]);assert.deepEqual(more.slice(0,2).map(g=>g.hue),groups.map(g=>g.hue));assert.equal(new Set(more.map(g=>g.hue)).size,3);
 assert.deepEqual(loreGroups([idea('a','b'),idea('b','a')]).map(g=>g.ids.length),[2]);
});
