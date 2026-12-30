// The invisible separator identifies the new plain-text format without adding
// a Firestore field or changing old records. After it, regular Markdown-like
// headings and bullets remain readable by other clients and assistant tools.
export const loreFormatMarker='\u2063';
export const isStructuredLore=value=>typeof value==='string'&&value.startsWith(loreFormatMarker);
export const lorePlainText=value=>isStructuredLore(value)?value.slice(loreFormatMarker.length):String(value??'');
const prefix=/^\s*[-–—•·](?:\s+|$)/u;
// Capitalize the first letter (including accented French letters) of a
// new or edited bullet; do not rewrite stored descriptions on opening.
export const capitalizeLoreBullet=text=>String(text??'').replace(/^([\s\p{P}\p{S}]*)(\p{L})/u,(_,prefix,letter)=>prefix+letter.toLocaleUpperCase('fr-FR'));
export function loreRows(value,{paste=false}={}){
 const structured=isStructuredLore(value),text=lorePlainText(value);
 let start=structured?loreFormatMarker.length:0;
 return text.split('\n').map(line=>{
  const heading=(structured||paste)&&line.startsWith('## '),bullet=heading?null:line.match(prefix);
  const cut=heading?3:bullet?bullet[0].length:0;
  const row={kind:heading?'heading':'bullet',text:line.slice(cut).replace(/\r$/,''),offset:start+cut};
  start+=line.length+1;return row;
 });
}
export function serializeLoreRows(rows){
 const lines=rows.map(({kind,text})=>({kind,text:String(text??'').trim()})).filter(x=>x.text)
  .map(({kind,text})=>(kind==='heading'?'## ':'• ')+text.replace(/[\r\n]+/g,' '));
 return lines.length?loreFormatMarker+lines.join('\n'):'';
}
export function createLoreEditor({form,field,dialog}){
 const doc=form.ownerDocument,el=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
 const button=(label,action,cls)=>{const b=el('button',cls,label);b.type='button';b.addEventListener('click',action);return b;};
 const originalLabel=field.closest('label');originalLabel.hidden=true;field.removeAttribute('maxlength');
 const section=el('section','lore-structured-editor'),header=el('header','lore-editor-top'),label=el('span',null,'L’idée'),list=el('div','lore-editor-list'),add=button('＋ En-tête',()=>openHeading(),'lore-add-heading');
 label.id='loreEditorLabel';list.id='loreEditorRows';list.setAttribute('role','group');list.setAttribute('aria-labelledby',label.id);add.id='loreAddHeading';add.title='Insérer un en-tête à l’endroit du curseur';add.setAttribute('aria-haspopup','dialog');header.append(label,add);section.append(header,list);originalLabel.before(section);
 const hint=el('small','lore-editor-hint','Entrée : nouvelle puce.');section.append(hint);
 const headingDialog=el('dialog','lore-heading-dialog');headingDialog.id='loreHeadingDialog';headingDialog.setAttribute('aria-labelledby','loreHeadingDialogTitle');
 const headingForm=el('form'),headingTitle=el('h2',null,'Ajouter un en-tête'),headingLabel=el('label',null,'Titre de l’en-tête'),headingInput=el('input'),controls=el('div','actions'),save=el('button','primary','Ajouter'),remove=button('Supprimer',()=>removeHeading(),'lore-heading-remove'),cancel=button('Annuler',()=>headingDialog.close());
 headingTitle.id='loreHeadingDialogTitle';headingInput.id='loreHeadingInput';headingInput.type='text';headingInput.maxLength=100;headingInput.required=true;headingInput.autocomplete='off';headingInput.autocapitalize='sentences';headingInput.enterKeyHint='done';headingLabel.append(headingInput);save.type='submit';controls.append(remove,cancel,save);headingForm.append(headingTitle,headingLabel,controls);headingDialog.append(headingForm);doc.body.append(headingDialog);
 // One editing host, rather than a textarea per row, gives the browser a
 // native selection across all bullets and headings (including touch handles).
 list.contentEditable='true';list.setAttribute('role','textbox');list.setAttribute('aria-multiline','true');list.setAttribute('autocapitalize','sentences');list.setAttribute('spellcheck','true');list.tabIndex=0;
 let rows=[],initial='',initialCanonical='',editTarget=null,insertTarget=null,remembered=null,composing=false,undo=[],redo=[],pendingUndo=null;
 const row=(kind='bullet',text='')=>({kind,text});
 function pad(){if(!rows.length)rows.push(row());if(rows.at(-1)?.kind==='heading')rows.push(row());}
 function sync(){const formatted=serializeLoreRows(rows);field.value=formatted===initialCanonical?initial:formatted;}
 function position(node,offset){
  if(node===list){const i=Math.min(offset,rows.length-1);return {i,p:offset>=rows.length?rows[i].text.length:0};}
  const elem=node?.nodeType===1?node:node?.parentElement,block=elem?.closest('[data-lore-row]');
  if(!block||block.parentElement!==list)return null;
  const i=Number(block.dataset.loreRow),range=doc.createRange();range.selectNodeContents(block);
  try{range.setEnd(node,offset);}catch{return null;}
  return {i,p:Math.min(block.textContent.length,range.toString().length)};
 }
 function selection(){
  const s=doc.getSelection();if(!s?.rangeCount||!list.contains(s.anchorNode)||!list.contains(s.focusNode))return null;
  const r=s.getRangeAt(0),start=position(r.startContainer,r.startOffset),end=position(r.endContainer,r.endOffset);
  return start&&end?{start,end,collapsed:r.collapsed}:null;
 }
 function focus(pos){
  if(!pos)return;
  list.focus({preventScroll:true});const i=Math.max(0,Math.min(rows.length-1,pos.i)),block=list.children[i];
  if(!block)return;
  const s=doc.getSelection(),r=doc.createRange(),text=block.firstChild;
  if(text?.nodeType===3)r.setStart(text,Math.min(pos.p,text.length));else r.setStart(block,0);
  r.collapse(true);s.removeAllRanges();s.addRange(r);remembered=selection();block.scrollIntoView({block:'nearest'});
 }
 function render(pos){
  pad();const fragment=doc.createDocumentFragment();
  for(let i=0;i<rows.length;i++){const r=rows[i],block=el('div','lore-edit-block '+(r.kind==='heading'?'lore-edit-heading':'lore-edit-bullet'));block.dataset.loreRow=String(i);block.dataset.kind=r.kind;if(r.text)block.textContent=r.text;else block.append(doc.createElement('br'));fragment.append(block);}
  list.replaceChildren(fragment);sync();if(pos)focus(pos);
 }
 function snapshot(){return {rows:rows.map(r=>({...r})),pos:selection()?.start??remembered?.start??{i:0,p:0}};}
 function remember(){undo.push(snapshot());if(undo.length>30)undo.shift();redo=[];}
 function history(back){const from=back?undo:redo,to=back?redo:undo;if(!from.length)return;to.push(snapshot());const state=from.pop();rows=state.rows;render(state.pos);}
 doc.addEventListener('selectionchange',()=>{const s=selection();if(s)remembered=s;});
 function replaceSelection(sel,inserted,record=true){
  if(!sel)return;
  if(record)remember();
  const {start:a,end:b}=sel,first=rows[a.i],last=rows[b.i],left=first.text.slice(0,a.p),right=last.text.slice(b.p);
  const piece=inserted.map(r=>({...r}));
  if(!piece.length)piece.push(row(left?first.kind:right?last.kind:'bullet',''));
  if(piece[0].kind==='heading'&&left)piece.unshift(row(first.kind,left));
  else {piece[0].text=left+piece[0].text;if(left)piece[0].kind=first.kind;}
  if(piece.at(-1).kind==='heading'&&right)piece.push(row(last.kind,right));
  else piece.at(-1).text+=right;
  for(const p of piece)p.text=capitalizeLoreBullet(p.text);
  const tail=piece.at(-1),caret={i:a.i+piece.length-1,p:Math.max(0,tail.text.length-right.length)};
  rows.splice(a.i,b.i-a.i+1,...piece);render(caret);
 }
 function split(sel){if(!sel)return;const first=rows[sel.start.i];if(sel.collapsed&&first.kind==='heading'&&sel.start.p===0){remember();rows.splice(sel.start.i,0,row());render({i:sel.start.i,p:0});return;}replaceSelection(sel,[row(first.kind),row()]);}
 function mergeAtBoundary(sel,back){
  if(!sel)return false;
  if(!sel.collapsed){replaceSelection(sel,[]);return true;}
  const {i,p}=sel.start,r=rows[i];
  if(back&&p===0&&i>0){const prev=rows[i-1];if(prev.kind==='heading'&&r.text){focus({i:i-1,p:prev.text.length});return true;}if(!r.text&&prev.kind==='heading'){remember();rows.splice(i,1);render({i:i-1,p:prev.text.length});return true;}replaceSelection({start:{i:i-1,p:prev.text.length},end:{i,p:0}},[]);return true;}
  if(!back&&p===r.text.length&&i<rows.length-1){const next=rows[i+1];if(next.kind==='heading'){focus({i:i+1,p:0});return true;}replaceSelection({start:{i,p},end:{i:i+1,p:0}},[]);return true;}
  return false;
 }
 function readDOM(){
  const old=rows,sel=selection(),next=[];
  for(const node of list.childNodes){if(node.nodeType===3){if(node.textContent)next.push(row('bullet',node.textContent));continue;}if(node.nodeType!==1)continue;const kind=node.dataset.kind==='heading'?'heading':'bullet';const parts=(node.innerText??node.textContent??'').replace(/\r/g,'').split('\n');if(parts.length>1&&parts.at(-1)==='')parts.pop();for(let j=0;j<parts.length;j++)next.push(row(j===0?kind:'bullet',parts[j]));}
  if(!next.length)next.push(row());
  // Normalize only changed rows; simply reopening an old idea never rewrites it.
  let adjusted=false;for(let i=0;i<next.length;i++){const r=next[i];if(old[i]?.kind===r.kind&&old[i]?.text===r.text)continue;const normalized=capitalizeLoreBullet(r.text);if(normalized!==r.text){r.text=normalized;adjusted=true;}}
  rows=next;const malformed=list.children.length!==rows.length||[...list.children].some((n,i)=>n.dataset.loreRow!==String(i)||n.dataset.kind!==rows[i]?.kind);
  if(adjusted||malformed){const p=sel?.start??{i:rows.length-1,p:rows.at(-1).text.length};render({i:p.i,p:Math.min(p.p,rows[Math.min(p.i,rows.length-1)].text.length)});}else sync();
 }
 list.addEventListener('compositionstart',()=>{composing=true;pendingUndo=snapshot();});
 list.addEventListener('compositionend',()=>{composing=false;if(pendingUndo){undo.push(pendingUndo);if(undo.length>30)undo.shift();redo=[];pendingUndo=null;}readDOM();});
 list.addEventListener('beforeinput',e=>{
  if(composing||e.isComposing)return;const sel=selection();
  if(!e.cancelable){pendingUndo=snapshot();return;}
  if(e.inputType==='historyUndo'||e.inputType==='historyRedo'){e.preventDefault();history(e.inputType==='historyUndo');return;}
  if(e.inputType==='insertParagraph'||e.inputType==='insertLineBreak'){e.preventDefault();split(sel);return;}
  if(e.inputType.startsWith('delete')&&mergeAtBoundary(sel,e.inputType.includes('Backward'))){e.preventDefault();return;}
  if(sel&&!sel.collapsed&&sel.start.i!==sel.end.i&&e.inputType==='insertText'&&typeof e.data==='string'){e.preventDefault();replaceSelection(sel,[row(rows[sel.start.i].kind,e.data)]);return;}
  pendingUndo=snapshot();
 });
 list.addEventListener('input',()=>{if(composing)return;if(pendingUndo){undo.push(pendingUndo);if(undo.length>30)undo.shift();redo=[];pendingUndo=null;}readDOM();});
 list.addEventListener('keydown',e=>{
  if(e.isComposing||composing)return;const sel=selection();
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();const range=doc.createRange();range.selectNodeContents(list);const s=doc.getSelection();s.removeAllRanges();s.addRange(range);return;}
  if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();history(e.key.toLowerCase()==='z'&&!e.shiftKey);return;}
  if(e.key==='Enter'){e.preventDefault();split(sel);}
  if((e.key==='Backspace'||e.key==='Delete')&&mergeAtBoundary(sel,e.key==='Backspace'))e.preventDefault();
 });
 list.addEventListener('paste',e=>{const sel=selection(),clip=e.clipboardData?.getData('text/plain');if(!sel||clip==null)return;e.preventDefault();const parsed=loreRows(clip.replace(/\r\n?/g,'\n'),{paste:true}).map(r=>row(r.kind,r.text));replaceSelection(sel,parsed);});
 list.addEventListener('dragover',e=>e.preventDefault());list.addEventListener('drop',e=>e.preventDefault());
 function selectedText(sel){
  const {start:a,end:b}=sel;return rows.slice(a.i,b.i+1).map((r,j)=>{const i=a.i+j,start=i===a.i?a.p:0,end=i===b.i?b.p:r.text.length,text=r.text.slice(start,end);return a.i!==b.i&&start===0&&text?(r.kind==='heading'?'## ':'• ')+text:text;}).join('\n');
 }
 for(const kind of ['copy','cut'])list.addEventListener(kind,e=>{const sel=selection();if(!sel||sel.collapsed||!e.clipboardData)return;e.preventDefault();e.clipboardData.setData('text/plain',selectedText(sel));if(kind==='cut')replaceSelection(sel,[]);});
 // A heading is still a capsule, with the original dialog offered by the
 // toolbar (cursor inside a heading) or double click on the capsule.
 add.addEventListener('pointerdown',()=>{remembered=selection()??remembered;});
 list.addEventListener('dblclick',e=>{const block=e.target.closest?.('[data-kind="heading"]');if(block){e.preventDefault();openHeading(Number(block.dataset.loreRow));}});
 function openHeading(i=null){
  const sel=selection()??remembered,at=i??sel?.start.i??rows.length-1;
  editTarget=rows[at]?.kind==='heading'?at:null;insertTarget=sel?.start??{i:at,p:rows[at]?.text.length??0};
  const r=editTarget!==null?rows[editTarget]:null;
  headingTitle.textContent=r?'Modifier l’en-tête':'Ajouter un en-tête';headingInput.value=r?.text??'';save.textContent=r?'Enregistrer':'Ajouter';remove.hidden=!r;headingDialog.returnValue='';headingDialog.showModal();headingInput.focus();headingInput.select();
 }
 function removeHeading(){if(editTarget===null)return;remember();const i=editTarget;rows.splice(i,1);headingDialog.close();pad();render({i:Math.min(i,rows.length-1),p:0});}
 function capitalizeHeadingInput(){
  const original=headingInput.value,next=capitalizeLoreBullet(original);if(original===next)return;
  const start=headingInput.selectionStart,end=headingInput.selectionEnd,first=original.search(/\p{L}/u),delta=next.length-original.length;
  headingInput.value=next;headingInput.setSelectionRange(start+(start>first?delta:0),end+(end>first?delta:0));
 }
 headingInput.addEventListener('input',e=>{if(!e.isComposing)capitalizeHeadingInput();});
 headingInput.addEventListener('compositionend',capitalizeHeadingInput);
 headingForm.onsubmit=e=>{
  e.preventDefault();const text=capitalizeLoreBullet(headingInput.value.trim());if(!text){headingInput.value='';headingInput.reportValidity();return;}
  remember();
  if(editTarget!==null){rows[editTarget].text=text;headingDialog.close();render({i:editTarget,p:text.length});return;}
  const {i,p}=insertTarget??{i:rows.length-1,p:rows.at(-1).text.length},r=rows[i]??row(),left=r.text.slice(0,p),right=r.text.slice(p),parts=[];
  if(left.trim())parts.push(row(r.kind,left));
  parts.push(row('heading',text),row('bullet',capitalizeLoreBullet(right)));
  rows.splice(i,1,...parts);headingDialog.close();render({i:i+parts.length-1,p:0});
 };
 dialog.addEventListener('close',()=>{if(headingDialog.open)headingDialog.close();});
 return {reset(value='',fresh=false){initial=String(value??'');rows=loreRows(initial).map(x=>row(x.kind,x.text));let nextIsHeading=false;const kept=[];for(let i=rows.length-1;i>=0;i--){const r=rows[i];if(r.kind==='heading'){nextIsHeading=true;kept.push(r);}else if(r.text.trim()){nextIsHeading=false;kept.push(r);}else if(!nextIsHeading)kept.push(r);}rows=kept.reverse();pad();initialCanonical=serializeLoreRows(rows);remembered=null;undo=[];redo=[];pendingUndo=null;render();if(fresh)field.value=initialCanonical;},resize(){},value(){sync();return field.value;}};
}
