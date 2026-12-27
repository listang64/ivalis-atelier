import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loreSections} from '../web/lore.js';
test('five lore branches and matching creation options',()=>{
 assert.deepEqual(loreSections.map(x=>x[0]),['world','characters','monsters','scenarios','other']);
 const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
 for(const [key,label] of loreSections)assert.ok(html.includes('<option value="'+key+'">'+label+'</option>'));
});
