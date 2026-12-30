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
 const originalLabel=field.closest('label');originalLabel.hidden=true;
 const section=el('section','lore-structured-editor'),header=el('header','lore-editor-top'),label=el('span',null,'L’idée'),list=el('div','lore-editor-list'),add=button('＋ En-tête',()=>openHeading(),'lore-add-heading');
 label.id='loreEditorLabel';list.id='loreEditorRows';list.setAttribute('role','group');list.setAttribute('aria-labelledby',label.id);add.id='loreAddHeading';add.title='Insérer un en-tête à l’endroit du curseur';add.setAttribute('aria-haspopup','dialog');header.append(label,add);section.append(header,list);originalLabel.before(section);
 const hint=el('small','lore-editor-hint','Entrée : nouvelle puce.');section.append(hint);
 const headingDialog=el('dialog','lore-heading-dialog');headingDialog.id='loreHeadingDialog';headingDialog.setAttribute('aria-labelledby','loreHeadingDialogTitle');
 const headingForm=el('form'),headingTitle=el('h2',null,'Ajouter un en-tête'),headingLabel=el('label',null,'Titre de l’en-tête'),headingInput=el('input'),controls=el('div','actions'),save=el('button','primary','Ajouter'),remove=button('Supprimer',()=>removeHeading(),'lore-heading-remove'),cancel=button('Annuler',()=>headingDialog.close());
 headingTitle.id='loreHeadingDialogTitle';headingInput.id='loreHeadingInput';headingInput.type='text';headingInput.maxLength=100;headingInput.required=true;headingInput.autocomplete='off';headingInput.autocapitalize='sentences';headingInput.enterKeyHint='done';headingLabel.append(headingInput);save.type='submit';controls.append(remove,cancel,save);headingForm.append(headingTitle,headingLabel,controls);headingDialog.append(headingForm);doc.body.append(headingDialog);
 let seq=0,rows=[],initial='',initialCanonical='',lastId=null,editTarget=null,insertTarget=null,insertPos=0;
 const row=(kind='bullet',text='',normalize=true)=>({kind,text:normalize?capitalizeLoreBullet(text):text,id:++seq});
 const setBullet=(r,text)=>{r.text=capitalizeLoreBullet(text);};
 const index=id=>rows.findIndex(x=>x.id===id);
 function pad(){
  if(!rows.length)rows.push(row());
  // A heading's visual blank line is independent of the stored bullet rows.
  // The blank area can be clicked to insert text before the heading.
  if(rows.at(-1)?.kind==='heading')rows.push(row());
 }
 function removeEmptyBeforeHeadings(){
  rows=rows.filter((r,i)=>!(r.kind==='bullet'&&!r.text.trim()&&rows.slice(i+1).find(x=>x.kind==='heading'||x.text.trim())?.kind==='heading'));
 }
 function fit(t){t.style.height='auto';t.style.height=Math.max(26,t.scrollHeight)+'px';}
 function sync(){
  const formatted=serializeLoreRows(rows);
  // Opening a legacy idea or saving only its metadata must not rewrite its
  // existing description or reset anybody's vote.
  field.value=formatted===initialCanonical?initial:formatted;
  const count=formatted.length;hint.textContent=count>4000?'Texte trop long ('+count+'/4000).':'Entrée : nouvelle puce.';
  hint.classList.toggle('lore-editor-error',count>4000);
 }
 function focus(id,pos=0){
  const t=list.querySelector('textarea[data-row="'+id+'"]');
  if(t){lastId=id;t.focus({preventScroll:true});t.setSelectionRange(pos,pos);fit(t);t.scrollIntoView({block:'nearest'});}
 }
 function render(id=null,pos=0){
  pad();const items=rows.map((r,i)=>{
   const wrap=el('div','lore-editor-row '+(r.kind==='heading'?'lore-editor-heading-row':'lore-editor-bullet-row'));
   if(r.kind==='heading'){
    const spacer=button('',()=>{const before=row();rows.splice(index(r.id),0,before);render(before.id,0);},'lore-heading-spacer');
    spacer.setAttribute('aria-label','Écrire au-dessus de '+r.text);spacer.title='Écrire au-dessus de cet en-tête';
    const b=button(r.text,()=>openHeading(r.id),'lore-text-heading');b.title='Modifier ou supprimer cet en-tête';b.dataset.heading=r.id;wrap.append(spacer,b);return wrap;
   }
   const dot=el('span','lore-editor-dot','•');dot.setAttribute('aria-hidden','true');
   const t=el('textarea','lore-editor-line');t.rows=1;t.dataset.row=r.id;t.value=r.text;t.setAttribute('aria-label','Ligne de texte '+(i+1));t.enterKeyHint='enter';t.autocapitalize='sentences';
   t.addEventListener('focus',()=>{lastId=r.id;fit(t);});
   function updateLine(){
    if(t.value.includes('\n')){const parts=t.value.split('\n'),at=index(r.id);setBullet(r,parts.shift());const next=parts.map(x=>row('bullet',x.replace(prefix,'')));rows.splice(at+1,0,...next);render(next.at(-1).id,next.at(-1).text.length);}
    else{const original=t.value,start=t.selectionStart,end=t.selectionEnd;setBullet(r,original);if(r.text!==original){const first=original.search(/\p{L}/u),delta=r.text.length-original.length;t.value=r.text;t.setSelectionRange(start+(start>first?delta:0),end+(end>first?delta:0));}fit(t);sync();}
   }
   t.addEventListener('input',e=>{if(!e.isComposing)updateLine();});t.addEventListener('compositionend',updateLine);
   const split=()=>{const at=index(r.id),start=t.selectionStart,end=t.selectionEnd;const next=row('bullet',t.value.slice(end));setBullet(r,t.value.slice(0,start));rows.splice(at+1,0,next);render(next.id,0);};
   const backward=()=>{
    if(t.selectionStart!==0||t.selectionEnd!==0)return false;
    const at=index(r.id),prev=rows[at-1];
    if(prev?.kind==='bullet'){const pos=prev.text.length;setBullet(prev,prev.text+r.text);rows.splice(at,1);render(prev.id,pos);return true;}
    if(!r.text.trim()&&rows.length>1){
     rows.splice(at,1);pad();const next=rows.slice(at).find(x=>x.kind==='bullet')??rows.slice(0,at).reverse().find(x=>x.kind==='bullet');
     render(next?.id??null,next&&rows.indexOf(next)<at?next.text.length:0);return true;
    }
    return false;
   };
   t.addEventListener('beforeinput',e=>{
    if(e.isComposing||!e.cancelable)return;
    if(['insertLineBreak','insertParagraph'].includes(e.inputType)){e.preventDefault();split();}
    else if(e.inputType==='deleteContentBackward'&&backward())e.preventDefault();
   });
   t.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    const at=index(r.id),start=t.selectionStart,end=t.selectionEnd;
    if(e.key==='Enter'){e.preventDefault();split();return;}
    if(e.key==='Backspace'&&backward()){e.preventDefault();return;}
    if(e.key==='Delete'&&start===r.text.length&&end===start&&rows[at+1]?.kind==='bullet'){e.preventDefault();setBullet(r,r.text+rows[at+1].text);rows.splice(at+1,1);render(r.id,start);return;}
    if(e.key==='ArrowUp'&&start===0&&end===0&&rows[at-1]?.kind==='bullet'){e.preventDefault();focus(rows[at-1].id,rows[at-1].text.length);}
    if(e.key==='ArrowDown'&&start===r.text.length&&end===start&&rows[at+1]?.kind==='bullet'){e.preventDefault();focus(rows[at+1].id,0);}
   });
   t.addEventListener('paste',e=>{
    const clip=e.clipboardData?.getData('text/plain');if(!clip||!/[\r\n]/.test(clip))return;
    e.preventDefault();const at=index(r.id),before=t.value.slice(0,t.selectionStart),after=t.value.slice(t.selectionEnd);
    const parsed=loreRows(clip.replace(/\r\n?/g,'\n'),{paste:true}).map(x=>row(x.kind,x.text,false));
    const splice=[];if(parsed[0]?.kind==='bullet'){setBullet(r,before+parsed.shift().text);splice.push(r);}else{setBullet(r,before);splice.push(r);}
    for(const entry of parsed)entry.text=capitalizeLoreBullet(entry.text);
    splice.push(...parsed);
    if(splice.at(-1).kind==='bullet')setBullet(splice.at(-1),splice.at(-1).text+after);else splice.push(row('bullet',after));
    rows.splice(at,1,...splice);const last=splice.at(-1);render(last.id,Math.max(0,last.text.length-after.length));
   });
   wrap.append(dot,t);return wrap;
  });
  list.replaceChildren(...items);for(const t of list.querySelectorAll('textarea'))fit(t);
  sync();if(id!==null)focus(id,pos);
 }
 function openHeading(id=null){
  editTarget=id;
  const r=id?rows[index(id)]:null,active=list.querySelector('textarea[data-row="'+lastId+'"]');
  insertTarget=active?lastId:rows.find(x=>x.kind==='bullet')?.id;
  insertPos=active?.selectionStart??rows[index(insertTarget)]?.text.length??0;
  headingTitle.textContent=r?'Modifier l’en-tête':'Ajouter un en-tête';headingInput.value=r?.text??'';save.textContent=r?'Enregistrer':'Ajouter';remove.hidden=!r;headingDialog.returnValue='';headingDialog.showModal();headingInput.focus();headingInput.select();
 }
 function removeHeading(){
  const at=index(editTarget);if(at<0)return;rows.splice(at,1);headingDialog.close();pad();const next=rows.slice(at).find(x=>x.kind==='bullet')??rows.find(x=>x.kind==='bullet');render(next?.id??null);
 }
 function capitalizeHeadingInput(){
  const original=headingInput.value,next=capitalizeLoreBullet(original);if(original===next)return;
  const start=headingInput.selectionStart,end=headingInput.selectionEnd,first=original.search(/\p{L}/u),delta=next.length-original.length;
  headingInput.value=next;headingInput.setSelectionRange(start+(start>first?delta:0),end+(end>first?delta:0));
 }
 headingInput.addEventListener('input',e=>{if(!e.isComposing)capitalizeHeadingInput();});
 headingInput.addEventListener('compositionend',capitalizeHeadingInput);
 headingForm.onsubmit=e=>{
  e.preventDefault();const text=capitalizeLoreBullet(headingInput.value.trim());if(!text){headingInput.value='';headingInput.reportValidity();return;}
  if(editTarget!==null){const r=rows[index(editTarget)];if(r)r.text=text;headingDialog.close();render();return;}
  const at=index(insertTarget),r=rows[at],heading=row('heading',text),next=row('bullet',r?.text.slice(insertPos)??'');
  if(r){setBullet(r,r.text.slice(0,insertPos));if(r.text.trim())rows.splice(at+1,0,heading,next);else rows.splice(at,1,heading,next);}else rows.push(heading,next);
  headingDialog.close();render(next.id,0);
 };
 dialog.addEventListener('close',()=>{if(headingDialog.open)headingDialog.close();});
 return {reset(value='',fresh=false){initial=String(value??'');rows=loreRows(initial).map(x=>row(x.kind,x.text,false));removeEmptyBeforeHeadings();pad();initialCanonical=serializeLoreRows(rows);lastId=rows.find(x=>x.kind==='bullet')?.id??null;render();if(fresh)field.value=initialCanonical;},
  resize(){for(const t of list.querySelectorAll('textarea'))fit(t);},
  value(){sync();return field.value;},valid(){return field.value.length<=4000;}};
}
