import {normalizeNoteRed,trimNote} from '../web/note-colors.js';
import {sheetLayout} from '../web/sheet-layout.js';
const enums={sector:['rp','combat','interface','mecanique'],owner:['nico','ben','both','none'],priority:['urgent','high','normal','low'],status:['todo','doing','testing','done']};
function payload(input) {
  const clean={};
  if(!input || typeof input!=='object' || Array.isArray(input)) return null;
  for(const [k,max] of Object.entries({title:100,description:4000,due:10,link:600})){
    if(typeof input[k]!=='string'||input[k].length>max) return null;
    clean[k]=input[k].trim();
  }
  if(!clean.title) return null;
  if(Object.hasOwn(input,'note_red')){
    const note=notePayload(input);if(!note)return null;
    clean.note_red=JSON.stringify(note.note_red);
  }
  // Still accept requests from a tab that has not refreshed since the space split.
  const legacyIdea=input.sector==='idees'&&!Object.hasOwn(input,'space');
  if(Object.hasOwn(input,'space')&&!['core','ideas'].includes(input.space))return null;
  clean.space=legacyIdea?'ideas':(input.space??null);
  for(const [k,allowed] of Object.entries(enums)){
    const value=legacyIdea&&k==='sector'?'rp':input[k];
    if(!allowed.includes(value)) return null;
    clean[k]=value;
  }
  if(clean.due){
    const t=new Date(clean.due+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(clean.due)||!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==clean.due) return null;
  }
  if(clean.link){try{if(!['http:','https:'].includes(new URL(clean.link).protocol))return null;}catch{return null;}}
  return clean;
}
function notePayload(input){
  if(typeof input?.description!=='string'||input.description.length>4000)return null;
  const red=normalizeNoteRed(input.note_red,input.description.length);
  return red===null?null:trimNote(input.description,red);
}

const promptId=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
function promptPayload(input){
  if(!Number.isSafeInteger(input?.rev)||input.rev<1||!Array.isArray(input.groups)||!Array.isArray(input.bubbles)||
      input.groups.length>120||input.bubbles.length>250)return null;
  const ids=new Map(),groups=[],bubbles=[];
  const base=x=>x&&promptId(x.id)&&!ids.has(x.id)&&['nico','ben'].includes(x.space);
  for(const x of input.groups){
    if(!base(x)||typeof x.name!=='string'||x.name.length>80||!x.name.trim())return null;
    ids.set(x.id,x.space);
    groups.push({id:x.id,space:x.space,name:x.name.trim()});
  }
  const groupCount=new Set();
  for(const x of input.bubbles){
    if(!base(x)||typeof x.text!=='string'||x.text.length>4000||!x.text.trim())return null;
    if(x.group!==null&&!groups.some(g=>g.id===x.group&&g.space===x.space))return null;
    if(x.group)groupCount.add(x.group);
    ids.set(x.id,x.space);
    bubbles.push({id:x.id,space:x.space,text:x.text.trim(),group:x.group});
  }
  if(groups.some(g=>!groupCount.has(g.id)))return null;
  return {groups,bubbles};
}

const sheetMaxRows=100,sheetMaxCols=20,sheetMaxCell=500,sheetMaxBytes=700000;
const sheetAPI='id,title,row_count AS rows,col_count AS cols,rev,updated_at';
function parseSheet(input){
  if(typeof input?.title!=='string'||input.title.length>80||!input.title.trim())return null;
  if(!Number.isInteger(input.rows)||input.rows<1||input.rows>sheetMaxRows||!Number.isInteger(input.cols)||input.cols<1||input.cols>sheetMaxCols)return null;
  if(!input.cells||typeof input.cells!=='object'||Array.isArray(input.cells))return null;
  const cells={};
  const cellOK=key=>{
    const match=typeof key==='string'&&/^([A-T])([1-9][0-9]{0,2})$/.exec(key);
    return match&&+match[2]<=input.rows&&match[1].charCodeAt(0)-64<=input.cols;
  };
  if(!Array.isArray(input.headings)||input.headings.length>input.rows*input.cols||!input.headings.every(cellOK))return null;
  for(const [key,value] of Object.entries(input.cells)){
    if(!cellOK(key)||typeof value!=='string'||value.length>sheetMaxCell)return null;
    if(value!=='')cells[key]=value;
  }
  const layout=sheetLayout(input.layout,input.rows,input.cols,cells);if(!layout)return null;
  return {title:input.title.trim(),rows:input.rows,cols:input.cols,cells,headings:[...new Set(input.headings)],layout};
}

export {payload,notePayload,promptPayload,parseSheet};
