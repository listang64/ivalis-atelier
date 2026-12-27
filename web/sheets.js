import {address,SHEET_LIMITS,sheetValues,pasteCells,removeSheetAxis,applySheetStyle} from './sheet-math.js';
import {dimensionLimits,sheetLayout} from './sheet-layout.js';
import {excelFile,excelName} from './sheet-export.js';

const by=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const button=(text,handler,cls='')=>{const b=el('button',cls,text);b.type='button';b.onclick=handler;return b;};
const listStatus=by('taskSheetsStatus'),list=by('taskSheetsList'),add=by('taskSheetAdd'),taskDialog=by('dialog');
const modal=by('sheetDialog'),grid=by('sheetGrid'),name=by('sheetName'),save=by('sheetSave'),notice=by('sheetStatus');
const picker=by('sheetSelect'),format=by('sheetHeadings'),exportButton=by('sheetExport'),deleteButton=by('sheetDelete');
const mergeButton=by('sheetMerge'),sizeButton=by('sheetSize'),sizing=by('sheetSizing');
const axisPick=by('sheetSizeAxis'),sizeIndex=by('sheetSizeIndex'),sizeValue=by('sheetSizeValue');
const paint=by('sheetPaint'),palette=by('sheetPalette'),custom=by('sheetCustom');
const textTools=[...modal.querySelectorAll('[data-format]')],paintTools=[...palette.querySelectorAll('[data-paint]')];
let paintTarget='fill';
const removeAxis=by('sheetRemoveAxis'),zoomSlider=by('sheetZoom');
const zoomOut=by('sheetZoomOut'),zoomIn=by('sheetZoomIn'),zoomReset=by('sheetZoomReset');
let selectedAxis=null,zoom=100;
const confirmation=by('sheetConfirm');
let parent=null,sheet=null,serial=0,busy=false,dirty=false,selectionMode=false,stale=false,anchor='',confirmMode=null;
let merged=new Map(),origins=new Map();
let fields=new Map(),headings=new Set(),chosen=new Set(),resizeButtons=[];
const sheetPath=id=>'/api/tasks/'+parent.id+'/sheets'+(id?'/'+id:'');
const reCoord=id=>[Number(id.slice(1))-1,id.charCodeAt(0)-65];
const say=(text,error=false)=>{notice.textContent=text;notice.dataset.error=String(error);};
async function api(url,method='GET',body){
  const res=await fetch(url,{method,signal:AbortSignal.timeout(10000),cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw Object.assign(Error(data.error||'Le tableur est indisponible.'),{status:res.status});
  return data;
}
async function loadList(){
  const local=++serial;
  list.replaceChildren();add.hidden=!parent;add.disabled=!!parent;
  if(!parent){listStatus.textContent='Enregistre la tâche pour y lier un tableur.';return;}
  listStatus.textContent='Chargement des tableurs…';
  try{
    const sheets=await api(sheetPath());
    if(local!==serial||!taskDialog.open)return;
    for(const s of sheets){
      const li=el('li'), open=button(s.title,()=>openSheet(s.id),'sheet-list-button');
      open.append(el('small','',s.rows+' lignes · '+s.cols+' colonnes'));
      li.append(open);list.append(li);
    }
    const limited=sheets.length>=20;
    listStatus.textContent=limited?'Cette tâche a atteint la limite de 20 tableurs.':sheets.length?'':'Pas encore de tableur.';
    add.disabled=limited;
  }catch(e){if(local===serial&&taskDialog.open){
    listStatus.textContent=e.message;
    list.append(el('li'));
    list.lastChild.append(button('Réessayer',loadList));
  }}
}
document.addEventListener('atelier:task-editor',e=>{parent=e.detail;void loadList();if(parent?.sheetId)void openSheet(parent.sheetId);});
taskDialog.addEventListener('close',()=>{serial++;parent=null;});
add.onclick=()=>openSheet();
async function openSheet(id){
  if(!parent||modal.open)return;
  sheet=null;stale=false;dirty=false;selectionMode=false;anchor='';chosen=new Set();headings=new Set();fields=new Map();
  confirmMode=null;confirmation.hidden=true;sizing.hidden=true;sizeButton.setAttribute('aria-expanded','false');
  grid.replaceChildren();grid.scrollTop=grid.scrollLeft=0;name.value='';showPalette(false);setTarget('fill');selectedAxis=null;setZoom(100);by('sheetParent').textContent=parent.title;
  by('sheetTitle').textContent=id?'Modifier le tableur':'Nouveau tableur';
  say(id?'Chargement…':'');
  modal.showModal();lock(true);
  try{
    sheet=id?await api(sheetPath(id)):{id:null,rev:0,title:'',rows:4,cols:3,cells:{},headings:[]};
    sheet.layout=sheetLayout(sheet.layout,sheet.rows,sheet.cols,sheet.cells);
    headings=new Set(sheet.headings);
    name.value=sheet.title;
    renderGrid();
  }catch(e){say(e.message,true);}
  finally{
    lock(false);
    if(sheet)(sheet.id?by('sheetClose'):name).focus({preventScroll:true});
  }
}
function setZoom(next){
  const before=zoom;zoom=Math.max(50,Math.min(200,next));
  const top=grid.scrollTop,left=grid.scrollLeft;
  grid.style.setProperty('--sheet-zoom',String(zoom/100));
  if(before!==zoom){grid.scrollTop=top*zoom/before;grid.scrollLeft=left*zoom/before;}
  zoomSlider.value=String(zoom);zoomSlider.setAttribute('aria-valuetext',zoom+' %');
  zoomReset.textContent=zoom+' %';
  zoomSlider.disabled=zoomReset.disabled=!sheet||busy;
  zoomOut.disabled=!sheet||busy||zoom<=50;zoomIn.disabled=!sheet||busy||zoom>=200;
}
zoomOut.onclick=()=>setZoom(zoom-10);
zoomIn.onclick=()=>setZoom(zoom+10);
zoomReset.onclick=()=>setZoom(100);
zoomSlider.oninput=()=>setZoom(Number(zoomSlider.value));
function axisName(axis,index){return axis==='rows'?'ligne '+(index+1):'colonne '+address(0,index)[0];}
function controls(){
  removeAxis.hidden=!selectedAxis;
  if(selectedAxis){
    const [axis,index]=selectedAxis;
    removeAxis.textContent='Supprimer la '+axisName(axis,index);
    removeAxis.disabled=!sheet||busy||stale||sheet[axis]<=1;
  }

  const n=chosen.size;
  by('sheetSelection').textContent=n?(n===1?[...chosen][0]:n+' cases sélectionnées'):'';
  const split=[...chosen].some(key=>origins.has(key));
  mergeButton.textContent=split?'Dissocier':'Fusionner';
  mergeButton.disabled=!sheet||busy||stale||(!split&&n<2);
  sizeButton.disabled=!sheet||busy||stale;
  for(const control of [axisPick,sizeIndex,sizeValue,by('sheetSizeApply'),by('sheetSizeAuto')])control.disabled=sizeButton.disabled;
  const unavailable=!sheet||!n||busy||stale;
  format.disabled=paint.disabled=unavailable;
  if(unavailable)showPalette(false);
  for(const tool of textTools){
    tool.disabled=unavailable;
    tool.setAttribute('aria-pressed',String(!!n&&allStyled(tool.dataset.format)));
  }
  format.textContent=n&&[...chosen].every(k=>headings.has(k))?'Enlever le gris':'Griser en titre';
  picker.disabled=!sheet||busy;
  picker.setAttribute('aria-pressed',String(selectionMode));
  picker.textContent=selectionMode?'Fin de sélection':'Sélectionner';
  for(const [key,input] of fields){
    const td=input.parentElement;
    td.classList.toggle('sheet-marked',chosen.has(key));
    td.classList.toggle('sheet-heading-cell',headings.has(key));
    input.readOnly=selectionMode||busy||stale;
  }
}
function lock(value){
  busy=value;
  name.disabled=value||!sheet;
  setZoom(zoom);
  save.disabled=value||!sheet||stale||(sheet?.id&&!dirty);
  exportButton.disabled=value||!sheet;
  deleteButton.hidden=!sheet?.id;
  deleteButton.disabled=value||stale;
  by('sheetClose').disabled=value;
  for(const [b,what] of resizeButtons)b.disabled=value||!sheet||sheet[what]>=SHEET_LIMITS[what];
  save.textContent=value?'Patiente…':'Enregistrer';
  controls();
}
function changed(text='Modifications non enregistrées.'){
  dirty=true;
  if(!stale)say(text);
  lock(busy);
}
function display(key,get){
  const v=get(key);
  return v.error??v.value??'';
}
function recalc(){
  if(!sheet)return;
  const get=sheetValues(sheet.cells);
  for(const [key,input] of fields){
    const data=get(key);
    input.classList.toggle('sheet-cell-error',!!data.error);
    if(input!==document.activeElement||input.readOnly)input.value=display(key,get);
    if(input.parentElement.dataset.value!==input.value)input.parentElement.dataset.value=input.value;
  }
}
function toSingle(key){selectedAxis=null;chosen=new Set([key]);anchor=key;controls();}
function setValue(key,value){
  value=value.slice(0,SHEET_LIMITS.cell);
  if((sheet.cells[key]??'')===value)return false;
  if(value==='')delete sheet.cells[key];else sheet.cells[key]=value;
  return true;
}
function toggleCell(key,shift){
  selectedAxis=null;
  if(shift&&anchor){
    const [r1,c1]=reCoord(anchor),[r2,c2]=reCoord(key);
    const next=new Set();
    for(let r=Math.min(r1,r2);r<=Math.max(r1,r2);r++)for(let c=Math.min(c1,c2);c<=Math.max(c1,c2);c++)next.add(address(r,c));
    chosen=new Set([...next].map(k=>merged.get(k)??k));
  }else if(chosen.has(key)){chosen.delete(key);anchor=key;}
  else{chosen.add(key);anchor=key;}
  controls();
}
function chooseAxis(axis,index){
  if(busy)return;
  selectedAxis=[axis,index];
  selectionMode=true;
  chosen=new Set(Array.from({length:axis==='rows'?sheet.cols:sheet.rows},(_,i)=>{const a=axis==='rows'?address(index,i):address(i,index);return merged.get(a)??a;}));
  if(!sizing.hidden){axisPick.value=axis==='rows'?'height':'width';fillSizes(index);}
  anchor=[...chosen][0];controls();
}
function allStyled(prop){
  return [...chosen].every(key=>sheet.layout.styles?.[key]?.[prop]??(prop==='bold'&&headings.has(key)));
}
function styleSelection(prop,value){
  if(!sheet||busy||stale||!chosen.size)return;
  const styles=sheet.layout.styles??={};
  for(const key of chosen){
    const style=styles[key]??={};
    const fallback=prop==='bold'&&headings.has(key);
    if(value===null||value===fallback)delete style[prop];else style[prop]=value;
    if(!Object.keys(style).length)delete styles[key];
    applySheetStyle(fields.get(key).parentElement,style,headings.has(key));
  }
  changed();
}
for(const tool of textTools){
  const prop=tool.dataset.format;
  tool.onclick=()=>styleSelection(prop,!allStyled(prop));
}
function showPalette(open){
  palette.hidden=!open;paint.setAttribute('aria-expanded',String(open));
  if(open){sizing.hidden=true;sizeButton.setAttribute('aria-expanded','false');}
}
function setTarget(target){
  paintTarget=target;
  for(const b of paintTools)b.setAttribute('aria-pressed',String(b.dataset.paint===target));
  custom.value=sheet?.layout?.styles?.[chosen.values().next().value]?.[target]||'#b4a1ff';
}
for(const b of paintTools)b.onclick=()=>setTarget(b.dataset.paint);
paint.onclick=()=>{setTarget(paintTarget);showPalette(palette.hidden);};
by('sheetPaletteClose').onclick=()=>{showPalette(false);paint.focus();};
for(const [label,color] of Object.entries({
  Blanc:'#ffffff',Perle:'#ccd0de',Ardoise:'#424658',Noir:'#111322',Rouge:'#f05b68',Rose:'#ffa9cd',
  Orange:'#ff9345',Or:'#ffd35b',Vert:'#64cf95',Turquoise:'#55d6d1',Bleu:'#659dff',Violet:'#b69afb'
})){
  const swatch=button('',()=>{custom.value=color;styleSelection(paintTarget,color);},'sheet-swatch');
  swatch.title=label;swatch.setAttribute('aria-label',label);
  swatch.style.setProperty('--swatch',color);
  by('sheetSwatches').append(swatch);
}
custom.onchange=()=>styleSelection(paintTarget,custom.value);
by('sheetResetColor').onclick=()=>styleSelection(paintTarget,null);
function shade(fallback){
  if(!sheet||busy)return;
  if(!chosen.size&&fallback)toSingle(fallback);
  if(!chosen.size)return;
  const keys=[...chosen], remove=keys.every(k=>headings.has(k));
  for(const id of keys)if(remove)headings.delete(id);else headings.add(id);
  sheet.headings=[...headings];
  for(const key of keys)applySheetStyle(fields.get(key).parentElement,sheet.layout.styles?.[key],headings.has(key));
  changed(remove?'Style de titre retiré. Modifications non enregistrées.':'Cases grisées. Modifications non enregistrées.');
}
function addSize(field){
  if(!sheet||busy||sheet[field]>=SHEET_LIMITS[field])return;
  sheet[field]++;changed();renderGrid();
  const control=resizeButtons.find(([,f])=>f===field)?.[0];
  if(control&&!control.disabled)control.focus({preventScroll:true});
  if(field==='cols')grid.scrollLeft=grid.scrollWidth;
  else grid.scrollTop=grid.scrollHeight;
}
function addButton(what,label){
  const b=button('＋',()=>addSize(what),'sheet-plus');
  b.setAttribute('aria-label',label);
  b.title=label;
  resizeButtons.push([b,what]);
  return b;
}
function rebuildMerges(){
  merged=new Map();origins=new Map();
  for(const region of sheet.layout.merges){
    const [r,c,b,e]=region,key=address(r,c);origins.set(key,region);
    for(let i=r;i<=b;i++)for(let j=c;j<=e;j++)if(i!==r||j!==c)merged.set(address(i,j),key);
  }
}
function mergeOrSplit(){
  if(mergeButton.disabled)return;
  selectedAxis=null;
  const regions=new Set([...chosen].filter(k=>origins.has(k)));
  if(regions.size){
    const next=new Set(chosen);
    sheet.layout.merges=sheet.layout.merges.filter(([r,c,b,e])=>{
      if(!regions.has(address(r,c)))return true;
      for(let i=r;i<=b;i++)for(let j=c;j<=e;j++)next.add(address(i,j));
      return false;
    });
    chosen=next;
    changed('Cellules dissociées. Modifications non enregistrées.');
  }else{
    const coords=[...chosen].map(reCoord);
    const r=Math.min(...coords.map(x=>x[0])),b=Math.max(...coords.map(x=>x[0]));
    const c=Math.min(...coords.map(x=>x[1])),e=Math.max(...coords.map(x=>x[1]));
    if((b-r+1)*(e-c+1)!==chosen.size){say('Sélectionne un rectangle complet de cellules.',true);return;}
    const key=address(r,c);
    if([...chosen].some(k=>k!==key&&sheet.cells[k])){say('Pour ne rien perdre, vide d’abord les autres cellules. Seul le contenu en haut à gauche est conservé.',true);return;}
    sheet.layout.merges.push([r,c,b,e]);
    chosen=new Set([key]);anchor=key;
    changed('Cellules fusionnées. Modifications non enregistrées.');
  }
  renderGrid();
  (mergeButton.disabled?picker:mergeButton).focus({preventScroll:true});
}
mergeButton.onclick=mergeOrSplit;
function fillSizes(preferred=0){
  const column=axisPick.value==='width',count=column?sheet.cols:sheet.rows;
  by('sheetSizeIndexLabel').textContent=column?'Colonne':'Ligne';
  sizeIndex.replaceChildren(...Array.from({length:count},(_,i)=>{
    const option=el('option','',column?address(0,i)[0]:String(i+1));option.value=String(i);return option;
  }));
  sizeIndex.value=String(Math.min(Math.max(0,preferred),count-1));readSize();
}
function readSize(){
  const axis=axisPick.value,idx=Number(sizeIndex.value),column=axis==='width';
  [sizeValue.min,sizeValue.max]=dimensionLimits[axis];
  sizeValue.value=(column?sheet.layout.widths[idx]:sheet.layout.heights[idx])??
    (column?grid.querySelectorAll('thead th')[idx+1].offsetWidth:44);
}
sizeButton.onclick=()=>{
  if(sizeButton.disabled)return;
  showPalette(false);
  sizing.hidden=!sizing.hidden;sizeButton.setAttribute('aria-expanded',String(!sizing.hidden));
  if(!sizing.hidden){
    const key=chosen.values().next().value??'A1', [r,c]=reCoord(key);
    fillSizes(axisPick.value==='width'?c:r);
  }
};
axisPick.onchange=()=>fillSizes();
sizeIndex.onchange=readSize;
function applySize(){
  if(sizeButton.disabled)return;
  const axis=axisPick.value,idx=Number(sizeIndex.value),value=sizeValue.valueAsNumber;
  const [min,max]=dimensionLimits[axis];
  if(!Number.isInteger(value)||value<min||value>max){say('Choisis une taille entre '+min+' et '+max+' px.',true);sizeValue.focus();return;}
  sheet.layout[axis==='width'?'widths':'heights'][idx]=value;
  changed('Taille modifiée. Modifications non enregistrées.');renderGrid();
}
by('sheetSizeApply').onclick=applySize;
by('sheetSizeAuto').onclick=()=>{
  delete sheet.layout[axisPick.value==='width'?'widths':'heights'][Number(sizeIndex.value)];
  changed();renderGrid();
};
sizeValue.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();applySize();}};
function cellField(r,c){
  const key=address(r,c),td=el('td','sheet-td'),input=el('textarea','sheet-cell');
  const m=origins.get(key);
  if(m){td.rowSpan=m[2]-r+1;td.colSpan=m[3]-c+1;}
  // Mirror the text in the cell's normal flow so the browser sizes rows as the user types.
  if(!m||m[3]===c){
    if(sheet.layout.widths[c])td.style.setProperty('--cell-width',sheet.layout.widths[c]+'px');
  }
  applySheetStyle(td,sheet.layout.styles?.[key],headings.has(key));
  input.rows=1;input.maxLength=SHEET_LIMITS.cell;input.autocomplete='off';input.spellcheck=false;input.enterKeyHint='next';
  input.setAttribute('aria-label','Case '+key);
  input.onfocus=()=>{if(!selectionMode&&!busy){toSingle(key);input.value=sheet.cells[key]??'';td.dataset.value=input.value;}};
  input.oninput=()=>{if(!input.readOnly&&setValue(key,input.value)){td.dataset.value=input.value;if(!dirty)changed();else save.disabled=stale;}};
  input.onblur=()=>{const get=sheetValues(sheet.cells);input.value=display(key,get);recalc();};
  input.onclick=e=>{if(selectionMode&&!busy)toggleCell(key,e.shiftKey);};
  input.onmousedown=e=>{if(e.button===1)e.preventDefault();};
  input.onauxclick=e=>{if(e.button===1){e.preventDefault();if(!chosen.has(key))toSingle(key);shade(key);}};
  input.onkeydown=e=>{
    if(selectionMode&&(e.key===' '||e.key==='Enter')){e.preventDefault();toggleCell(key,e.shiftKey);}
    else if(!selectionMode&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
      e.preventDefault();
      for(let i=(m?.[2]??r)+1;i<sheet.rows;i++){const next=fields.get(address(i,c));if(next){next.focus();return;}}
      input.blur();
    }
  };
  input.onpaste=e=>{
    if(selectionMode||busy)return;
    const raw=e.clipboardData?.getData('text/plain')??'';
    if(!/[\t\r\n]/.test(raw))return;
    e.preventDefault();
    if(raw.length>700000){say('Ce bloc à coller est trop volumineux.',true);return;}
    const matrix=pasteCells(raw);
    const height=matrix.length,width=matrix.reduce((max,row)=>Math.max(max,row.length),0);
    if(r+height>SHEET_LIMITS.rows||c+width>SHEET_LIMITS.cols||matrix.some(row=>row.some(value=>value.length>SHEET_LIMITS.cell))){
      say('Ce collage dépasse les limites : 100 lignes, 20 colonnes et 500 caractères par case.',true);return;
    }
    if(matrix.some((row,i)=>row.some((_,j)=>merged.has(address(r+i,c+j))))){
      say('Ce collage recouvre des cellules fusionnées. Dissocie-les d’abord.',true);return;
    }
    sheet.rows=Math.max(sheet.rows,r+height);sheet.cols=Math.max(sheet.cols,c+width);
    matrix.forEach((row,i)=>row.forEach((value,j)=>setValue(address(r+i,c+j),value.replace(/\r\n?/g,'\n'))));
    changed();renderGrid();fields.get(key)?.focus({preventScroll:true});
  };
  td.append(input);fields.set(key,input);return td;
}
function renderGrid(){
  const top=grid.scrollTop,left=grid.scrollLeft;
  fields=new Map();resizeButtons=[];rebuildMerges();
  const inner=el('div','sheet-grid-inner'),table=el('table','sheet-table');
  const cols=el('colgroup');
  const track=width=>{const col=el('col');col.style.width=width;cols.append(col);};
  track('40px');
  // Explicit widths override the normal automatic column sizing.
  for(let c=0;c<sheet.cols;c++){
    const width=sheet.layout.widths[c];
    track(width?width+'px':'var(--sheet-col-width)');
  }
  track('52px');
  const thead=el('thead'),header=el('tr'),corner=el('th','sheet-corner');
  corner.setAttribute('aria-label','Coordonnées');header.append(corner);
  for(let c=0;c<sheet.cols;c++){
    const th=el('th');th.scope='col';
    const letter=address(0,c).slice(0,1);
    const b=button(letter,()=>chooseAxis('cols',c),'sheet-axis');b.setAttribute('aria-label','Sélectionner la colonne '+letter);th.append(b);header.append(th);
  }
  const right=el('th','sheet-add-col');right.append(addButton('cols','Ajouter une colonne'));header.append(right);thead.append(header);
  const tbody=el('tbody');
  for(let r=0;r<sheet.rows;r++){
    const tr=el('tr'),th=el('th');th.scope='row';tr.style.height=(sheet.layout.heights[r]??44)+'px';
    const n=String(r+1),b=button(n,()=>chooseAxis('rows',r),'sheet-axis');b.setAttribute('aria-label','Sélectionner la ligne '+n);th.append(b);tr.append(th);
    for(let c=0;c<sheet.cols;c++)if(!merged.has(address(r,c)))tr.append(cellField(r,c));
    tbody.append(tr);
  }
  const below=el('div','sheet-add-row');below.append(addButton('rows','Ajouter une ligne'));
  table.append(cols,thead,tbody);inner.append(table,below);grid.replaceChildren(inner);
  grid.scrollTop=top;grid.scrollLeft=left;
  if(!sizing.hidden)fillSizes(Number(sizeIndex.value));
  recalc();lock(busy);
}
picker.onclick=()=>{
  if(!sheet||busy)return;
  selectedAxis=null;selectionMode=!selectionMode;
  chosen.clear();anchor='';
  controls();
};
modal.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!palette.hidden){e.preventDefault();showPalette(false);paint.focus();return;}
  if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&!e.isComposing&&chosen.size&&confirmation.hidden
    &&(grid.contains(e.target)||e.target.closest('.sheet-format'))){
    const prop={b:'bold',i:'italic',u:'underline'}[e.key.toLowerCase()];
    if(prop){e.preventDefault();styleSelection(prop,!allStyled(prop));return;}
  }
  if(e.key!=='Delete'||e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
  if(!modal.open||!sheet||busy||stale||!confirmation.hidden||(!grid.contains(e.target)&&e.target.matches('input,select,textarea'))||!chosen.size)return;
  e.preventDefault();
  let cleared=0;
  for(const key of chosen){
    if(!setValue(key,''))continue;
    cleared++;
    const input=fields.get(key);
    if(input)input.value='';
  }
  if(!cleared)return;
  recalc();
  changed(cleared===1?'Case vidée. Modifications non enregistrées.':'Cases vidées. Modifications non enregistrées.');
});
format.onclick=()=>shade();
name.oninput=()=>changed();
removeAxis.onclick=()=>{
  if(!selectedAxis||removeAxis.disabled)return;
  const label=axisName(...selectedAxis);
  confirm('axis','Supprimer la '+label+' et son contenu ? Le changement ne sera partagé qu’après enregistrement.','Confirmer la suppression');
};
const dismiss=()=>{
  if(busy)return;
  if(!confirmation.hidden){confirmation.hidden=true;confirmMode=null;return;}
  if(!dirty){modal.close();return;}
  confirm('discard','Fermer sans enregistrer les changements ?','Fermer sans enregistrer');
};
function confirm(kind,prompt,label){
  confirmMode=kind;by('sheetConfirmText').textContent=prompt;by('sheetConfirmAction').textContent=label;
  confirmation.hidden=false;by('sheetKeep').focus();
}
by('sheetClose').onclick=dismiss;
modal.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
by('sheetKeep').onclick=()=>{confirmation.hidden=true;confirmMode=null;by('sheetClose').focus();};
deleteButton.onclick=()=>{if(sheet?.id&&!busy)confirm('delete','Supprimer ce tableur de la tâche pour toi et Ben ? La tâche sera conservée.','Supprimer le tableur');};
by('sheetConfirmAction').onclick=async()=>{
  if(busy||!confirmMode)return;
  if(confirmMode==='discard'){dirty=false;modal.close();return;}
  if(confirmMode==='axis'){
    confirmation.hidden=true;confirmMode=null;
    if(!selectedAxis||stale)return;
    const label=axisName(...selectedAxis),next=removeSheetAxis({...sheet,headings:[...headings]},...selectedAxis);
    if(!next||Object.values(next.cells).some(v=>v.length>SHEET_LIMITS.cell)){
      say('Impossible d’ajuster une formule sans dépasser la taille maximale. Raccourcis-la avant de supprimer.',true);return;
    }
    sheet=next;headings=new Set(sheet.headings);selectedAxis=null;chosen.clear();anchor='';
    changed('Suppression de la '+label+'. Modifications non enregistrées.');renderGrid();
    picker.focus({preventScroll:true});return;
  }
  if(!sheet?.id)return;
  lock(true);confirmation.hidden=true;confirmMode=null;
  try{
    await api(sheetPath(sheet.id),'DELETE',{rev:sheet.rev});
    dirty=false;modal.close();void loadList();
  }catch(e){stale=e.status===409;say(e.message,true);}finally{lock(false);}
};
save.onclick=async()=>{
  if(busy||stale||!sheet)return;
  const title=name.value.trim();if(!title){say('Donne un nom au tableur.',true);name.focus();return;}
  lock(true);
  try{
    sheet=await api(sheetPath(sheet.id),sheet.id?'PUT':'POST',{...sheet,title,headings:[...headings]});
    dirty=false;name.value=sheet.title;by('sheetTitle').textContent='Modifier le tableur';
    say('Enregistré et partagé avec Ben et Nico.');
    void loadList();
  }catch(e){
    stale=e.status===409;
    say(stale?e.message+' Tu peux exporter ta version avant de fermer.':e.message,true);
  }finally{lock(false);}
};
exportButton.onclick=async()=>{
  if(busy||!sheet)return;
  const title=name.value.trim()||'Tableur';
  try{
    // Export displayed sizes without turning automatic tracks into permanent manual overrides.
    const widths={...sheet.layout.widths},heights={...sheet.layout.heights};
    grid.querySelectorAll('thead th[scope="col"]').forEach((th,i)=>{if(th.offsetWidth)widths[i]??=th.offsetWidth;});
    grid.querySelectorAll('tbody tr').forEach((tr,i)=>{if(tr.offsetHeight)heights[i]=Math.min(545,tr.offsetHeight);});
    const blob=excelFile({...sheet,title,headings:[...headings],layout:{...sheet.layout,widths,heights}}),file=new File([blob],excelName(title),{type:blob.type});
    if(navigator.maxTouchPoints>0&&navigator.canShare?.({files:[file]})){
      try{await navigator.share({files:[file]});return;}catch(e){if(e.name==='AbortError')return;}
    }
    const url=URL.createObjectURL(blob),link=el('a');link.href=url;link.download=file.name;
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    say(dirty?'Export lancé. Les changements ne sont pas encore enregistrés sur le site.':'Téléchargement Excel lancé.');
  }catch{say('Le fichier Excel n’a pas pu être créé.',true);}
};
window.addEventListener('beforeunload',e=>{if(modal.open&&dirty){e.preventDefault();e.returnValue='';}});
