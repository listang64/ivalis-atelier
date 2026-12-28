import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loreSections} from './lore-map.js';
test('five lore branches and matching creation options',()=>{
 assert.deepEqual(loreSections.map(x=>x[0]),['world','characters','monsters','scenarios','other']);
 const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
 for(const [key,label] of loreSections)assert.ok(html.includes('<option value="'+key+'">'+label+'</option>'));
});

import {layoutLore,tileWidth,tileHeight} from './lore-layout.js';
test('automatic forest layout has no overlapping tiles and places linked ideas below parents',()=>{const ideas=Array.from({length:80},(_,i)=>({id:String(i),category:'monsters',state:'active',average:i%5+1,vote_count:1,created_at:i,...(i%4?{parent_id:String(Math.floor((i-1)/3))}:{})}));const g=layoutLore(ideas);assert.equal(g.boxes.length,ideas.length);assert.equal(g.links.length,60);for(const l of g.links)assert.notEqual(l.from.idea.id,l.to.idea.id);for(let i=0;i<g.boxes.length;i++)for(let j=i+1;j<g.boxes.length;j++){const a=g.boxes[i],b=g.boxes[j];assert.ok(Math.abs(a.x-b.x)>=tileWidth||Math.abs(a.y-b.y)>=tileHeight);}assert.deepEqual(layoutLore([...ideas].reverse()),g);});
test('missing or archived parent and malformed cycles retain all ideas',()=>{const base={category:'monsters',state:'active',average:3,vote_count:1,created_at:0};const ideas=[{...base,id:'a',parent_id:'b'},{...base,id:'b',parent_id:'a'},{...base,id:'c',parent_id:'missing'},{...base,id:'d',parent_id:'d'}];const g=layoutLore(ideas);assert.equal(g.boxes.length,4);assert.equal(g.links.length,1);});

test('linked groups form a constellation around the parent and preserve cross links',()=>{const base={category:'monsters',state:'active',average:4,vote_count:1,created_at:0};const ideas=[{...base,id:'a'},{...base,id:'b',parent_id:'a'},{...base,id:'c',parent_id:'a'},{...base,id:'d',parent_id:'a'},{...base,id:'e',parent_id:'a'},{...base,id:'f'}];const links=[{from:'a',to:'f'},{from:'b',to:'c'}];const g=layoutLore(ideas,links),root=g.boxes.find(b=>b.idea.id==='a');assert.equal(g.links.length,6);assert.ok(g.boxes.some(b=>b.x<root.x));assert.ok(g.boxes.some(b=>b.x>root.x));assert.ok(g.boxes.some(b=>b.y<root.y));assert.ok(g.boxes.some(b=>b.y>root.y));for(let i=0;i<g.boxes.length;i++)for(let j=i+1;j<g.boxes.length;j++){const a=g.boxes[i],b=g.boxes[j];assert.ok(Math.abs(a.x-b.x)>=tileWidth||Math.abs(a.y-b.y)>=tileHeight);}assert.deepEqual(layoutLore([...ideas].reverse(),[...links].reverse()),g);});
