import {loreImagePrompt,loreRaces,loreIdeaPromptText,ivalisVisualStyle,loreRaceDefault,loreSharedRaceKey,loreRaceAges,loreAgeProfile} from './lore-prompt.js';
import {createLoreEditor,isStructuredLore,loreRows} from './lore-editor.js';
import {localImageKey,generateLoreImage,imageSize,localImageProfile,saveLocalImageProfile,imageProfileFor,imageKind,imageModels,imageQualities,acceptableReference} from './openai-image.js';
import {reviewRuns} from './lore-review.js';
import {layoutLore,tileWidth,tileHeight,wirePath,loreWatercolors} from './lore-layout.js';
import {capitalizeLoreTitle,worldTypes,loreGroup,sameLoreGroup,loreTypeLabel,loreTileDimensions,parentCandidates,isLoreNucleus,loreGroups,loreBranch,loreBranchSnapshot,loreAncestry} from './lore-types.js';
export const loreSections=[['world','Monde','◎'],['scenarios','Scénarios','✧'],['other','Autre','○']];
// Round only the displayed average; votes and graph ordering remain exact.
// Desktop keyboards and touch keyboards can deliver Enter through different
// events. Intercept both without swallowing Shift+Enter or IME composition.
export function bindLoreChatEnter(field,submit){
 let shiftEnter=false,composing=false;
 field.setAttribute('enterkeyhint','send');
 field.addEventListener('compositionstart',()=>{composing=true;});
 field.addEventListener('compositionend',()=>{composing=false;});
 field.addEventListener('keydown',e=>{
  if(e.key!=='Enter'){shiftEnter=false;return;}
  shiftEnter=e.shiftKey;
  if(shiftEnter||composing||e.isComposing||e.keyCode===229)return;
  e.preventDefault();submit();
 });
 field.addEventListener('keyup',e=>{if(e.key==='Enter'||e.key==='Shift')shiftEnter=false;});
 field.addEventListener('blur',()=>{shiftEnter=false;composing=false;});
 field.addEventListener('beforeinput',e=>{
  const newline=e.inputType==='insertLineBreak'||e.inputType==='insertParagraph'||e.inputType==='insertText'&&e.data==='\n';
  if(!newline||shiftEnter||composing||e.isComposing||!e.cancelable)return;
  e.preventDefault();submit();
 });
}
export const isThumbOnlyMessage=text=>/^👍[\uFE0E\uFE0F]?[\u{1F3FB}-\u{1F3FF}]?$/u.test(String(text??'').trim());
export const displayedLoreScore=i=>i.vote_count?String(Math.ceil(i.average)):'—';
export const loreIndividualVotes=i=>['nico','ben'].map(role=>({role,label:role==='nico'?'Note de Nico':'Note de Ben',rating:i.comments?.[role]?.rating??null}));
// Stable scattered timings give each wire a quiet, independent pulse without
// moving the map or synchronising all branches on refresh.
export function loreFlowTiming(from,to){
 let hash=2166136261;for(const c of String(from)+'>'+String(to))hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
 const duration=(1.75+(hash%140)/100)/3;
 return {duration:duration.toFixed(3)+'s',begin:(-duration*((hash>>>10)%1000)/1000).toFixed(3)+'s'};
}
// Canvas animation uses ordinary 2D strokes (including on Safari/WebKit).
// The bright head moves past the destination so its tail naturally disappears.
export function loreCurrentSegment(length,phase){
 if(length<=0||phase<0||phase>=.78)return null;
 // Keep the effect in graph coordinates: 45 units, like the tiles and
 // wires. Screen length and thickness both shrink with the map.
 const span=45,head=(length+span)*phase/.78,tail=head-span;
 const start=Math.max(0,tail),end=Math.min(length,head);
 return end>start?{tail,head,start,end}:null;
}
// Search only the actual idea content, case- and accent-insensitively.
const normalizeLoreSearch=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[’‘]/g,"'").toLocaleLowerCase('fr').replace(/\s+/g,' ').trim();
export function matchesLoreSearch(idea,query){const q=normalizeLoreSearch(query);return !q||normalizeLoreSearch(idea.title).includes(q)||normalizeLoreSearch(idea.details).includes(q);}
export function isLoreAwaitingVote(idea){return idea.state==='active'&&idea.own_rating===null;}
export const needsLoreAttention=idea=>isLoreAwaitingVote(idea)||idea.unread_comment===true||idea.unread_idea===true;
// Hiding a creature or character also hides its entire branch, without
// moving any node or changing the independent World filter.
export function loreHiddenBranches(ideas,enabled){
 const children=new Map();for(const i of ideas){if(!children.has(i.parent_id))children.set(i.parent_id,[]);children.get(i.parent_id).push(i.id);}
 const stack=ideas.filter(i=>['monsters','characters'].includes(i.category)&&!enabled.has(i.category)).map(i=>i.id),hidden=new Set();
 while(stack.length){const id=stack.pop();if(hidden.has(id))continue;hidden.add(id);for(const child of children.get(id)??[])stack.push(child);}
 return hidden;
}
export function isLoreExpanded(idea,expanded){return isLoreAwaitingVote(idea)||expanded.has(idea.id);}
const tone=i=>!i.vote_count?'unrated':i.average>=4.5?'top':i.average>=3.5?'high':i.average>=2.5?'mid':i.average>=1.5?'low':'bottom';
export function resizeLoreViewport(view,previous,next,layout){
 const fitScale=(w,h)=>Math.max(.008,Math.min(1,(w-28)/layout.width,(h-28)/layout.height));
 const oldScale=fitScale(previous.w,previous.h),wasFit=Math.abs(view.s-oldScale)<.00001&&Math.abs(view.x-(previous.w-layout.width*view.s)/2)<1&&Math.abs(view.y-(previous.h-layout.height*view.s)/2)<1;
 if(wasFit){const s=fitScale(next.w,next.h);return {s,x:(next.w-layout.width*s)/2,y:(next.h-layout.height*s)/2};}
 return {...view,x:view.x+(next.w-previous.w)/2,y:view.y+(next.h-previous.h)/2};
}
// Jobs belong to the page, not to the dialog. Each request captures its
// own idea/revision and cannot accidentally attach to whatever idea is open later.
export function createLoreImageJobs({checkCloud,generate,upload,onChange=()=>{}}){
 const jobs=new Map(),pending=j=>j&&['checking','generating','uploading'].includes(j.state);
 const set=(j,state,message)=>{j.state=state;j.message=message;onChange(j);};
 const fail=(j,e)=>set(j,'error',e?.name==='TimeoutError'?'Délai dépassé. La demande peut avoir été facturée ; vérifie avant de relancer.':e?.message||'L’image n’a pas pu être enregistrée.');
 async function save(j){
  set(j,'uploading','Envoi vers Cloudinary');const result=await upload(j.idea,j.blob);
  j.blob=null;set(j,'done',result.cloudDeleted===false?'Image enregistrée ; nettoyage de l’ancienne en attente.':'Image enregistrée.');
 }
 async function start(idea,{key,prompt,size,model,quality,reference=null,raceReference=null,subjectReference=null,file=null}={}){
  if(idea.state!=='active'||pending(jobs.get(idea.id))||jobs.get(idea.id)?.blob)return false;
  const j={id:idea.id,idea:{...idea},state:'checking',message:'Vérification de Cloudinary',blob:file};jobs.set(j.id,j);onChange(j);
  try{await checkCloud(j.idea);if(!file){set(j,'generating','Génération en cours');j.blob=await generate({key,prompt,size,model,quality,reference,raceReference,subjectReference});}await save(j);return true;}
  catch(e){fail(j,e);return false;}
 }
 async function retry(id,latest){
  const j=jobs.get(id);if(!j||pending(j)||!j.blob||!latest||latest.id!==id||latest.state!=='active')return false;
  j.idea={...latest};set(j,'checking','Vérification de Cloudinary');
  try{await checkCloud(j.idea);await save(j);return true;}catch(e){fail(j,e);return false;}
 }
 function dismiss(id){const j=jobs.get(id);if(!j||pending(j))return false;jobs.delete(id);onChange(j);return true;}
 return {jobs,pending,start,retry,dismiss,holdsPage:()=>[...jobs.values()].some(j=>pending(j)||!!j.blob)};
}

// Completed jobs refresh the illustration silently; show only ongoing work and errors.
export const visibleLoreImageJobs=jobs=>[...jobs].filter(j=>j.state!=='done');

function mountLore(){
 const $=id=>document.getElementById(id),tree=$('loreTree'),form=$('loreForm'),modal=$('loreDialog'),detail=$('loreDetail'),status=$('loreStatus'),retry=$('loreRetry');
 form.elements.details.rows=9;
 const titleInput=form.elements.title;titleInput.autocapitalize='sentences';
 function capitalizeIdeaInput(){
  const old=titleInput.value,next=capitalizeLoreTitle(old);if(old===next)return;
  const start=titleInput.selectionStart,end=titleInput.selectionEnd;titleInput.value=next;
  if(start!==null&&end!==null)titleInput.setSelectionRange(capitalizeLoreTitle(old.slice(0,start)).length,capitalizeLoreTitle(old.slice(0,end)).length);
 }
 titleInput.addEventListener('input',e=>{if(!e.isComposing)capitalizeIdeaInput();});
 titleInput.addEventListener('compositionend',capitalizeIdeaInput);

 let model=null,archived=false,sending=false,loading=null,category=null,selected=null,parentId=null,canvas=null,stage=null,layout=null,view={x:0,y:0,s:1},focusNext=null,editing=null,fullscreen=false,mapAspect=null,spotlightId=null,spotlightIds=null,searchQuery="",searchIds=null,placesOnly=false,placeIds=null,attentionOnly=false,attentionIds=null,cameraSequence=0;
 // Groups are closed triangles until they are opened, on every visit to the tab.
 let groups=[],groupOf=new Map(),closedGroups=new Map(),layoutKey='';const openGroups=new Set();
 const enabledTypes=new Set(worldTypes);let hiddenTypeBranches=new Set(),washLayer=null,washGroups=[],washFrame=0;
 const visible=()=>location.hash==='#lore'&&!document.hidden;
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 // Exactly three decorative dots while an image operation is pending.
 function imageProgress(node,text,loading=false){
  node.textContent=loading?text.replace(/…$|\.{3}$/,''):text;
  if(!loading)return;
  const dots=el('span',null,'lore-image-wait-dots');dots.setAttribute('aria-hidden','true');
  for(let n=0;n<3;n++)dots.append(el('span'));
  node.append(dots);
 }
 const reviewedText=(tag,value,mask,cls)=>{const n=el(tag,null,cls);for(const r of reviewRuns(value,mask))n.append(r.changed?el('span',r.text,'lore-review-change'):document.createTextNode(r.text));return n;};
 const reviewedTitle=i=>{
  const n=reviewedText('h2',i.title,i.review?.title);
  for(const child of n.childNodes){if(/\p{L}/u.test(child.textContent)){child.textContent=capitalizeLoreTitle(child.textContent);break;}}
  return n;
 };
 const button=(text,handler,cls)=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',handler);return b;};
 const spaceOption=el('div',null,'lore-spacing-option');spaceOption.hidden=true;const spaceButton=button('↔ Plus d’espace',()=>{spaceButton.setAttribute('aria-pressed',String(spaceButton.getAttribute('aria-pressed')!=='true'));spaceButton.classList.toggle('active',spaceButton.getAttribute('aria-pressed')==='true');},'lore-space-toggle');spaceButton.id='loreSpaceExtra';spaceButton.setAttribute('aria-pressed','false');spaceOption.append(spaceButton,el('small','Double le dégagement autour de la vignette.'));form.elements.details.closest('label').before(spaceOption);
 const placeOption=el('label',null,'lore-place-option'),placeCheck=el('input');placeCheck.type='checkbox';placeCheck.name='is_place';placeCheck.id='loreIsPlace';placeOption.append(placeCheck,el('span','Cette idée est un lieu'));form.elements.details.closest('label').before(placeOption);
 const loreEditor=createLoreEditor({form,field:form.elements.details,dialog:modal});
 function displayLoreText(i){
  if(!isStructuredLore(i.details))return reviewedText('p',i.details||'Aucun texte pour l’instant.',i.review?.details,'lore-details');
  const box=el('div',null,'lore-details lore-formatted-details');
  for(const r of loreRows(i.details)){
   if(!r.text.trim())continue;const mask=i.review?.details?.slice(r.offset,r.offset+r.text.length);
   if(r.kind==='heading'){const header=el('div',null,'lore-formatted-heading');header.append(reviewedText('span',r.text,mask,'lore-text-heading'));box.append(header);}
   else{const line=el('div',null,'lore-formatted-line'),dot=el('span','•','lore-editor-dot');dot.setAttribute('aria-hidden','true');line.append(dot,reviewedText('span',r.text,mask));box.append(line);}
  }
  if(!box.childElementCount)return reviewedText('p','Aucun texte pour l’instant.',null,'lore-details');
  return box;
 }
 const svg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
 // A native dialog stays on top of the map on mobile and in full screen.
 const searchResults=el('div',null,'lore-search-results');searchResults.id='loreSearchResults';searchResults.setAttribute('aria-live','polite');
 const searchDialog=el('dialog',null,'lore-search-dialog'),searchForm=el('form'),searchTitle=el('h2','Rechercher dans le Lore'),searchLabel=el('label','Mot ou expression'),searchInput=el('input'),searchActions=el('div',null,'actions'),searchSubmit=el('button','Rechercher','primary');
 searchDialog.id='loreSearchDialog';searchTitle.id='loreSearchTitle';searchDialog.setAttribute('aria-labelledby',searchTitle.id);searchInput.id='loreSearchInput';searchInput.type='search';searchInput.maxLength=180;searchInput.placeholder='Ex. : Khatarn, neige…';searchInput.autocomplete='off';searchInput.enterKeyHint='search';searchLabel.append(searchInput);searchSubmit.type='submit';searchActions.append(button('Annuler',()=>searchDialog.close()),searchSubmit);searchForm.append(searchTitle,el('p','Touche un résultat pour aller à l’idée, ou valide pour éclairer toutes celles qui correspondent.','lore-byline'),searchLabel,searchResults,searchActions);searchDialog.append(searchForm);document.body.append(searchDialog);
 function showSearchResults(){
  const query=searchInput.value.trim(),found=query?subset(category).filter(i=>matchesLoreSearch(i,query)):[],shown=found.slice(0,40);
  searchResults.replaceChildren(...shown.map(i=>{const g=groupOf.get(i.id),b=button(null,()=>{searchDialog.close();goToIdea(i.id);},'lore-search-result');b.append(el('strong',capitalizeLoreTitle(i.title)),el('small',g?groupName(g):sectionLabel(i.category)));return b;}),...(query?[el('p',found.length?found.length>shown.length?'Les 40 premiers résultats sur '+found.length+'.':'':'Aucune idée ne correspond.','lore-byline')]:[]));
 }
 searchInput.addEventListener('input',showSearchResults);
 function openSearch(){searchInput.value=searchQuery;showSearchResults();searchDialog.showModal();searchInput.focus();searchInput.select();}
 function setSearch(query){searchQuery=query.trim();spotlightId=spotlightIds=null;applyTypeFilters();}
 searchForm.addEventListener('submit',e=>{e.preventDefault();searchDialog.close();setSearch(searchInput.value);});
 searchDialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();searchDialog.close();}});

 // Read the complete idea independently of the card, without touching its votes.
 const reader=el('dialog',null,'lore-text-reader'),readerHeader=el('header',null,'lore-reader-header'),readerHeading=el('div',null,'lore-reader-heading'),readerBody=el('div',null,'lore-reader-scroll'),readerBack=button('←',()=>reader.close(),'lore-reader-back');
 reader.id='loreTextReader';reader.setAttribute('aria-labelledby','loreReaderTitle');readerBack.autofocus=true;readerBack.setAttribute('aria-label','Revenir à l’idée');readerBack.title='Revenir à l’idée';readerBody.tabIndex=0;readerBody.setAttribute('aria-label','Texte intégral de l’idée');readerHeader.append(readerBack,readerHeading);reader.append(readerHeader,readerBody);document.body.append(reader);
 let readerTrigger=null,readerImageURL=null,readerSequence=0;
 const reviewNote=()=> 'Du texte a été retiré.';
 function showTextReader(i,trigger){
  if(reader.open||!detail.open)return;
  if(readerImageURL)URL.revokeObjectURL(readerImageURL);readerImageURL=null;readerTrigger=trigger;
  const title=reviewedTitle(i);title.id='loreReaderTitle';readerHeading.replaceChildren(el('p','LECTURE / LORE','eyebrow'),title);
  reader.dataset.type=i.category;
  const content=el('article',null,'lore-reader-paper');if(i.review?.removed)content.append(el('p',reviewNote(),'lore-review-note'));
  content.append(displayLoreText(i));
  const seq=++readerSequence;readerBody.replaceChildren(content);reader.showModal();readerBody.scrollTop=0;
  if(i.image_asset){const photo=el('img',null,'lore-reader-image'),loading=el('p','Chargement de l’image…','lore-byline');photo.alt='Illustration de '+i.title;photo.hidden=true;content.append(loading,photo);void(async()=>{try{const blob=await (await imageRequest(i.id)).blob();if(seq!==readerSequence||!reader.open)return;readerImageURL=URL.createObjectURL(blob);photo.src=readerImageURL;photo.hidden=false;loading.remove();}catch(e){if(seq===readerSequence&&reader.open)loading.textContent='Image indisponible.';}})();}

 }
 reader.addEventListener('close',()=>{if(reader.open)return;const trigger=readerTrigger;readerTrigger=null;readerSequence++;if(readerImageURL)URL.revokeObjectURL(readerImageURL);readerImageURL=null;readerBody.replaceChildren();if(detail.open&&trigger?.isConnected)trigger.focus({preventScroll:true});});
 detail.addEventListener('close',()=>{if(reader.open)reader.close();});
 function ideaTextBox(i){
  const box=el('section',null,'lore-idea-text'),top=el('header',null,'lore-idea-text-top'),label=el('span','L’idée','lore-idea-text-label'),expand=button(null,()=>showTextReader(i,expand),'lore-text-expand');
  expand.setAttribute('aria-label','Lire le texte en plein écran');expand.setAttribute('aria-haspopup','dialog');expand.setAttribute('aria-controls',reader.id);expand.title='Lire le texte en plein écran';
  const icon=svg('svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');const lens=svg('circle');lens.setAttribute('cx','10.5');lens.setAttribute('cy','10.5');lens.setAttribute('r','6.5');const handle=svg('path');handle.setAttribute('d','m15.1 15.1 5 5');icon.append(lens,handle);expand.append(icon);
  top.append(label,expand);box.append(top,displayLoreText(i));return box;
 }

 let thumbnailURL=null,thumbSequence=0,largeURL=null,largeSequence=0;
 const imageDialog=el('dialog',null,'lore-image-viewer lore-map-photo-preview'),imageViewerClose=button(null,()=>imageDialog.close(),'lore-map-photo-close'),largeImage=el('img'),largeTitle=el('strong'),largeStatus=el('span','Chargement…','lore-byline');
 largeTitle.id='loreLargePhotoTitle';imageDialog.setAttribute('aria-labelledby',largeTitle.id);imageViewerClose.setAttribute('aria-label','Fermer l’illustration');imageViewerClose.autofocus=true;largeImage.draggable=false;imageViewerClose.append(largeImage,largeTitle,largeStatus);imageDialog.append(imageViewerClose);document.body.append(imageDialog);
 imageDialog.addEventListener('close',()=>{largeSequence++;if(largeURL)URL.revokeObjectURL(largeURL);largeURL=null;largeImage.removeAttribute('src');document.documentElement.classList.remove('lore-photo-active');});
 imageDialog.addEventListener('contextmenu',e=>{e.preventDefault();imageDialog.close();});
 const configDialog=el('dialog',null,'lore-image-config'),configForm=el('form'),configStatus=el('p',null,'lore-image-status');
 configDialog.setAttribute('aria-label','Connecter Cloudinary');configForm.append(el('h2','Connecter Cloudinary'),el('p','Une seule fois pour Nico et Ben. Les identifiants sont chiffrés sur le serveur et ne sont jamais affichés dans l’Atelier.'));
 const keyLink=el('a','Ouvrir les clés API Cloudinary');keyLink.href='https://console.cloudinary.com/settings/api-keys';keyLink.target='_blank';keyLink.rel='noopener noreferrer';configForm.append(keyLink);
 for(const [name,label,type] of [['cloud','Nom du cloud','text'],['key','Clé API','text'],['secret','Secret API','password']]){const l=el('label',label),input=el('input');input.name=name;input.type=type;input.required=true;input.autocomplete='off';input.spellcheck=false;l.append(input);configForm.append(l);}
 const configActions=el('div',null,'lore-image-actions'),configSave=el('button','Connecter','primary');configSave.type='submit';configActions.append(button('Annuler',()=>{if(!configSave.disabled)configDialog.close();}),configSave);configForm.append(configStatus,configActions);configDialog.append(configForm);document.body.append(configDialog);
 configDialog.addEventListener('close',()=>{configForm.reset();configStatus.textContent='';});configDialog.addEventListener('cancel',e=>{if(configSave.disabled)e.preventDefault();});
 async function imageRequest(path,options={}){const res=await fetch('/api/lore-image/'+path,{...options,cache:'no-store',signal:AbortSignal.timeout(60000)});if(!res.ok){const data=await res.json().catch(()=>null);throw Object.assign(Error(data?.error||'Service d’images indisponible.'),{status:res.status});}return res;}
 // Map badges are siblings rather than nested interactive buttons, with a
 // screen-space preview so the image never inherits the graph's zoom.
 const mapPreview=el('dialog',null,'lore-map-photo-preview'),mapPreviewTitle=el('strong'),mapPreviewImage=el('img'),mapPreviewStatus=el('span','Chargement…','lore-byline');
 const mapPreviewClose=button(null,()=>hideMapPreview(true),'lore-map-photo-close');
 mapPreview.id='loreMapPhotoPreview';mapPreview.setAttribute('aria-label','Aperçu de l’illustration');mapPreviewClose.setAttribute('aria-label','Fermer l’aperçu');mapPreviewClose.autofocus=true;mapPreviewImage.draggable=false;mapPreviewTitle.id='loreMapPhotoTitle';mapPreview.setAttribute('aria-labelledby',mapPreviewTitle.id);mapPreviewClose.append(mapPreviewImage,mapPreviewTitle,mapPreviewStatus);mapPreview.append(mapPreviewClose);document.body.append(mapPreview);
 let previewAnchor=null,previewSequence=0,previewURL=null;
 function hideMapPreview(restoreFocus=false){
  if(!previewAnchor&&!mapPreview.open)return;
  previewSequence++;const anchor=previewAnchor;previewAnchor=null;
  if(anchor)anchor.setAttribute('aria-expanded','false');
  if(mapPreview.open)mapPreview.close();document.documentElement.classList.remove('lore-photo-active');
  mapPreviewImage.hidden=true;mapPreviewImage.removeAttribute('src');if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;
  if(restoreFocus&&anchor?.isConnected)anchor.focus({preventScroll:true});
 }
 mapPreview.addEventListener('cancel',e=>{e.preventDefault();hideMapPreview(true);});
 mapPreview.addEventListener('close',()=>{if(!mapPreview.open)hideMapPreview();});
 mapPreview.addEventListener('contextmenu',e=>{e.preventDefault();hideMapPreview(true);});
 async function showMapPreview(i,anchor){
  if(mapPreview.open)return;
  previewAnchor=anchor;const seq=++previewSequence;anchor.setAttribute('aria-expanded','true');
  mapPreviewTitle.textContent=capitalizeLoreTitle(i.title);mapPreviewImage.alt='Illustration de '+i.title;mapPreviewImage.hidden=true;mapPreviewStatus.textContent='Chargement…';mapPreviewStatus.hidden=false;
  document.documentElement.classList.add('lore-photo-active');mapPreview.showModal();
  try{const blob=await (await imageRequest(i.id+'?size=thumb')).blob();if(seq!==previewSequence||!mapPreview.open)return;previewURL=URL.createObjectURL(blob);mapPreviewImage.src=previewURL;mapPreviewImage.hidden=false;mapPreviewStatus.hidden=true;
   // Replace the fast thumbnail with the full-sized image, only if still open.
   setTimeout(async()=>{if(seq!==previewSequence||!mapPreview.open)return;try{const large=await (await imageRequest(i.id)).blob();if(seq!==previewSequence||!mapPreview.open)return;const previous=previewURL;previewURL=URL.createObjectURL(large);mapPreviewImage.src=previewURL;if(previous)URL.revokeObjectURL(previous);}catch{}},220);
  }catch(e){if(seq===previewSequence&&mapPreview.open){mapPreviewStatus.textContent='Aperçu indisponible';}}
 }
 // A draft is local to this dialog; it never edits the saved idea or its votes.
 const promptDialog=el('dialog',null,'lore-prompt-dialog'),promptHeader=el('header'),promptTitle=el('h2','Créer une image'),promptBody=el('div',null,'lore-prompt-body');
 promptDialog.id='lorePromptDialog';promptTitle.id='lorePromptTitle';promptDialog.setAttribute('aria-labelledby',promptTitle.id);
 const promptClose=button('×',()=>promptDialog.close(),'lore-detail-icon');promptClose.setAttribute('aria-label','Fermer');promptHeader.append(promptTitle,promptClose);promptDialog.append(promptHeader,promptBody);document.body.append(promptDialog);
 // Profiles are shared through authenticated Firestore; no browser-local copy
 // can silently override a newer edit by the other member.
 async function raceRequest(race,age=null,method='GET',body){const r=await fetch('/api/lore-races/'+loreSharedRaceKey(race,age),{method,cache:'no-store',...(body?{body:JSON.stringify(body)}:{})});const value=await r.json();if(!r.ok)throw Error(value?.error||'Impossible de charger le descriptif.');return value;}
 const raceImagePath=(race,age=null)=>'race/'+loreSharedRaceKey(race,age);
 // null: no image for this race (or Cloudinary not connected yet).
 async function raceImage(race,age=null){try{const res=await imageRequest(raceImagePath(race,age));return res.status===204?null:await res.blob();}catch(e){if([404,428].includes(e.status))return null;throw e;}}
 function raceImageNode(blob,race,age=null){const img=el('img',null,'lore-race-image'),url=URL.createObjectURL(blob);img.alt='Image de référence : '+raceLabel(race,age);img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url;return img;}
 const raceLabel=(race,age)=>race.name+(loreAgeProfile(race,age)?' · '+loreAgeProfile(race,age).label:'');
 const raceSettings=el('dialog',null,'lore-race-settings'),raceSettingsTitle=el('h2','Races'),raceSettingsHeader=el('header'),raceSettingsClose=button('×',()=>closeRaceSettings(),'lore-detail-icon'),raceSettingsBody=el('div',null,'lore-prompt-body');
 raceSettings.id='atelierRaceDialog';raceSettingsTitle.id='atelierRaceTitle';raceSettings.setAttribute('aria-labelledby',raceSettingsTitle.id);raceSettingsClose.setAttribute('aria-label','Fermer');raceSettingsHeader.append(raceSettingsTitle,raceSettingsClose);raceSettings.append(raceSettingsHeader,raceSettingsBody);document.body.append(raceSettings);
 const raceSettingsOpen=button('Races',()=>{const settings=$('atelierSettings');if(settings)settings.open=false;raceSettings.showModal();void loadRaceSettings(loreRaces[0]);});raceSettingsOpen.id='atelierRaces';raceSettingsOpen.setAttribute('aria-haspopup','dialog');$('settingsPanel')?.insertBefore(raceSettingsOpen,$('accessLogout'));
 let raceSettingsRev=0,raceSettingsSaved='',raceSettingsField=null,raceSettingsBusy=false,raceSettingsSequence=0;
 const raceSettingsDirty=()=>!!raceSettingsField&&raceSettingsField.value!==raceSettingsSaved;
 function canLeaveRace(){return !raceSettingsBusy&&(!raceSettingsDirty()||window.confirm('Abandonner les modifications non enregistrées de ce descriptif ?'));}
 function closeRaceSettings(){if(canLeaveRace())raceSettings.close();}
 raceSettings.addEventListener('cancel',e=>{e.preventDefault();closeRaceSettings();});
 raceSettings.addEventListener('close',()=>{raceSettingsSequence++;raceSettingsField=null;raceSettingsBusy=false;raceSettingsBody.replaceChildren();if($('settingsToggle'))$('settingsToggle').focus({preventScroll:true});});
 async function loadRaceSettings(race,age=null,force=false){
  if(!force&&!canLeaveRace())return;age=loreAgeProfile(race,age)?.id??loreRaceAges(race)[0]?.id??null;const seq=++raceSettingsSequence;raceSettingsField=null;
  const races=el('div',null,'lore-prompt-races'),status=el('p','Chargement…','lore-prompt-status');status.setAttribute('role','status');
  for(const entry of loreRaces){const b=button(entry.name,()=>void loadRaceSettings(entry));b.classList.toggle('active',entry===race);b.setAttribute('aria-pressed',String(entry===race));races.append(b);}
  const ages=el('div',null,'lore-race-ages');ages.id='atelierRaceAges';for(const entry of loreRaceAges(race)){const b=button(entry.label,()=>void loadRaceSettings(race,entry.id));b.classList.toggle('active',entry.id===age);b.setAttribute('aria-pressed',String(entry.id===age));ages.append(b);}
  raceSettingsBody.replaceChildren(el('p','Descriptifs et images de référence partagés entre Nico et Ben.','lore-byline'),races,...(ages.children.length?[ages]:[]),status);
  try{const profile=await raceRequest(race,age);if(seq!==raceSettingsSequence||!raceSettings.open)return;raceSettingsRev=profile.rev;raceSettingsSaved=profile.description;
   const label=el('label',raceLabel(race,age)),field=el('textarea');field.id='atelierRaceDescription';field.rows=12;field.value=profile.description;field.placeholder='Aucun descriptif spécifique pour le moment.';label.append(field);raceSettingsField=field;
   const actions=el('div',null,'lore-prompt-buttons'),reset=button('Descriptif du jeu',()=>{field.value=loreRaceDefault(race,age);status.textContent='Descriptif de base restauré dans le brouillon. Enregistre pour le conserver.';}),save=button('Enregistrer',async()=>{if(raceSettingsBusy)return;raceSettingsBusy=true;save.disabled=true;reset.disabled=true;field.readOnly=true;status.textContent='Enregistrement…';try{const next=await raceRequest(race,age,'PUT',{description:field.value,rev:raceSettingsRev});if(seq!==raceSettingsSequence)return;raceSettingsRev=next.rev;raceSettingsSaved=next.description;status.textContent='Descriptif enregistré.';}catch(e){if(seq===raceSettingsSequence)status.textContent=e.message;}finally{if(seq===raceSettingsSequence){raceSettingsBusy=false;save.disabled=false;reset.disabled=false;field.readOnly=false;}}},'primary');
   save.id='atelierRaceSave';actions.append(reset,save);status.textContent='';raceSettingsBody.append(label,actions,raceImageSettings(race,age,seq));
  }catch(e){if(seq===raceSettingsSequence&&raceSettings.open){status.textContent=e.message;raceSettingsBody.append(button('Réessayer',()=>void loadRaceSettings(race,age,true)));}}
 }
 // Saved at once, independently of the text: replacing overwrites the old file on Cloudinary.
 function raceImageSettings(race,age,seq){
  const box=el('section',null,'lore-settings-section'),view=el('div'),status=el('p',null,'lore-prompt-status'),buttons=el('div',null,'lore-prompt-buttons'),current=()=>seq===raceSettingsSequence;status.setAttribute('role','status');
  const picker=el('input');picker.type='file';picker.accept='image/*';picker.hidden=true;
  const add=button('Joindre une image',()=>{picker.value='';picker.click();}),remove=button('Supprimer l’image',()=>{if(window.confirm('Supprimer définitivement cette image de l’Atelier et de Cloudinary ?'))void run('Suppression de l’image…',async()=>{await imageRequest(raceImagePath(race,age),{method:'DELETE'});show(null);return 'Image supprimée.';});});
  const retry=button('Réessayer',()=>void load());add.id='atelierRaceImageAdd';remove.id='atelierRaceImageRemove';
  const show=blob=>{view.replaceChildren(...(blob?[raceImageNode(blob,race,age)]:[]));add.textContent=blob?'Remplacer l’image':'Joindre une image';add.hidden=false;remove.hidden=!blob;retry.hidden=true;};
  async function run(message,work){if(raceSettingsBusy)return;raceSettingsBusy=true;add.disabled=remove.disabled=true;imageProgress(status,message,true);try{const done=await work();if(current())status.textContent=done;}catch(e){if(current())status.textContent=e.message;}finally{if(current()){raceSettingsBusy=false;add.disabled=remove.disabled=false;}}}
  picker.onchange=()=>{const file=picker.files?.[0];if(file)void run('Envoi vers Cloudinary…',async()=>{const prepared=await prepareImage(file);await imageRequest(raceImagePath(race,age),{method:'POST',headers:{'Content-Type':prepared.type},body:prepared});show(prepared);return 'Image enregistrée.';});};
  async function load(){add.hidden=remove.hidden=retry.hidden=true;imageProgress(status,'Chargement de l’image…',true);try{const blob=await raceImage(race,age);if(!current())return;show(blob);status.textContent='';}catch(e){if(current()){status.textContent=e.message;retry.hidden=false;}}}
  buttons.append(retry,remove,add);box.append(el('h3','Image de référence'),el('p','Envoyée à l’IA avec le descriptif quand cette race est choisie.','lore-byline'),view,status,buttons,picker);void load();return box;
 }
 let promptRaceImage=null,promptRaceImageOn=false;
 let promptIdea=null,promptDraft='',promptRace=null,promptAge=null,promptRaceDraft='',promptProfile=null,promptReference=null,promptSubjectReference=null,promptRaceSequence=0;
 promptDialog.addEventListener('close',()=>{if(promptDialog.open)return;promptRaceSequence++;promptIdea=promptRace=promptAge=promptRaceImage=promptProfile=promptReference=promptSubjectReference=null;promptDraft=promptRaceDraft='';promptBody.replaceChildren();});
 detail.addEventListener('close',()=>{if(promptDialog.open)promptDialog.close();if(imageNeedsRefresh)void refresh();});
 function openLorePrompt(i){if(promptDialog.open||sending||imageJobLocked(i.id))return;promptIdea=i;promptDraft=loreIdeaPromptText(i);promptRace=null;promptAge=null;promptRaceImage=null;promptRaceDraft='';promptProfile=localImageProfile();promptReference=promptSubjectReference=null;promptDialog.showModal();if(i.category==='characters')choosePromptRace();else editPrompt();}
 function choosePromptRace(){
  const required=promptIdea.category==='characters';promptTitle.textContent='Choisir la race';const grid=el('div',null,'lore-prompt-races'),status=el('p',null,'lore-prompt-status');status.setAttribute('role','status');
  promptRaceSequence++;
  for(const race of loreRaces){const choice=button(race.name,()=>{if(loreRaceAges(race).length)choosePromptAge(race);else void selectPromptProfile(race,null,grid,status);});if(promptRace===race)choice.classList.add('active');grid.append(choice);}
  const explanation=required?'Sélectionne la race du personnage. Sa description et son anatomie seront ajoutées au prompt.':'Choisis une race de référence à joindre à cette illustration. Sa description sera ajoutée au prompt.';
  promptBody.replaceChildren(el('p',explanation,'lore-byline'),grid,status,button(required&&!promptRace?'Annuler':'← Revenir au prompt',()=>{promptRaceSequence++;if(required&&!promptRace)promptDialog.close();else editPrompt();},'lore-prompt-back'));
  grid.firstElementChild?.focus({preventScroll:true});
 }
 function choosePromptAge(race){
  promptTitle.textContent=race.name+' · choisir l’âge';const grid=el('div',null,'lore-race-ages'),status=el('p',null,'lore-prompt-status');grid.id='lorePromptAges';status.setAttribute('role','status');promptRaceSequence++;
  for(const a of loreRaceAges(race)){const b=button(a.label,()=>void selectPromptProfile(race,a.id,grid,status));b.classList.toggle('active',promptRace===race&&promptAge===a.id);grid.append(b);}
  promptBody.replaceChildren(el('p','Choisis l’âge à illustrer. Son descriptif et son image de référence seront utilisés.','lore-byline'),grid,status,button('← Races',choosePromptRace,'lore-prompt-back'));grid.firstElementChild?.focus({preventScroll:true});
 }
 async function selectPromptProfile(race,age,grid,status){
  if(promptRace===race&&promptAge===age){editPrompt();return;}
  const seq=++promptRaceSequence;for(const b of grid.children)b.disabled=true;status.textContent='Chargement du descriptif…';
  try{const [profile,picture]=await Promise.all([raceRequest(race,age),raceImage(race,age)]);if(seq!==promptRaceSequence||!promptDialog.open)return;promptRace=race;promptAge=age;promptRaceImage=picture;promptRaceImageOn=!!picture&&promptIdea.is_place!==true;promptRaceDraft=profile.description;editPrompt();}
  catch(e){if(seq===promptRaceSequence&&promptDialog.open){status.textContent=e.message;for(const b of grid.children)b.disabled=false;}}
 }
 function composedPrompt(){return loreImagePrompt(promptIdea,{ideaText:promptDraft,race:promptRace,age:promptAge,raceText:promptRaceDraft,style:promptProfile?.style,reference:!!promptReference,raceReference:!!joinedRaceImage(),subjectReference:!!promptSubjectReference});}
 const joinedRaceImage=()=>promptRace&&promptRaceImageOn?promptRaceImage:null;
 async function copyPreparedPrompt(text,notice){
  let copied=false;
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);copied=true;}}catch{}
  if(!copied){const field=el('textarea',null,'lore-copy-field');field.value=text;field.readOnly=true;promptDialog.append(field);field.focus();field.select();field.setSelectionRange(0,text.length);try{copied=document.execCommand('copy');}catch{}finally{field.remove();}}
  if(copied){const hasReference=!!(promptReference||promptSubjectReference||joinedRaceImage());promptDialog.close();$('loreDetailStatus').textContent=hasReference?'Prompt copié. Joins aussi les images de référence sélectionnées à la génération.':'Prompt complet copié dans le presse-papier.';}
  else{notice.textContent='Copie automatique indisponible : sélectionne et copie le prompt ci-dessous.';const manual=el('textarea');manual.readOnly=true;manual.value=text;manual.rows=8;manual.setAttribute('aria-label','Prompt complet à copier');promptBody.append(manual);manual.focus();manual.select();}
 }
 function editPrompt(){
  promptTitle.textContent='Créer une image';const desc=el('p','Retire les passages inutiles pour l’illustration. L’idée originale ne sera pas modifiée.','lore-byline'),label=el('label','Texte à illustrer'),draft=el('textarea');draft.id='lorePromptText';draft.rows=10;draft.value=promptDraft;draft.oninput=()=>{promptDraft=draft.value;};label.append(draft);
  const items=[desc,label];
  if(promptIdea.category!=='characters'){
   const raceActions=el('div',null,'lore-prompt-race-actions'),attach=button(promptRace?'Changer la race':'＋ Joindre une race',choosePromptRace,'lore-prompt-race-add');attach.id='lorePromptAddRace';raceActions.append(attach);
   if(promptRace){const remove=button('Retirer la race',()=>{promptRace=null;promptAge=null;promptRaceImage=null;promptRaceDraft='';editPrompt();});remove.id='lorePromptRemoveRace';raceActions.append(remove);}
   items.push(raceActions);
  }
  if(promptRace){const box=el('details',null,'lore-prompt-race-description'),summary=el('summary','Race : '+raceLabel(promptRace,promptAge)+' · description intégrée'),descriptionLabel=el('label','Description de la race (ajustable)'),field=el('textarea');field.rows=5;field.id='lorePromptRaceText';field.value=promptRaceDraft;field.oninput=()=>{promptRaceDraft=field.value;};descriptionLabel.append(field);box.append(summary,descriptionLabel);if(loreRaceAges(promptRace).length)box.append(button('Changer l’âge',()=>choosePromptAge(promptRace)));items.push(box);
   if(promptRaceImage){const line=el('label',null,'lore-prompt-race-image'),check=el('input');check.type='checkbox';check.id='lorePromptRaceImage';check.checked=promptRaceImageOn;check.onchange=()=>{promptRaceImageOn=check.checked;};line.append(check,raceImageNode(promptRaceImage,promptRace,promptAge),el('span','Joindre l’image de la race'));items.push(line);}
  }
  // A personal subject reference is independent of the race and art-style images.
  const personalBox=el('section',null,'lore-prompt-personal-reference'),personalPreview=el('div',null,'lore-personal-preview'),personalStatus=el('p',null,'lore-prompt-status'),personalControls=el('div',null,'lore-prompt-race-actions');
  const personalInput=el('input');personalInput.type='file';personalInput.accept='image/png,image/jpeg,image/webp';personalInput.id='lorePromptPersonalReference';personalInput.hidden=true;personalStatus.setAttribute('role','status');
  const personalAdd=button('＋ Joindre une image de référence',()=>{personalInput.value='';personalInput.click();},'lore-prompt-race-add'),personalRemove=button('Retirer',()=>{promptSubjectReference=null;personalInput.value='';renderPersonalReference();});
  personalAdd.id='lorePromptPersonalAdd';personalRemove.id='lorePromptPersonalRemove';
  function renderPersonalReference(){personalPreview.replaceChildren();personalRemove.hidden=!promptSubjectReference;personalAdd.textContent=promptSubjectReference?'Remplacer l’image personnelle':'＋ Joindre une image de référence';personalStatus.textContent=promptSubjectReference?promptSubjectReference.name+' · ajoutée aux autres références.':'PNG, JPEG ou WebP · 10 Mo maximum.';
   if(promptSubjectReference){const img=el('img',null,'lore-personal-thumbnail'),url=URL.createObjectURL(promptSubjectReference);img.alt='Aperçu de l’image personnelle';img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url;personalPreview.append(img);}}
  personalInput.onchange=()=>{const f=personalInput.files?.[0];if(!f)return;if(!acceptableReference(f)){personalInput.value='';personalStatus.textContent='Image refusée : PNG, JPEG ou WebP, 10 Mo maximum.';return;}promptSubjectReference=f;renderPersonalReference();};
  personalControls.append(personalAdd,personalRemove);personalBox.append(el('h3','Référence personnelle'),el('p','Ajoute une image du sujet, d’un visage, d’une pose ou d’un décor. Indique dans le texte ce qu’il faut en reprendre. Elle complète les autres références sans les remplacer.','lore-byline'),personalPreview,personalControls,personalStatus,personalInput);renderPersonalReference();items.push(personalBox);
  if(promptIdea.is_place===true)items.push(el('p','📍 Lieu : aucun personnage ne sera demandé dans l’image.','lore-prompt-place'));
  const info=el('p',null,'lore-byline'),notice=el('p',null,'lore-prompt-status');notice.setAttribute('role','status');
  const currentProfile=()=>imageProfileFor(promptIdea,promptProfile);
  const updateInfo=()=>{const p=currentProfile();info.textContent=imageModels[p.model]+' · qualité '+imageQualities[p.quality].toLowerCase()+' · génération facturée par OpenAI. Enregistrement automatique dans l’idée.';};
  updateInfo();
  const advanced=el('details',null,'lore-prompt-race-description lore-prompt-art-settings'),advancedTitle=el('summary','Direction artistique et référence (facultatif)'),styleLabel=el('label','Directive artistique du jeu'),styleText=el('textarea');
  styleText.id='lorePromptStyle';styleText.rows=5;styleText.maxLength=12000;styleText.value=promptProfile.style;styleText.oninput=()=>{promptProfile.style=styleText.value;};styleLabel.append(styleText);
  const syncNote=el('p','Style Firebase exact du jeu (export du 28 décembre 2026), cadrages adaptés au Lore. Les modèles et qualités restent réglables.','lore-byline');
  const selectors=el('div',null,'lore-art-selectors'),modelLabel=el('label','Modèle du jeu'),modelSelect=el('select'),qualityLabel=el('label','Qualité'),qualitySelect=el('select');
  modelSelect.id='loreImageModel';qualitySelect.id='loreImageQuality';
  for(const [v,n] of Object.entries(imageModels)){const option=el('option',n);option.value=v;modelSelect.append(option);}
  for(const [v,n] of Object.entries(imageQualities)){const option=el('option',n);option.value=v;qualitySelect.append(option);}
  modelSelect.value=currentProfile().model;qualitySelect.value=currentProfile().quality;
  const change=()=>{promptProfile.settings[imageKind(promptIdea)]={model:modelSelect.value,quality:qualitySelect.value};updateInfo();};modelSelect.onchange=qualitySelect.onchange=change;
  modelLabel.append(modelSelect);qualityLabel.append(qualitySelect);selectors.append(modelLabel,qualityLabel);
  const refLabel=el('label','Image de référence visuelle (style uniquement)'),refInput=el('input');refInput.type='file';refInput.accept='image/png,image/jpeg,image/webp';refInput.id='loreImageReference';refLabel.append(refInput);
  const refStatus=el('p',promptReference?'Référence sélectionnée : '+promptReference.name:'PNG, JPEG ou WebP, 10 Mo maximum.','lore-byline');
  refInput.onchange=()=>{const f=refInput.files?.[0];if(!f)return;if(!acceptableReference(f)){refInput.value='';refStatus.textContent='Référence refusée : PNG, JPEG ou WebP, 10 Mo maximum.';return;}promptReference=f;refStatus.textContent='Référence sélectionnée : '+f.name+' · transmise seulement si tu génères.';};
  const clearReference=button('Retirer la référence',()=>{promptReference=null;refInput.value='';refStatus.textContent='Aucune référence sélectionnée.';});
  const saveSettings=button('Mémoriser les réglages',()=>{try{saveLocalImageProfile(promptProfile);notice.textContent='Direction artistique et réglages mémorisés dans ce navigateur.';}catch(e){notice.textContent=e.message;}});
  const resetStyle=button('Style Ivalis par défaut',()=>{promptProfile.style=ivalisVisualStyle;styleText.value=ivalisVisualStyle;});
  advanced.append(advancedTitle,syncNote,styleLabel,selectors,refLabel,refStatus,clearReference,resetStyle,saveSettings);items.push(advanced);

  const controls=el('div',null,'lore-prompt-buttons'),copy=button('Copier le prompt',()=>{if(!promptDraft.trim()){notice.textContent='Garde au moins une description visuelle.';return;}void copyPreparedPrompt(composedPrompt(),notice);}),gen=button('Générer et enregistrer',()=>{
   if(!promptDraft.trim()){notice.textContent='Garde au moins une description visuelle.';return;}
   if(promptIdea.state!=='active'){notice.textContent='Restaure cette idée pour lui ajouter une image.';return;}
   const key=localImageKey();if(!key){notice.textContent='Ajoute ta clé OpenAI dans les réglages.';$('atelierOpenAIKey')?.click();return;}
   const idea={...promptIdea};if(imageJobLocked(idea.id)){notice.textContent='Une image est déjà en cours pour cette idée.';return;}
   if(idea.image_asset&&!window.confirm('Générer une nouvelle image et remplacer automatiquement l’illustration actuelle de « '+idea.title+' » ?'))return;
   const prompt=composedPrompt(),{model,quality}=currentProfile(),reference=promptReference,raceReference=joinedRaceImage(),subjectReference=promptSubjectReference;promptDialog.close();void imageJobs.start(idea,{key,prompt,size:imageSize(idea),model,quality,reference,raceReference,subjectReference});
  },'primary');
  copy.id='lorePromptCopy';gen.id='lorePromptGenerate';if(promptIdea.state!=='active')gen.hidden=true;
  const back=button(promptIdea.category==='characters'?'← Race':'Annuler',()=>{if(promptIdea.category==='characters')choosePromptRace();else promptDialog.close();},'lore-prompt-back');
  controls.append(back,copy,gen);items.push(info,notice,controls);promptBody.replaceChildren(...items);draft.focus({preventScroll:true});
 }
 // Persistent non-modal progress, visible even outside the Lore tab.
 const jobPanel=el('aside',null,'lore-image-job-panel'),jobHeader=el('div',null,'lore-image-job-head'),jobSummary=button('Images',()=>{jobList.hidden=!jobList.hidden;jobPanel.classList.toggle('collapsed',jobList.hidden);jobSummary.setAttribute('aria-expanded',String(!jobList.hidden));},'lore-image-job-toggle'),jobList=el('div',null,'lore-image-job-list');
 jobPanel.id='loreImageJobs';jobPanel.setAttribute('aria-label','Images en arrière-plan');jobList.hidden=window.matchMedia('(max-width:480px)').matches;jobPanel.classList.toggle('collapsed',jobList.hidden);jobSummary.setAttribute('aria-expanded',String(!jobList.hidden));jobHeader.append(jobSummary);jobList.setAttribute('aria-live','polite');jobPanel.append(jobHeader,jobList);jobPanel.hidden=true;document.body.append(jobPanel);
 const detailImageJob=el('div',null,'lore-detail-image-job');detailImageJob.id='loreDetailImageJob';detailImageJob.setAttribute('role','status');detailImageJob.hidden=true;$('loreDetailStatus').after(detailImageJob);
 let imageNeedsRefresh=false,holdsPage=false;
 const beforeImageUnload=e=>{e.preventDefault();e.returnValue='';};
 const imageJobs=createLoreImageJobs({
  checkCloud:async(idea)=>{const r=await (await imageRequest('config')).json();if(!r.configured)throw Error('Cloudinary doit être connecté dans les réglages d’une idée avant de générer ou envoyer une image.');const data=await api(),latest=data.ideas.find(x=>x.id===idea.id);if(!latest||latest.state!=='active'||latest.edit_rev!==idea.edit_rev)throw Error('La fiche a été modifiée. Rouvre-la avant de réessayer.');},
  generate:generateLoreImage,
  upload:async(i,file)=>{const prepared=await prepareImage(file);return (await imageRequest(i.id+'?rev='+i.edit_rev,{method:'POST',headers:{'Content-Type':prepared.type},body:prepared})).json();},
  onChange:j=>{
   syncImageJobs();
   if(j.state==='done'&&imageJobs.jobs.get(j.id)===j){imageNeedsRefresh=true;void refreshAfterImage(j.id);}
  }
 });
 function imageJobLocked(id){const j=imageJobs.jobs.get(id);return !!(imageJobs.pending(j)||j?.blob);}
 function discardJob(j){if(j.blob&&!window.confirm('Abandonner cette image non enregistrée ? Tu peux la télécharger avant.'))return;imageJobs.dismiss(j.id);}
 function downloadJob(j){if(!j.blob)return;const url=URL.createObjectURL(j.blob),a=el('a');a.href=url;a.download='Ivalis-'+j.idea.title.replace(/[^\p{L}\p{N}-]+/gu,'-')+(j.blob.type==='image/png'?'.png':j.blob.type==='image/webp'?'.webp':j.blob.type==='image/jpeg'?'.jpg':'');a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 async function retryJob(j){
  if(imageJobs.pending(j))return;try{
   const data=await api(),latest=data.ideas.find(x=>x.id===j.id);
   if(!latest||latest.state!=='active'){j.message='Cette idée n’est plus active. Tu peux télécharger l’image.';syncImageJobs();return;}
   if(latest.edit_rev!==j.idea.edit_rev&&!window.confirm('La fiche a été modifiée depuis la création de l’image. Veux-tu enregistrer cette image sur sa version actuelle ?'+(latest.image_asset?' Cela remplacera son image actuelle.':'')))return;
   await imageJobs.retry(j.id,latest);
  }catch(e){j.message=e.message||'Impossible de vérifier l’idée.';syncImageJobs();}
 }
 function jobRow(j,compact=false){
  const row=el('div',null,'lore-image-job-row');row.dataset.jobId=j.id;row.dataset.state=j.state;
  if(!compact)row.append(el('strong',capitalizeLoreTitle(j.idea.title),'lore-image-job-name'));
  const line=el('p',null,'lore-image-job-message');imageProgress(line,j.message,imageJobs.pending(j));row.append(line);
  if(!imageJobs.pending(j)){const actions=el('div',null,'lore-image-job-actions');if(j.blob){actions.append(button('Réessayer l’envoi',()=>void retryJob(j)),button('Télécharger',()=>downloadJob(j)));}actions.append(button(j.blob?'Abandonner':'Fermer',()=>discardJob(j)));row.append(actions);}
  return row;
 }
 function syncImageJobs(){
  const all=visibleLoreImageJobs(imageJobs.jobs.values()).reverse(),active=all.filter(imageJobs.pending).length;
  jobPanel.hidden=!all.length;imageProgress(jobSummary,active?active+' image'+(active>1?'s':'')+' en cours':'Images · à vérifier',active>0);
  jobList.replaceChildren(...all.map(j=>jobRow(j)));
  const hold=imageJobs.holdsPage();if(hold!==holdsPage){holdsPage=hold;document.documentElement.dataset.loreImageWork=String(hold);if(hold)window.addEventListener('beforeunload',beforeImageUnload);else window.removeEventListener('beforeunload',beforeImageUnload);}
  syncImageJobDetail();
 }
 function syncImageJobDetail(){
  const j=selected?imageJobs.jobs.get(selected):null,show=j&&j.state!=='done';detailImageJob.hidden=!show;detailImageJob.replaceChildren(...(show?[jobRow(j,true)]:[]));
  const locked=selected&&imageJobLocked(selected);for(const b of detail.querySelectorAll('.lore-create-prompt,.lore-quick-image'))b.disabled=!!locked;
 }
 async function refreshAfterImage(id){
  if(!visible()||sending||modal.open||settingsDialog.open||reader.open||promptDialog.open||imageDialog.open||mapPreview.open||canvas?.dataset.interacting)return;
  if(detail.open&&selected!==id)return;
  await refresh(detail.open&&selected===id);
 }
 async function showLarge(i){const seq=++largeSequence;largeTitle.textContent=capitalizeLoreTitle(i.title);document.documentElement.classList.add('lore-photo-active');imageDialog.showModal();largeImage.alt='Illustration de '+i.title;largeStatus.textContent='Chargement…';largeImage.hidden=true;try{const blob=await (await imageRequest(i.id)).blob();if(!imageDialog.open||seq!==largeSequence)return;largeURL=URL.createObjectURL(blob);largeImage.src=largeURL;largeImage.hidden=false;largeStatus.textContent='';}catch(e){if(imageDialog.open&&seq===largeSequence)largeStatus.textContent=e.message;}}
 function releaseThumb(){thumbSequence++;if(thumbnailURL)URL.revokeObjectURL(thumbnailURL);thumbnailURL=null;}
 detail.addEventListener('close',releaseThumb);
 // The visible illustration is just the picture, with a large clickable target.
 function illustration(i){
  releaseThumb();if(!i.image_asset)return null;
  const seq=thumbSequence,preview=button('',()=>void showLarge(i),'lore-image-preview lore-detail-photo'),img=el('img'),info=el('span','Chargement…','lore-image-preview-label');
  img.alt='Illustration de '+i.title;img.hidden=true;preview.setAttribute('aria-label','Agrandir l’illustration');preview.title='Agrandir l’illustration';preview.append(img,info);
  void(async()=>{try{const blob=await (await imageRequest(i.id+'?size=thumb')).blob();if(seq!==thumbSequence)return;thumbnailURL=URL.createObjectURL(blob);img.src=thumbnailURL;img.hidden=false;info.hidden=true;}catch(e){if(seq===thumbSequence)info.textContent='Image indisponible · Réessayer';}})();
  return preview;
 }
 function chooseImage(i,afterPick=()=>{}){
  if(imageJobLocked(i.id))return;const picker=el('input');picker.type='file';picker.accept='image/*';picker.hidden=true;picker.onchange=()=>{const file=picker.files?.[0];picker.remove();if(file){afterPick();void imageJobs.start(i,{file});}};picker.addEventListener('cancel',()=>picker.remove(),{once:true});
  // Put the input in the active dialog so it is usable with the iOS file picker.
  (settingsDialog.open?settingsDialog:detail).append(picker);picker.click();
 }
 // Infrequent actions are kept in a separate compact settings sheet.
 const settingsDialog=el('dialog',null,'lore-idea-settings'),settingsHeader=el('header'),settingsBody=el('div',null,'lore-settings-body'),settingsClose=button('×',()=>settingsDialog.close(),'lore-detail-icon');
 settingsDialog.id='loreIdeaSettings';settingsDialog.setAttribute('aria-labelledby','loreIdeaSettingsTitle');const settingsTitle=el('h2','Réglages de l’idée');settingsTitle.id='loreIdeaSettingsTitle';settingsClose.setAttribute('aria-label','Fermer les réglages');settingsClose.autofocus=true;settingsHeader.append(settingsTitle,settingsClose);settingsDialog.append(settingsHeader,settingsBody);document.body.append(settingsDialog);
 detail.addEventListener('close',()=>{if(settingsDialog.open)settingsDialog.close();});
 settingsDialog.addEventListener('close',()=>{if(settingsDialog.open)return;settingsBody.replaceChildren();if(detail.open)$('loreDetailSettings').focus({preventScroll:true});});
 function settingsSection(label,...nodes){const section=el('section',null,'lore-settings-section');section.append(el('h3',label),...nodes);return section;}
 const archiveDialog=el('dialog',null,'lore-idea-settings lore-archive-confirm'),archiveHeader=el('header'),archiveTitle=el('h2'),archiveBody=el('div',null,'lore-settings-body');
 archiveDialog.id='loreArchiveConfirm';archiveTitle.id='loreArchiveTitle';archiveDialog.setAttribute('aria-labelledby',archiveTitle.id);archiveHeader.append(archiveTitle,button('×',()=>archiveDialog.close(),'lore-detail-icon'));archiveDialog.append(archiveHeader,archiveBody);document.body.append(archiveDialog);
 detail.addEventListener('close',()=>{if(archiveDialog.open)archiveDialog.close();});
 function confirmArchive(i,remove=false){
  if(sending||archiveDialog.open||searchDialog.open||groupDialog.open||promptDialog.open)return;const restore=!remove&&i.state==='archived',action=remove?'delete':restore?'restore':'archive',verb=remove?'Supprimer':restore?'Restaurer':'Archiver',branch=loreBranch(currentIdeas(),i.id),count=branch.length-1,direct=branch.filter(x=>x.parent_id===i.id).length,expected=loreBranchSnapshot(branch);
  if(!branch.length)return;
  archiveTitle.textContent=verb+' l’idée ?';
  const text=el('p',count?'« '+i.title+' » contient '+count+' idée'+(count===1?' liée':'s liées')+' dans sa descendance.':'Confirmer : '+verb.toLowerCase()+' « '+i.title+' » ?');
  const choose=(label,scope,description,cls)=>{const container=el('div',null,'lore-archive-option');const b=button(label,()=>{archiveDialog.close();settingsDialog.close();void changeArchive(i,action,scope,expected);},cls);container.append(b);if(description)container.append(el('small',description,'lore-byline'));return container;};
  const items=[text];
  if(remove)items.push(el('p','La suppression est définitive. Les autres groupes ne seront pas touchés.','lore-byline'));
  if(remove&&count){items.push(choose('Supprimer cette idée seule','single','Les enfants et leurs descendants restent disponibles, sans lien avec cette idée.','danger-subtle'));items.push(choose('Supprimer avec tous les enfants ('+(count+1)+')','branch','Supprime aussi tous les descendants de cette branche.','danger-subtle'));}
  else if(count){items.push(choose(verb+' cette idée seule','single',restore?'Les descendants restent archivés ; leurs liens sont conservés pour une restauration ultérieure.':direct+' lien'+(direct===1?' direct sera coupé.':'s directs seront coupés.')+' Les descendants restent actifs.'));items.push(choose(verb+' avec tous les enfants ('+(count+1)+')','branch','L’idée et tous ses descendants, liens internes conservés.','primary'));}
  else items.push(choose(verb+' l’idée','single',null,remove?'danger-subtle':'primary'));
  const cancel=button('Annuler',()=>archiveDialog.close(),'lore-archive-cancel');cancel.autofocus=remove;items.push(cancel);archiveBody.replaceChildren(...items);archiveDialog.showModal();
 }
 async function changeArchive(i,action,scope,expected){
  if(sending)return;busy(true);message('');$('loreDetailStatus').textContent='';
  try{const r=await api('/'+i.id,'PATCH',{action,scope,expected,rev:i.edit_rev});detail.close();if(action==='restore'){spotlightId=spotlightIds=null;archived=false;category=loreGroup(i.category);if(worldTypes.includes(i.category))enabledTypes.add(i.category);canvas=null;focusNext=i.id;}
   await refresh(true);const count=r.count??1;message(action==='delete'?(count===1?'Idée supprimée.':count+' idées supprimées.'):count===1?(action==='archive'?'Idée archivée.':'Idée restaurée dans le Lore.'):(count+' idées '+(action==='archive'?'archivées.':'restaurées dans le Lore.')));}
  catch(e){await refresh(true);const error=e.message||(action==='delete'?'Impossible de supprimer cette idée.':'Impossible de modifier les archives.');message(error,true);$('loreDetailStatus').textContent=error;}finally{busy(false);}
 }
 function openSettings(i){
  if(sending||!detail.open||settingsDialog.open)return;
  const sections=[];
  if(i.state==='active'){
   const spacing=button('↔ Plus d’espace',()=>{settingsDialog.close();void toggleSpacing(i);},'lore-space-toggle lore-detail-space');spacing.classList.toggle('active',i.space_extra===true);spacing.setAttribute('aria-pressed',String(i.space_extra===true));
   const organisation=[spacing];
   if(!isLoreNucleus(i)){const linkBox=el('div',null,'lore-link-existing'),choices=el('select');choices.setAttribute('aria-label','Idée parente');const empty=el('option','Aucun parent');empty.value='';choices.append(empty);
    for(const p of parentCandidates(i,currentIdeas(),layout)){const option=el('option',capitalizeLoreTitle(p.title));option.value=p.id;choices.append(option);}choices.value=i.parent_id??'';const initial=choices.value;
    const link=button(i.parent_id?'Changer':'Relier',()=>{settingsDialog.close();void mutate(i,'reparent',undefined,choices.value||null);});link.disabled=true;choices.onchange=()=>{link.disabled=choices.value===initial;};linkBox.append(choices,link);
    organisation.push(el('small','Parent unique · du plus proche au plus éloigné','lore-byline'),linkBox);
   }
   sections.push(settingsSection('Organisation',...organisation));
   const media=el('div',null,'lore-settings-buttons');const add=button(i.image_asset?'Remplacer l’image':'Ajouter une image',()=>chooseImage(i,()=>settingsDialog.close()),'lore-image-add');add.disabled=imageJobLocked(i.id);media.append(add);
   if(i.image_asset){const remove=button('Supprimer l’image',()=>{settingsDialog.close();void removeImage(i);},'danger-subtle');remove.disabled=imageJobLocked(i.id);media.append(remove);}
   const mediaNodes=[media];if(model.author==='Nico')mediaNodes.push(button('Connexion Cloudinary',async()=>{if(sending)return;settingsDialog.close();busy(true);try{if(await connectCloudinary())$('loreDetailStatus').textContent='Cloudinary connecté.';}finally{busy(false);}},'lore-image-settings'));
   if(i.image_cleanup)mediaNodes.push(el('small','Ancienne image en attente de suppression sur Cloudinary.','lore-byline'),button('Réessayer le nettoyage',()=>{settingsDialog.close();void retryImageCleanup(i);},'lore-image-settings'));
   sections.push(settingsSection('Image',...mediaNodes));
  }else if(i.image_cleanup)sections.push(settingsSection('Image',el('small','Ancienne image en attente de suppression sur Cloudinary.','lore-byline'),button('Réessayer le nettoyage',()=>{settingsDialog.close();void retryImageCleanup(i);},'lore-image-settings')));
  const actions=el('div',null,'lore-settings-buttons');actions.append(button(i.state==='archived'?'Restaurer':'Archiver',()=>{settingsDialog.close();confirmArchive(i);}),button('Supprimer l’idée',()=>{settingsDialog.close();confirmArchive(i,true);},'danger-subtle'));
  sections.push(settingsSection('Gestion de l’idée',actions));settingsBody.replaceChildren(...sections);settingsDialog.showModal();
 }
 async function retryImageCleanup(i){if(sending)return;busy(true);$('loreDetailStatus').textContent='Nettoyage Cloudinary…';try{const result=await (await imageRequest(i.id+'?cleanup=1',{method:'POST'})).json();await refresh(true);$('loreDetailStatus').textContent=result.cloudDeleted?'Ancien fichier supprimé.':'Cloudinary n’a pas encore confirmé la suppression. Réessaie plus tard.';}catch(e){$('loreDetailStatus').textContent=e.message;}finally{busy(false);}}
 const cleanupAttempts=new Map();let cleaning=false;
 async function checkImageCleanup(data){if(cleaning||sending||detail.open||modal.open||!visible())return;const pending=data.ideas.find(i=>i.image_cleanup&&Date.now()-(cleanupAttempts.get(i.id)||0)>60000);if(!pending)return;cleaning=true;cleanupAttempts.set(pending.id,Date.now());try{const result=await (await imageRequest(pending.id+'?cleanup=1',{method:'POST'})).json();if(result.cloudDeleted)await refresh();}catch{}finally{cleaning=false;}}
 async function prepareImage(file){
  if(file.size>35*1024*1024)throw Error('Choisis une image de moins de 35 Mo.');
  if(['image/jpeg','image/png','image/webp'].includes(file.type)&&file.size<=8*1024*1024)return file;
  let source,url;try{try{source=await createImageBitmap(file);}catch{url=URL.createObjectURL(file);source=new Image();source.src=url;await source.decode();}const w=source.width||source.naturalWidth,h=source.height||source.naturalHeight,ratio=Math.min(1,2400/Math.max(w,h)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.88));if(!blob||blob.size>8*1024*1024)throw Error();return blob;}catch{throw Error('Image non compatible. Essaie un JPEG, PNG ou WebP de moins de 8 Mo.');}finally{source?.close?.();if(url)URL.revokeObjectURL(url);}
 }
 async function connectCloudinary(){configForm.reset();configStatus.textContent='';configDialog.returnValue='';configDialog.showModal();const result=await new Promise(resolve=>{configDialog.addEventListener('close',()=>resolve(configDialog.returnValue==='connected'),{once:true});configForm.onsubmit=async e=>{e.preventDefault();configSave.disabled=true;configStatus.textContent='Vérification de la connexion…';const data=Object.fromEntries(new FormData(configForm));try{await imageRequest('config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});configDialog.close('connected');}catch(e){configStatus.textContent=e.message;}finally{configSave.disabled=false;}};});configDialog.returnValue='';return result;}
 async function removeImage(i){
  if(sending||imageJobLocked(i.id)||!window.confirm('Supprimer définitivement cette illustration de l’Atelier et de Cloudinary ?'))return;
  busy(true);$('loreDetailStatus').textContent='Suppression de l’image…';
  try{const result=await (await imageRequest(i.id+'?rev='+i.edit_rev+'&asset='+encodeURIComponent(i.image_asset),{method:'DELETE'})).json();await refresh(true);$('loreDetailStatus').textContent=result.cloudDeleted?'Illustration supprimée.':'Image retirée de l’idée ; Cloudinary n’a pas confirmé la suppression du fichier.';}
  catch(e){await refresh(true);$('loreDetailStatus').textContent=e.message||'Impossible de supprimer l’image.';}
  finally{busy(false);}
 }
 const currentIdeas=()=>model?.ideas??[];
 const sectionLabel=k=>loreTypeLabel[k]??'';
 const subset=k=>currentIdeas().filter(i=>loreGroup(i.category)===k&&i.state===(archived?'archived':'active'));
 async function api(path='',method='GET',body){const options={method,cache:'no-store',signal:AbortSignal.timeout(12000)};if(body){options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(body);}const res=await fetch('/api/lore'+path,options),data=await res.json().catch(()=>null);if(!res.ok||!data)throw Error(data?.error||'Carnet Lore indisponible. Réessaie.');return data;}
 function message(text,retryFetch=false){status.textContent=text;retry.hidden=!retryFetch;}
 function score(i){const n=el('span',displayedLoreScore(i)+' / 5','lore-score');n.setAttribute('aria-label','Moyenne arrondie : '+n.textContent);return n;}
 function decorate(n,i){n.dataset.tone=tone(i);const awaiting=isLoreAwaitingVote(i);if(awaiting)n.classList.add('lore-awaiting');n.classList.toggle('lore-unread-idea',i.unread_idea===true);const place=i.is_place===true;n.classList.toggle('lore-place',place);const shape=loreTileDimensions(i.category).shape;
   if(shape==='hexagon'){const outline=svg('svg');outline.classList.add('lore-hexagon-outline');outline.setAttribute('viewBox','0 0 224 180');outline.setAttribute('aria-hidden','true');outline.setAttribute('focusable','false');const poly=svg('polygon');poly.setAttribute('points','56,2 168,2 222,90 168,178 56,178 2,90');outline.append(poly);n.append(outline);}
   else if(place){const outline=svg('svg');outline.classList.add('lore-outline');outline.setAttribute('aria-hidden','true');outline.setAttribute('focusable','false');if(shape==='circle'){outline.setAttribute('viewBox','0 0 176 176');const c=svg('circle');c.setAttribute('cx','88');c.setAttribute('cy','88');c.setAttribute('r','86');outline.append(c);}else outline.append(svg('rect'));n.append(outline);}}
 function changeCategory(k){cameraSequence++;openGroups.clear();hideMapPreview();if(fullscreen)setFullscreen(false,false);mapAspect=null;category=k;selected=null;spotlightId=spotlightIds=null;view={x:0,y:0,s:1};canvas=null;render(true);canvas?.scrollIntoView({block:'nearest'});}
 function drawView(){if(!stage)return;hideMapPreview();stage.style.setProperty('--lore-chat-scale',String(Math.max(.7,Math.min(2.2,.45/view.s))));stage.style.setProperty('--lore-photo-scale',String(Math.max(.5,Math.min(1.35,.80/view.s))));stage.style.setProperty('--lore-photo-scale-shape',String(Math.max(.5,Math.min(1.2,.80/view.s))));stage.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.s})`;stage.classList.toggle('lore-far',view.s<.3);scheduleWashDraw();const v=$('loreZoomValue');if(v)v.textContent=Math.round(view.s*100)+' %';}
 function zoomAt(s,x,y){cameraSequence++;const next=Math.max(.008,Math.min(3,s));view.x=x-(x-view.x)*next/view.s;view.y=y-(y-view.y)*next/view.s;view.s=next;drawView();}
 function zoomCenter(f){if(canvas)zoomAt(view.s*f,canvas.clientWidth/2,canvas.clientHeight/2);}
 function fit(animate=false){if(!canvas||!layout)return;
  // What is really drawn, tiles and their halo: with most groups closed, the
  // layout itself is mostly empty on one side of IVALIS.
  const parts=[...layout.boxes.map(b=>({x:b.x+tileWidth*(1-b.scale)/2,y:b.y+tileHeight*(1-b.scale)/2,w:tileWidth*b.scale,h:tileHeight*b.scale})),...washGroups.map(g=>g.bounds)];
  // Nothing on the map: its message takes the window itself, not the last camera.
  if(!parts.length){cameraSequence++;stage.style.width=stage.style.height='100%';view={x:0,y:0,s:1};drawView();return;}
  frame({left:Math.min(...parts.map(b=>b.x)),top:Math.min(...parts.map(b=>b.y)),right:Math.max(...parts.map(b=>b.x+b.w)),bottom:Math.max(...parts.map(b=>b.y+b.h))},animate);
 }
 function frame({left,top,right,bottom},animate,most=1){
  // The triangles cover the bottom of the window: frame above them.
  const covered=dock.hidden?0:fullscreen?canvas.getBoundingClientRect().bottom-dock.getBoundingClientRect().top:dock.offsetHeight,w=canvas.clientWidth,h=canvas.clientHeight-covered;if(!w||h<=0)return;
  const s=Math.max(.008,Math.min(most,(w-28)/Math.max(1,right-left),(h-28)/Math.max(1,bottom-top))),target={s,x:w/2-(left+right)/2*s,y:h/2-(top+bottom)/2*s},seq=++cameraSequence;
  if(!animate||motionReduced()){view=target;drawView();return;}
  const start={...view},startTime=performance.now();function step(now){if(seq!==cameraSequence)return;const t=Math.min(1,(now-startTime)/320),ease=1-Math.pow(1-t,3);view={x:start.x+(target.x-start.x)*ease,y:start.y+(target.y-start.y)*ease,s:start.s+(target.s-start.s)*ease};drawView();if(t<1)requestAnimationFrame(step);}requestAnimationFrame(step);
 }
 function motionReduced(){return window.matchMedia('(prefers-reduced-motion: reduce)').matches;}

 function renderBreadcrumb(){const nav=$('loreBranchBreadcrumb');if(!nav)return;const root=button(sectionLabel(category),clearSpotlight,'lore-crumb-root');root.title='Revenir à toute la carte';const pieces=[root];const path=spotlightId?loreAncestry(subset(category),spotlightId):[];
  if(!path.length)pieces.push(el('span','›','lore-crumb-separator'),el('span','Toutes les idées','lore-crumb-current'));
  else for(const i of path){pieces.push(el('span','›','lore-crumb-separator'));if(i.id===spotlightId){const now=el('span',capitalizeLoreTitle(i.title),'lore-crumb-current');now.setAttribute('aria-current','location');pieces.push(now);}else pieces.push(button(capitalizeLoreTitle(i.title),()=>highlightBranch(i.id),'lore-crumb-link'));}
  nav.replaceChildren(...pieces);nav.scrollLeft=nav.scrollWidth;
 }
 // The selected idea and every descendant stay lit. Other nodes remain
 // visible and interactive at 32% brightness; type filters work independently.
 function clearSpotlight(){if(!spotlightId)return;spotlightId=spotlightIds=null;applyTypeFilters();}
 document.addEventListener('click',e=>{if(spotlightId&&visible()&&!e.composedPath().includes(tree)&&!e.target.closest('dialog')&&!e.composedPath().includes(jobPanel))clearSpotlight();});
 function highlightBranch(id){spotlightId=id;applyTypeFilters();}
 function selectTile(id){if(spotlightId===id){openDetail(id);return;}highlightBranch(id);}
 // The place filter is a lighting filter, not a layout/category filter.
 function dimAmount(id){if(placeIds&&!placeIds.has(id)||attentionIds&&!attentionIds.has(id))return .18;if(searchIds)return searchIds.has(id)?1:.32;if(placeIds||attentionIds)return 1;return spotlightIds&&!spotlightIds.has(id) ? .32 : 1;}
 function setMapDim(n,amount){n.classList.toggle('lore-spotlight-dim',amount===.32);n.classList.toggle('lore-place-filter-dim',amount===.18);}
 function ideaVisible(id,type){return category!=='world'||enabledTypes.has(type)&&!hiddenTypeBranches.has(id);}

 // In full screen the triangles stand right above the bar of filters, whatever its height.
 function placeDock(){tree.style.setProperty('--lore-controls',(tree.querySelector('.lore-map-navigation')?.offsetHeight??0)+'px');}
 window.addEventListener('resize',placeDock);
 function syncFullscreen(){
   tree.classList.toggle('lore-fullscreen',fullscreen);document.documentElement.classList.toggle('lore-fullscreen-active',fullscreen);
   // iPadOS desktop-class Safari can report hover/fine despite touchscreen use.
   const nav=globalThis.navigator,ipad=/iPad/i.test(nav.userAgent??'')||(nav.platform==='MacIntel'&&nav.maxTouchPoints>1);
   const touchOnly=globalThis.matchMedia?.('(any-hover:none) and (any-pointer:coarse)').matches;
   tree.classList.toggle('lore-bottom-controls',fullscreen&&(ipad||touchOnly));placeDock();
   if(fullscreen){tree.setAttribute('role','dialog');tree.setAttribute('aria-modal','true');tree.setAttribute('aria-label','Carte du Lore en plein écran');}
   else{tree.removeAttribute('role');tree.removeAttribute('aria-modal');tree.removeAttribute('aria-label');}
 }
 function setFullscreen(on,restoreFocus=true){
   if(on===fullscreen||on&&(!canvas||!category))return;cameraSequence++;
   const before=canvas?{w:canvas.clientWidth,h:canvas.clientHeight}:null;
   fullscreen=on;syncFullscreen();
   if(layout&&!layout.boxes.length)fit();
   else if(before&&canvas&&layout&&canvas.clientWidth&&canvas.clientHeight){view=resizeLoreViewport(view,before,{w:canvas.clientWidth,h:canvas.clientHeight},layout);drawView();}
   if(restoreFocus)(on?$('loreFullscreenExit'):$('loreFullscreenEnter'))?.focus({preventScroll:true});
 }
 document.addEventListener('keydown',e=>{
   if(!fullscreen||rateDialog.open||detail.open||modal.open||imageDialog.open||configDialog.open||mapPreview.open||reader.open||settingsDialog.open||archiveDialog.open||searchDialog.open||groupDialog.open||promptDialog.open)return;
   if(e.key==='Escape'){e.preventDefault();setFullscreen(false);return;}
   if(e.key==='Tab'){const nodes=[...tree.querySelectorAll('button:not(:disabled),[tabindex="0"]'),...jobPanel.querySelectorAll('button:not(:disabled)')].filter(n=>n.tabIndex>=0&&n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');if(!nodes.length)return;const first=nodes[0],last=nodes.at(-1),active=document.activeElement;if(!nodes.includes(active)||e.shiftKey&&active===first||!e.shiftKey&&active===last){e.preventDefault();(e.shiftKey?last:first).focus({preventScroll:true});}}
 });
 function frameIdeas(ids,most=1){
  const boxes=layout.boxes.filter(b=>ids.has(b.idea.id));if(!boxes.length)return;
  const half=b=>({x:tileWidth*(b.scale??1)/2+70,y:tileHeight*(b.scale??1)/2+70}),mid=b=>({x:b.x+tileWidth/2,y:b.y+tileHeight/2});
  frame({left:Math.min(...boxes.map(b=>mid(b).x-half(b).x)),right:Math.max(...boxes.map(b=>mid(b).x+half(b).x)),top:Math.min(...boxes.map(b=>mid(b).y-half(b).y)),bottom:Math.max(...boxes.map(b=>mid(b).y+half(b).y))},true,most);
 }
 const groupName=g=>model.groups?.[g.id]??capitalizeLoreTitle(currentIdeas().find(i=>i.id===g.id)?.title);
 const groupColor=(g,l=g.light)=>'hsl('+g.hue+' 62% '+l+'%)';
 // Redraw with a group opened or closed, IVALIS staying at the same place on
 // screen while the camera moves to the result.
 function regroup(change){
  const spot=()=>{const b=layout?.boxes.find(b=>isLoreNucleus(b.idea));return b&&{x:b.x+tileWidth/2,y:b.y+tileHeight/2};},before=spot();
  change();spotlightId=spotlightIds=null;render();const after=spot();
  if(before&&after){view.x+=(before.x-after.x)*view.s;view.y+=(before.y-after.y)*view.s;drawView();}
 }
 function showGroup(g){
  const node=[...dock.children].find(n=>n.dataset.group===g.id);if(node)node.classList.add('lore-group-loading');
  // Two frames, so the loading ring is painted before the ideas are built.
  requestAnimationFrame(()=>requestAnimationFrame(()=>{if(!stage||!category||!closedGroups.has(g.id))return;regroup(()=>openGroups.add(g.id));frameIdeas(new Set(g.ids));}));
 }
 function closeGroup(g){regroup(()=>openGroups.delete(g.id));fit(true);}
 function goToIdea(id){
  const i=currentIdeas().find(x=>x.id===id),g=groupOf.get(id);if(!i)return;
  if(!ideaVisible(id,i.category))for(const type of worldTypes)enabledTypes.add(type);
  searchQuery='';if(g&&closedGroups.has(g.id))regroup(()=>openGroups.add(g.id));
  highlightBranch(id);frameIdeas(new Set([id]),.9);
 }
 // The first opening of a group proposes a name; a long press changes it.
 const groupDialog=el('dialog',null,'lore-group-dialog'),groupForm=el('form'),groupTitle=el('h2'),groupInput=el('input'),groupError=el('p',null,'lore-error'),groupLater=button('Plus tard',()=>groupDialog.close()),groupSave=el('button','Enregistrer','primary');
 {const label=el('label','Nom du groupe'),actions=el('div',null,'actions');groupDialog.id='loreGroupDialog';groupTitle.id='loreGroupTitle';groupDialog.setAttribute('aria-labelledby',groupTitle.id);groupInput.maxLength=60;groupInput.required=true;groupInput.autocomplete='off';groupInput.enterKeyHint='done';groupError.setAttribute('role','alert');groupSave.type='submit';label.append(groupInput);actions.append(groupLater,groupSave);groupForm.append(groupTitle,label,groupError,actions);groupDialog.append(groupForm);document.body.append(groupDialog);}
 let naming=null;
 function askGroupName(g,first=false){
  if(!model.groups){message('Les noms de groupes attendent la mise à jour des règles Firebase.');return;}
  naming={g,first};groupTitle.textContent=first?'Nommer ce groupe ?':'Renommer le groupe';groupLater.textContent=first?'Plus tard':'Annuler';groupInput.value=groupName(g);groupError.hidden=true;groupDialog.showModal();groupInput.focus();groupInput.select();
 }
 groupForm.addEventListener('submit',async e=>{
  e.preventDefault();const target=naming;if(!target||groupSave.disabled)return;groupSave.disabled=true;groupError.hidden=true;
  try{const {name}=await api('-groups/'+target.g.id,'PUT',{name:groupInput.value});model.groups[target.g.id]=name;groupDialog.close();}
  catch(error){groupError.textContent=error.message||'Impossible d’enregistrer ce nom.';groupError.hidden=false;}
  finally{groupSave.disabled=false;}
 });
 groupDialog.addEventListener('close',()=>{const target=naming;naming=null;if(!target||!stage||!category)return;if(target.first)showGroup(target.g);else render();});
 const askedNames=(()=>{try{return new Set(JSON.parse(localStorage.getItem('ivalis-lore-groups-asked'))??[]);}catch{return new Set();}})();
 function openGroup(g){
  if(!model.groups||model.groups[g.id]||askedNames.has(g.id)){showGroup(g);return;}
  askedNames.add(g.id);try{localStorage.setItem('ivalis-lore-groups-asked',JSON.stringify([...askedNames]));}catch{}
  askGroupName(g,true);
 }
 // Closed groups stand side by side at the bottom of the map window. Swiping
 // the row scrolls it, without moving the map behind.
 const dock=el('div',null,'lore-group-dock');dock.setAttribute('role','group');dock.setAttribute('aria-label','Groupes fermés');dock.hidden=true;
 for(const type of ['touchstart','touchmove','touchend','touchcancel','pointerdown','wheel'])dock.addEventListener(type,e=>e.stopPropagation(),{passive:true});
 {let timer=0,from=null,fired=false;const stop=()=>{clearTimeout(timer);from=null;};
  dock.addEventListener('pointerdown',e=>{stop();fired=false;const g=closedGroups.get(e.target.closest('[data-group]')?.dataset.group);if(!g||e.button)return;from=e;timer=setTimeout(()=>{fired=true;askGroupName(g);},550);});
  dock.addEventListener('pointermove',e=>{if(from&&Math.hypot(e.clientX-from.clientX,e.clientY-from.clientY)>8)stop();});
  for(const type of ['pointerup','pointercancel','scroll'])dock.addEventListener(type,stop);
  dock.addEventListener('contextmenu',e=>e.preventDefault());
  dock.addEventListener('click',e=>{if(fired){fired=false;e.stopImmediatePropagation();e.preventDefault();}},true);
  dock.addEventListener('wheel',e=>{if(!e.deltaX)dock.scrollLeft+=e.deltaY;},{passive:true});}
 function groupTile(g){
  const n=button(null,()=>openGroup(g),'lore-group'),name=groupName(g);n.dataset.group=g.id;
  n.style.setProperty('--hue',g.hue);n.style.setProperty('--light',g.light+'%');
  const shape=svg('svg');shape.setAttribute('viewBox','0 0 160 132');shape.setAttribute('aria-hidden','true');shape.setAttribute('focusable','false');
  // A cut stone: rounded body, lit left side, shaded right side, fine inner edge.
  for(const [cls,d] of [['body','M80 12 L150 122 L10 122 Z'],['lit','M80 12 L80 90 L10 122 Z'],['shade','M80 12 L150 122 L80 90 Z'],['base','M80 90 L150 122 L10 122 Z'],['edge','M80 26 L137 115.5 L23 115.5 Z'],['spark','M80 17 L80 50 L58 48 Z']]){const path=svg('path');path.setAttribute('d',d);path.classList.add('lore-group-'+cls);shape.append(path);}
  n.append(shape,el('strong',name,'lore-group-name'),el('span',null,'lore-group-count'),el('span',null,'lore-group-alert'));
  n.classList.toggle('lore-group-long',name.length>16);n.title=name;n.setAttribute('aria-description','Appui : ouvrir le groupe. Appui long : changer son nom.');return n;
 }
 function syncGroupTile(n){
  const g=closedGroups.get(n.dataset.group),byId=new Map(currentIdeas().map(i=>[i.id,i])),seen=g.ids.map(id=>byId.get(id)).filter(i=>i&&ideaVisible(i.id,i.category)),todo=seen.filter(needsLoreAttention).length;
  n.hidden=!seen.length;if(!seen.length)return;setMapDim(n,Math.max(...seen.map(i=>dimAmount(i.id))));
  const hits=searchIds?seen.filter(i=>searchIds.has(i.id)).length:null,count=hits===null?seen.length+' idée'+(seen.length===1?'':'s'):hits+' sur '+seen.length;
  n.querySelector('.lore-group-count').textContent=count;const alert=n.querySelector('.lore-group-alert');alert.textContent=String(todo);alert.hidden=!todo;
  n.setAttribute('aria-label','Groupe fermé : '+groupName(g)+', '+count+(todo?', '+todo+' à traiter':''));
 }
 // The open group keeps a small tab in its colour: tap to close, hold to rename.
 function groupChip(box){
  const g=openGroups.has(box.idea.id)&&groups.find(g=>g.id===box.idea.id);if(!g)return null;
  const b=button(null,()=>closeGroup(g),'lore-group-chip'),geom=loreTileDimensions(box.idea.category);b.dataset.group=g.id;b.dataset.type=box.idea.category;
  b.style.left=(box.x+tileWidth/2)+'px';b.style.top=(box.y+tileHeight/2-geom.h/2*(box.scale??1))+'px';b.style.setProperty('--group',groupColor(g));b.append(el('span','▲'),el('span',groupName(g)));
  b.setAttribute('aria-label','Fermer le groupe '+groupName(g));b.title='Fermer le groupe';return b;
 }
 function bindPan(surface){
   let mouse=null,moved=false,blockedUntil=0,gestureScale=1,touchPrevious=null,touchMoved=false,tapTarget=null;
   const touchIds=new Set();
   let held=0;const release=()=>clearTimeout(held);
   const hold=(target,fired)=>{release();const g=groups.find(g=>g.id===target?.closest?.('[data-group]')?.dataset.group);if(g)held=setTimeout(()=>{fired();askGroupName(g);},550);};
   const coords=e=>{const r=surface.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
   const snapshot=list=>{const p=Array.from(list).filter(t=>touchIds.has(t.identifier)).slice(0,2).map(coords);return p.length===2?{x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2,d:Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y),count:2}:p.length?{...p[0],count:1}:null;};
   // Do not mix touch pointer-capture and native touch events: in Safari the
   // implicit capture can be lost when a second finger lands on a tile.
   // Non-passive TouchEvents keep each pinch continuous until both fingers lift.
   surface.addEventListener('touchstart',e=>{cameraSequence++;e.preventDefault();if(!touchIds.size){touchMoved=false;tapTarget=e.target.closest('button:not(:disabled)');if(tapTarget&&!surface.contains(tapTarget))tapTarget=null;}for(const t of e.changedTouches){if(touchIds.size<2)touchIds.add(t.identifier);}touchPrevious=snapshot(e.touches);if(touchIds.size>1){touchMoved=true;release();}else hold(tapTarget,()=>{touchMoved=true;tapTarget=null;});surface.dataset.interacting='true';},{passive:false});
   surface.addEventListener('touchmove',e=>{if(!touchIds.size)return;e.preventDefault();const n=snapshot(e.touches),p=touchPrevious;if(!n||!p||n.count!==p.count){touchPrevious=n;return;}if(!touchMoved&&Math.hypot(n.x-p.x,n.y-p.y)<5)return;touchMoved=true;release();surface.classList.add('dragging');view.x+=n.x-p.x;view.y+=n.y-p.y;if(n.d>0&&p.d>0)zoomAt(view.s*n.d/p.d,n.x,n.y);else drawView();touchPrevious=n;},{passive:false});
   const endTouch=e=>{if(!touchIds.size)return;release();e.preventDefault();for(const t of e.changedTouches)touchIds.delete(t.identifier);touchPrevious=snapshot(e.touches);if(touchIds.size)return;surface.classList.remove('dragging');delete surface.dataset.interacting;const target=tapTarget;tapTarget=null;blockedUntil=performance.now()+350;if(e.type==='touchend'&&!touchMoved){if(target?.isConnected)target.click();else if(!target)clearSpotlight();}};
   surface.addEventListener('touchend',endTouch,{passive:false});surface.addEventListener('touchcancel',endTouch,{passive:false});
   surface.addEventListener('gesturestart',e=>{e.preventDefault();gestureScale=view.s;},{passive:false});surface.addEventListener('gesturechange',e=>{e.preventDefault();if(!touchIds.size){const r=surface.getBoundingClientRect();zoomAt(gestureScale*e.scale,(e.clientX??r.left+r.width/2)-r.left,(e.clientY??r.top+r.height/2)-r.top);}},{passive:false});surface.addEventListener('gestureend',e=>e.preventDefault(),{passive:false});
   surface.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'||e.button!==0)return;cameraSequence++;moved=false;blockedUntil=0;mouse={...coords(e),id:e.pointerId};hold(e.target,()=>{mouse=null;delete surface.dataset.interacting;blockedUntil=performance.now()+300;});surface.dataset.interacting='true';});
   surface.addEventListener('pointermove',e=>{if(!mouse||e.pointerId!==mouse.id)return;const p=coords(e);if(!moved&&Math.hypot(p.x-mouse.x,p.y-mouse.y)<5)return;moved=true;release();surface.classList.add('dragging');if(!surface.hasPointerCapture(e.pointerId))try{surface.setPointerCapture(e.pointerId);}catch{}view.x+=p.x-mouse.x;view.y+=p.y-mouse.y;mouse={...p,id:e.pointerId};drawView();});
   const end=e=>{if(!mouse||e.pointerId!==mouse.id)return;release();if(e.type==='lostpointercapture'&&e.target!==surface)return;mouse=null;delete surface.dataset.interacting;if(moved)blockedUntil=performance.now()+300;surface.classList.remove('dragging');};
   surface.addEventListener('pointerup',end);surface.addEventListener('pointercancel',end);surface.addEventListener('lostpointercapture',end);surface.addEventListener('pointerleave',e=>{if(mouse&&!moved)end(e);});
   surface.addEventListener('click',e=>{if(e.detail!==0&&performance.now()<blockedUntil){e.stopImmediatePropagation();e.preventDefault();}},true);
   surface.addEventListener('click',e=>{if(!e.target.closest('button'))clearSpotlight();});
   surface.addEventListener('wheel',e=>{e.preventDefault();const p=coords(e);zoomAt(view.s*Math.exp(-e.deltaY*(e.deltaMode===1?.035:e.deltaMode===2?.35:.0015)),p.x,p.y);},{passive:false});
   surface.addEventListener('keydown',e=>{if(e.target!==surface)return;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){cameraSequence++;e.preventDefault();view.x+=(e.key==='ArrowLeft'?60:e.key==='ArrowRight'?-60:0);view.y+=(e.key==='ArrowUp'?60:e.key==='ArrowDown'?-60:0);drawView();}});
 }
 function tile(box){const i=box.idea,n=button(null,()=>selectTile(i.id),'lore-card lore-tile');n.dataset.idea=i.id;n.dataset.type=i.category;n.classList.toggle('lore-with-photo',!!i.image_asset);const geom=loreTileDimensions(i.category);n.style.left=(box.x+(tileWidth-geom.w)/2)+'px';n.style.top=(box.y+(tileHeight-geom.h)/2)+'px';n.style.width=geom.w+'px';n.style.height=geom.h+'px';n.style.scale=String(box.scale??1);n.setAttribute('aria-label',`${capitalizeLoreTitle(i.title)}, ${i.vote_count?displayedLoreScore(i)+' sur 5':'sans note'}${i.is_place?', lieu':''}${isLoreAwaitingVote(i)?', à noter':''}${i.unread_idea?', non lue':''}${i.unread_comment?', nouveau commentaire':''}`);n.setAttribute('aria-description','Premier appui : mettre en lumière la branche. Deuxième appui : ouvrir l’idée.');decorate(n,i);const top=el('span',null,'lore-tile-top');top.append(el('span',i.author,'lore-byline'),score(i));n.append(top,el('strong',capitalizeLoreTitle(i.title),'lore-tile-title'),el('span',tileStatus(i),'lore-vote-count'));return n;}
 function chatBadge(box){const i=box.idea;if(!i.unread_comment)return null;const geom=loreTileDimensions(i.category),b=button(null,()=>openDetail(i.id),'lore-chat-badge');b.dataset.type=i.category;b.dataset.commentIdea=i.id;b.style.left=(box.x+tileWidth/2)+'px';b.style.top=(box.y+tileHeight/2+geom.h/2*(box.scale??1))+'px';b.setAttribute('aria-label','Nouvelle discussion : '+i.title);b.title='Lire les nouveaux messages';for(let j=0;j<3;j++){const dot=el('span');dot.setAttribute('aria-hidden','true');b.append(dot);}return b;}
 function photoBadge(box){const i=box.idea;if(!i.image_asset)return null;const geom=loreTileDimensions(i.category),b=button(null,()=>void showMapPreview(i,b),'lore-photo-badge');b.dataset.type=i.category;b.dataset.photoIdea=i.id;const dx=geom.shape==='rect'?geom.w/2-27:0,dy=geom.shape==='circle'?geom.h/2-31:geom.shape==='hexagon'?geom.h/2-48:geom.h/2-27;b.style.left=(box.x+tileWidth/2+dx*(box.scale??1))+'px';b.style.top=(box.y+tileHeight/2+dy*(box.scale??1))+'px';b.setAttribute('aria-label','Aperçu photo : '+i.title);b.setAttribute('aria-expanded','false');b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-controls',mapPreview.id);b.title='Voir l’illustration';const icon=svg('svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');const frame=svg('rect');for(const [k,v] of Object.entries({x:3,y:4,width:18,height:16,rx:2}))frame.setAttribute(k,v);const sun=svg('circle');sun.setAttribute('cx','9');sun.setAttribute('cy','9');sun.setAttribute('r','2');const peak=svg('path');peak.setAttribute('d','M4 17l5-5 4 4 3-3 4 4');icon.append(frame,sun,peak);b.append(icon);
  return b;
 }
 // Draw the effect in screen space, independent of SVG gradient animation
 // support. The map itself, its layout and clickable cards stay unchanged.
 let flowWires=[];
 function startFlow(surface,layer){
  const ctx=layer.getContext('2d');if(!ctx)return;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');let last=-Infinity,previousW=0,previousH=0,previousDpr=0;
  function tick(now){
   if(!surface.isConnected||canvas!==surface)return;
   requestAnimationFrame(tick);
   if(!visible()||now-last<14)return;last=now;
   const w=surface.clientWidth,h=surface.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);if(!w||!h)return;
   if(w!==previousW||h!==previousH||dpr!==previousDpr){layer.width=Math.ceil(w*dpr);layer.height=Math.ceil(h*dpr);previousW=w;previousH=h;previousDpr=dpr;scheduleWashDraw();}
   ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.lineCap='round';
   for(const wire of flowWires){
    const alpha=flowAlpha(wire,now);if(alpha<=.001)continue;
    const x=view.x+wire.x*view.s,y=view.y+wire.y*view.s,ex=view.x+wire.ex*view.s,ey=view.y+wire.ey*view.s;
    if(Math.max(x,ex)<-8||Math.min(x,ex)>w+8||Math.max(y,ey)<-8||Math.min(y,ey)>h+8)continue;
    const length=Math.hypot(wire.ex-wire.x,wire.ey-wire.y),phase=reduced.matches?.47:((now-wire.begin+wire.duration*100000)%wire.duration)/wire.duration;
    const seg=loreCurrentSegment(length,phase);if(!seg)continue;
    const ux=(ex-x)/length,uy=(ey-y)/length;
    const g=ctx.createLinearGradient(x+ux*seg.tail,y+uy*seg.tail,x+ux*seg.head,y+uy*seg.head);
    g.addColorStop(0,'rgba(128,92,255,0)');g.addColorStop(.24,'rgba(155,119,255,.25)');g.addColorStop(.60,'rgba(185,155,255,.78)');g.addColorStop(.82,'rgba(255,244,255,1)');g.addColorStop(1,'rgba(222,204,255,0)');
    ctx.beginPath();ctx.moveTo(x+ux*seg.start,y+uy*seg.start);ctx.lineTo(x+ux*seg.end,y+uy*seg.end);ctx.strokeStyle=g;
    ctx.globalAlpha=.30*alpha;ctx.lineWidth=13.8*view.s;ctx.stroke();ctx.globalAlpha=alpha;ctx.lineWidth=4.8*view.s;ctx.stroke();
   }
   ctx.globalAlpha=1;
  }
  requestAnimationFrame(tick);
 }
 function flowWire(from,to,path){
  const [x,y,ex,ey]=path.match(/[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi).map(Number),{duration,begin}=loreFlowTiming(from.idea.id,to.idea.id);
  return {x,y,ex,ey,fromId:from.idea.id,toId:to.idea.id,fromType:from.idea.category,toType:to.idea.category,duration:parseFloat(duration)*1000,begin:parseFloat(begin)*1000};
 }
 function flowAlpha(wire,now){if(wire.fadeStart===undefined)return wire.targetAlpha??1;const t=Math.max(0,Math.min(1,(now-wire.fadeStart)/240));return wire.fromAlpha+(wire.targetAlpha-wire.fromAlpha)*t;}
 function setMapVisibility(n,shown,animate){n.classList.add('lore-map-visibility');n.classList.toggle('lore-no-fade',!animate);n.classList.toggle('lore-map-hidden',!shown);if(n.tagName.toLowerCase()==='button'){n.tabIndex=shown?0:-1;if(shown)n.removeAttribute('aria-hidden');else n.setAttribute('aria-hidden','true');}}
 // Paint only the visible viewport, never an enormous map-sized SVG
 // mask. Cached vector paths are reprojected at most once per frame;
 // no filters, compositing textures, or resolution-dependent textures.
 function scheduleWashDraw(){
  if(washFrame)return;washFrame=requestAnimationFrame(drawWatercolors);
 }
 function drawWatercolors(now){
  washFrame=0;if(!washLayer?.isConnected||!canvas?.isConnected||!visible())return;
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  const dpr=Math.min(1.5,window.devicePixelRatio||1,Math.sqrt(3200000/(w*h))),cw=Math.ceil(w*dpr),ch=Math.ceil(h*dpr);
  if(washLayer.width!==cw||washLayer.height!==ch){washLayer.width=cw;washLayer.height=ch;}
  const ctx=washLayer.getContext('2d');if(!ctx)return;
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,cw,ch);
  ctx.setTransform(dpr*view.s,0,0,dpr*view.s,dpr*view.x,dpr*view.y);
  let fading=false;
  for(const g of washGroups){
   const alpha=flowAlpha(g,now);if(g.fadeStart!==undefined){if(now-g.fadeStart<240)fading=true;else g.fadeStart=undefined;}
   const {x,y,w:gw,h:gh}=g.bounds;
   if(alpha<.001||view.x+(x+gw)*view.s<0||view.x+x*view.s>w||view.y+(y+gh)*view.s<0||view.y+y*view.s>h)continue;
   // One softly varied translucent watercolor gradient per whole group.
   const ink=(delta,l,a)=>'hsla('+((g.hue+delta+360)%360)+',56%,'+l+'%,'+a+')';
   const grad=ctx.createLinearGradient(x,y,x+gw,y+gh);
   grad.addColorStop(0,ink(-9,55,.20));grad.addColorStop(.38,ink(1,62,.28));grad.addColorStop(.76,ink(10,55,.18));grad.addColorStop(1,ink(0,48,.23));
   ctx.globalAlpha=alpha*.1625;ctx.fillStyle=grad;ctx.fill(g.vector);
  }
  ctx.globalAlpha=1;if(fading)scheduleWashDraw();
 }
 function renderWatercolors(){
  const byId=new Map(layout.boxes.map(b=>[b.idea.id,b.idea]));
  washGroups=loreWatercolors(layout).map(g=>({...g,hue:g.ids.some(id=>isLoreNucleus(byId.get(id)))?g.hue:groupOf.get(g.ids[0])?.hue??g.hue,vector:new Path2D(g.path),targetAlpha:1}));
  scheduleWashDraw();
 }
 function applyTypeFilters(animate=true){hideMapPreview();if(!stage)return;animate=animate&&!motionReduced();
  hiddenTypeBranches=category==='world'?loreHiddenBranches(subset(category),enabledTypes):new Set();
  searchIds=searchQuery?new Set(subset(category).filter(i=>matchesLoreSearch(i,searchQuery)).map(i=>i.id)):null;
  placeIds=placesOnly?new Set(subset(category).filter(i=>i.is_place===true).map(i=>i.id)):null;
  const attentionCount=subset(category).filter(i=>needsLoreAttention(i)&&ideaVisible(i.id,i.category)).length;
  if(!attentionCount)attentionOnly=false;
  attentionIds=attentionOnly?new Set(subset(category).filter(needsLoreAttention).map(i=>i.id)):null;
  const attentionButton=$('loreAttentionFilter');if(attentionButton){attentionButton.disabled=attentionCount===0;attentionButton.classList.toggle('active',attentionOnly);attentionButton.classList.toggle('lore-attention-pulse',attentionCount>0);attentionButton.classList.toggle('lore-attention-empty',attentionCount===0);attentionButton.setAttribute('aria-pressed',String(attentionOnly));attentionButton.title='À traiter : '+attentionCount+' idée'+(attentionCount===1?'':'s')+' non lue, à noter ou avec un nouveau commentaire';}
  const placeButton=$('lorePlacesFilter');if(placeButton){placeButton.classList.toggle('active',placesOnly);placeButton.setAttribute('aria-pressed',String(placesOnly));}
  if(spotlightId){const chosen=subset(category).find(i=>i.id===spotlightId);if(!chosen||!ideaVisible(chosen.id,chosen.category))spotlightId=spotlightIds=null;else spotlightIds=new Set(loreBranch(subset(category),spotlightId).map(i=>i.id));}else spotlightIds=null;

  for(const b of tree.querySelectorAll('[data-lore-filter]')){const on=enabledTypes.has(b.dataset.loreFilter);b.setAttribute('aria-pressed',String(on));b.classList.toggle('active',on);}
  for(const n of stage.querySelectorAll('.lore-tile,.lore-photo-badge,.lore-chat-badge')){const id=n.dataset.idea??n.dataset.photoIdea??n.dataset.commentIdea;setMapVisibility(n,ideaVisible(id,n.dataset.type),animate);setMapDim(n,dimAmount(id));if(n.dataset.idea)n.setAttribute('aria-pressed',String(spotlightId===id));

  }
  for(const path of stage.querySelectorAll('[data-from-type]')){setMapVisibility(path,ideaVisible(path.dataset.fromId,path.dataset.fromType)&&ideaVisible(path.dataset.toId,path.dataset.toType),animate);setMapDim(path,Math.min(dimAmount(path.dataset.fromId),dimAmount(path.dataset.toId)));}
  const byId=new Map(layout.boxes.map(b=>[b.idea.id,b.idea.category]));
  const washNow=performance.now();
  for(const g of washGroups){const shown=g.ids.filter(id=>ideaVisible(id,byId.get(id))),alpha=shown.length?Math.max(...shown.map(dimAmount)):0;
   if(!animate){g.targetAlpha=alpha;g.fadeStart=undefined;}else if(g.targetAlpha!==alpha){g.fromAlpha=flowAlpha(g,washNow);g.targetAlpha=alpha;g.fadeStart=washNow;}}
  scheduleWashDraw();
  const now=performance.now();for(const wire of flowWires){const alpha=ideaVisible(wire.fromId,wire.fromType)&&ideaVisible(wire.toId,wire.toType)?Math.min(dimAmount(wire.fromId),dimAmount(wire.toId)):0;if(!animate){wire.targetAlpha=alpha;wire.fadeStart=undefined;}else if(wire.targetAlpha!==alpha){wire.fromAlpha=flowAlpha(wire,now);wire.targetAlpha=alpha;wire.fadeStart=now;}}
  for(const n of dock.children)syncGroupTile(n);
  for(const n of stage.querySelectorAll('.lore-group-chip')){const root=n.dataset.group;setMapVisibility(n,ideaVisible(root,n.dataset.type),animate);setMapDim(n,dimAmount(root));}
  renderBreadcrumb();renderSearchChip();
 }
 function filterIcon(kind){const icon=svg('svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');icon.classList.add('lore-filter-icon');const paths={
   world:['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z','M2 12h20M12 2c5 5.5 5 14.5 0 20M12 2c-5 5.5-5 14.5 0 20'],
   monsters:['M8.2 14c-2.8 2-3.1 6.7.7 6.7 1.4 0 2.2-1.1 3.1-1.1s1.7 1.1 3.1 1.1c3.8 0 3.5-4.7.7-6.7-1.7-1.3-2.4-2.5-3.8-2.5S9.9 12.7 8.2 14Z','M4.6 7.5c2-1 4.2 2.9 2.2 4s-4.2-2.9-2.2-4ZM9.1 3.4c2.4-.2 3.1 4.7.7 5s-3.1-4.7-.7-5ZM14.9 3.4c-2.4-.2-3.1 4.7-.7 5s3.1-4.7.7-5ZM19.4 7.5c-2-1-4.2 2.9-2.2 4s4.2-2.9 2.2-4Z'],
   characters:['M12 3.2a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4ZM4.8 21v-2.3a7.2 7.2 0 0 1 14.4 0V21Z'],
   places:['M12 22S4.5 13.5 4.5 9.5a7.5 7.5 0 1 1 15 0C19.5 13.5 12 22 12 22Z','M12 6.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
   attention:['M9 18h6M10 21h4M9 15.5C9 13.7 5.5 12.5 5.5 8.8a6.5 6.5 0 1 1 13 0c0 3.7-3.5 4.9-3.5 6.7H9Z','M12 1V0M3.3 2.8 1.8 1.3M20.7 2.8l1.5-1.5M2 9H0M22 9h2'],
   search:['M10.5 3.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM15.6 15.6l5 5']
  };for(const d of paths[kind]){const p=svg('path');p.setAttribute('d',d);icon.append(p);}return icon;}
 function typeFilters(){const bar=el('div',null,'lore-type-filters lore-compact-filters');bar.setAttribute('role','group');bar.setAttribute('aria-label','Filtres de la carte');bar.classList.toggle('lore-world-filters',category==='world');if(category==='world')for(const kind of worldTypes){const b=button(null,()=>{if(enabledTypes.has(kind))enabledTypes.delete(kind);else enabledTypes.add(kind);applyTypeFilters();},'lore-type-filter lore-icon-filter');b.dataset.loreFilter=kind;b.setAttribute('aria-label',sectionLabel(kind));b.title=sectionLabel(kind);b.append(filterIcon(kind));bar.append(b);}
  const place=button(null,()=>{placesOnly=!placesOnly;spotlightId=spotlightIds=null;applyTypeFilters();},'lore-type-filter lore-icon-filter lore-place-filter');place.id='lorePlacesFilter';place.title='Mettre en lumière uniquement les lieux';place.setAttribute('aria-label','Lieux');place.setAttribute('aria-pressed',String(placesOnly));place.append(filterIcon('places'));bar.append(place);
  const attention=button(null,()=>{attentionOnly=!attentionOnly;spotlightId=spotlightIds=null;applyTypeFilters();},'lore-type-filter lore-icon-filter lore-attention-filter');attention.id='loreAttentionFilter';attention.title='Idées à traiter';attention.setAttribute('aria-label','Idées à traiter : nouvelles idées, votes et commentaires');attention.setAttribute('aria-pressed',String(attentionOnly));attention.append(filterIcon('attention'));bar.append(attention);
  const search=button(null,openSearch,'lore-type-filter lore-icon-filter lore-search-open');search.id='loreSearchOpen';search.title='Rechercher dans le Lore';search.setAttribute('aria-label',search.title);search.setAttribute('aria-haspopup','dialog');search.setAttribute('aria-controls',searchDialog.id);search.append(filterIcon('search'));bar.append(search);if(!archived){const add=button('+',()=>openForm(null,null),'lore-type-filter lore-icon-filter lore-independent-add');add.id='loreIndependentAdd';add.setAttribute('aria-label','Créer une idée indépendante');add.title='Nouvelle idée';add.dataset.loreHint='Nouvelle idée';bar.append(add);}return bar;}
 function renderSearchChip(){const bar=tree.querySelector('.lore-compact-filters');if(!bar)return;let chip=bar.querySelector('.lore-search-chip');const open=$('loreSearchOpen');open?.classList.toggle('active',!!searchQuery);if(!searchQuery){chip?.remove();return;}
  if(!chip){chip=button(null,()=>{setSearch('');$('loreSearchOpen')?.focus({preventScroll:true});},'lore-search-chip lore-type-filter active');chip.append(el('span',null,'lore-search-chip-label'),el('span',null,'lore-search-chip-count'),el('span','×','lore-search-chip-close'));bar.append(chip);}
  const count=subset(category).filter(i=>searchIds?.has(i.id)&&(!placeIds||placeIds.has(i.id))&&(!attentionIds||attentionIds.has(i.id))&&ideaVisible(i.id,i.category)).length;chip.querySelector('.lore-search-chip-label').textContent=searchQuery;chip.querySelector('.lore-search-chip-count').textContent=String(count);chip.setAttribute('aria-label','Retirer le filtre '+searchQuery+' ('+count+' résultat'+(count===1?'':'s')+')');chip.title=chip.getAttribute('aria-label');
 }

 const toolHint=el('div',null,'lore-tool-hint');toolHint.hidden=true;toolHint.setAttribute('aria-hidden','true');document.body.append(toolHint);let hintTimer=null,hintSerial=0;
 function hideToolHint(){clearTimeout(hintTimer);if(typeof toolHint.hidePopover==='function'){try{toolHint.hidePopover();}catch{}}toolHint.hidden=true;}
 tree.addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b||b.disabled||!b.closest('.lore-map-navigation,.lore-map-toolbar'))return;
  const rect=b.getBoundingClientRect(),label=b.dataset.loreHint||(b.id==='loreAttentionFilter'?'À traiter':b.id==='lorePlacesFilter'?'Lieux':b.id==='loreSearchOpen'?'Rechercher':b.getAttribute('aria-label')||b.title||b.textContent.trim());
  if(!label)return;const serial=++hintSerial;hideToolHint();
  requestAnimationFrame(()=>{if(serial!==hintSerial)return;toolHint.textContent=label;toolHint.hidden=false;
   if(typeof toolHint.showPopover==='function'){toolHint.setAttribute('popover','manual');try{toolHint.showPopover();}catch{}}
   const r=toolHint.getBoundingClientRect(),px=Math.max(8,Math.min(innerWidth-r.width-8,rect.left+rect.width/2-r.width/2)),py=rect.top>=r.height+10?rect.top-r.height-8:rect.bottom+8;
   toolHint.style.left=px+'px';toolHint.style.top=py+'px';toolHint.classList.remove('lore-tool-hint-show');void toolHint.offsetWidth;toolHint.classList.add('lore-tool-hint-show');
   hintTimer=setTimeout(hideToolHint,2000);
  });
 },true);
 function render(reset=false){
   $('loreView').classList.toggle('lore-map-open',!!category);const items=currentIdeas();const n=items.filter(i=>i.state==='archived').length;
   $('loreActive').setAttribute('aria-pressed',String(!archived));$('loreArchived').setAttribute('aria-pressed',String(archived));$('loreActive').classList.toggle('active',!archived);$('loreArchived').classList.toggle('active',archived);$('loreArchived').textContent=n?'Archives ('+n+')':'Archives';$('loreNew').disabled=!model;$('loreNew').hidden=archived;
   $('loreMapHint').textContent=category?'Glisser pour explorer · pincer ou molette pour zoomer':'Choisis une rubrique pour ouvrir sa carte.';
   if(!model){const waiting=el('div',null,'lore-loading');waiting.append(el('span',null,'lore-loading-ring'),el('span','Chargement du Lore…'));tree.replaceChildren(...(retry.hidden?[waiting]:[]));return;}
   if(!category){if(fullscreen)setFullscreen(false,false);canvas=stage=layout=null;tree.className='lore-tree lore-category-grid';const f=document.createDocumentFragment();for(const [key,label,icon] of loreSections){const i=subset(key),pending=i.filter(isLoreAwaitingVote).length;const b=button(null,()=>changeCategory(key),'lore-category-tile');const top=el('span',null,'lore-category-top');top.append(el('span',icon,'lore-category-icon'),el('span','→','lore-category-arrow'));b.append(top,el('strong',label),el('span',i.length+' idée'+(i.length===1?'':'s'),'lore-category-count'));if(pending)b.append(el('span',pending+' à noter','lore-category-pending'));f.append(b);}tree.replaceChildren(f);return;}
   const fresh=!canvas||reset;
   if(fresh){tree.className='lore-tree lore-map-mode';const toolbar=el('div',null,'lore-map-toolbar'),left=el('div',null,'lore-map-breadcrumb'),tools=el('div',null,'lore-map-tools');left.append(button('‹ Rubriques',()=>changeCategory(null)),el('h2',sectionLabel(category)));const minus=button('−',()=>zoomCenter(.8));minus.setAttribute('aria-label','Dézoomer');const plus=button('+',()=>zoomCenter(1.25));plus.setAttribute('aria-label','Zoomer');const value=el('span','100 %');value.id='loreZoomValue';const enter=button('⛶ Plein écran',()=>setFullscreen(true),'lore-fullscreen-enter');enter.id='loreFullscreenEnter';enter.setAttribute('aria-label','Plein écran');enter.title='Plein écran';tools.append(minus,value,plus,button('Tout voir',()=>{clearSpotlight();fit(true);}),enter);toolbar.append(left,tools);canvas=el('div',null,'lore-map-canvas');canvas.tabIndex=0;canvas.setAttribute('aria-label','Carte des idées : glisser ou utiliser les flèches pour naviguer');stage=el('div',null,'lore-map-stage');const layer=el('canvas',null,'lore-flow-overlay');layer.setAttribute('aria-hidden','true');washLayer=el('canvas',null,'lore-watercolor-layer');washLayer.setAttribute('aria-hidden','true');canvas.append(washLayer,layer,stage);startFlow(canvas,layer);const leave=button('←',()=>setFullscreen(false),'lore-fullscreen-exit');leave.id='loreFullscreenExit';leave.setAttribute('aria-label','Quitter le plein écran');leave.title='Quitter le plein écran';const navigation=el('div',null,'lore-map-navigation'),crumb=el('nav',null,'lore-branch-breadcrumb');crumb.id='loreBranchBreadcrumb';crumb.setAttribute('aria-label','Fil d’Ariane du Lore');navigation.append(crumb,typeFilters(),leave);tree.replaceChildren(navigation,toolbar,canvas);syncFullscreen();bindPan(canvas);}
   if(mapAspect===null)mapAspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);
   const all=subset(category);groups=loreGroups(all);groupOf=new Map(groups.flatMap(g=>g.ids.map(id=>[id,g])));
   if(focusNext&&groupOf.has(focusNext))openGroups.add(groupOf.get(focusNext).id);
   closedGroups=new Map(groups.filter(g=>!openGroups.has(g.id)).map(g=>[g.id,g]));
   // The ideas of a closed group are neither placed nor built: only its triangle, in the dock.
   const shown=all.filter(i=>{const g=groupOf.get(i.id);return !g||!closedGroups.has(g.id);});
   const slid=dock.scrollLeft;dock.replaceChildren(...[...closedGroups.values()].map(groupTile));dock.hidden=!closedGroups.size;if(dock.parentNode!==tree)canvas.after(dock);dock.scrollLeft=slid;placeDock();
   // Positions depend on links and sizes only: a vote or a new text keeps them.
   const key=JSON.stringify([category,archived,mapAspect,shown.map(i=>[i.id,i.parent_id,i.category,i.space_extra===true,isLoreNucleus(i)]).sort((a,b)=>a[0]<b[0]?-1:1)]);
   if(layout&&key===layoutKey){const byId=new Map(shown.map(i=>[i.id,i]));for(const b of layout.boxes)b.idea=byId.get(b.idea.id);}
   else{layout=layoutLore(shown,[],{aspect:mapAspect});layoutKey=key;}
   stage.classList.toggle('lore-calm',shown.filter(i=>i.unread_idea||isLoreAwaitingVote(i)).length>40);
   stage.style.width=layout.width+'px';stage.style.height=layout.height+'px';renderWatercolors();const wires=svg('svg');wires.classList.add('lore-map-wires');wires.setAttribute('width',layout.width);wires.setAttribute('height',layout.height);wires.setAttribute('aria-hidden','true');flowWires=[];for(const {from,to} of layout.links){const p=svg('path'),path=wirePath(from,to,layout.boxes);p.setAttribute('d',path);p.dataset.fromType=from.idea.category;p.dataset.toType=to.idea.category;p.dataset.fromId=from.idea.id;p.dataset.toId=to.idea.id;const g=groupOf.get(to.idea.id);if(g)p.style.stroke=groupColor(g);wires.append(p);flowWires.push(flowWire(from,to,path));}
   stage.replaceChildren(wires,...layout.boxes.map(tile),...layout.boxes.map(photoBadge).filter(Boolean),...layout.boxes.map(chatBadge).filter(Boolean),...layout.boxes.map(groupChip).filter(Boolean));if(!layout.boxes.length){const empty=el('div',closedGroups.size?'Touche un triangle en bas pour ouvrir son groupe.':archived?'Aucune idée archivée ici.':'Une carte vide, prête à accueillir tes idées.','lore-map-empty');if(!archived&&!closedGroups.size)empty.append(button('＋ Première idée',()=>openForm(), 'primary'));stage.append(empty);}
   applyTypeFilters(false);if(fresh||!layout.boxes.length||focusNext){fit();focusNext=null;}else drawView();
 }
 const commentSection=el('section',null,'lore-comments'),commentHeading=el('div','Discussion','lore-comments-heading'),chatLog=el('div',null,'lore-chat-log'),chatForm=el('form',null,'lore-chat-form'),chatText=el('textarea'),chatSend=el('button','Envoyer','primary'),chatError=el('p',null,'lore-error');
 commentSection.id='loreComments';commentSection.setAttribute('aria-label','Discussion de cette idée');chatLog.id='loreChatLog';chatLog.tabIndex=0;chatLog.setAttribute('role','log');chatLog.setAttribute('aria-label','Messages de la discussion');chatLog.setAttribute('aria-live','off');chatText.id='loreChatText';chatText.maxLength=2000;chatText.rows=2;chatText.placeholder='Écrire un message…';chatText.setAttribute('aria-label','Ton message');chatSend.type='submit';chatError.setAttribute('role','alert');const chatThumb=button('👍',()=>void sendChat('👍',true),'lore-chat-thumb');chatThumb.id='loreChatThumb';chatThumb.title='Envoyer un pouce';chatThumb.setAttribute('aria-label','Envoyer un pouce');chatForm.append(chatText,chatThumb,chatSend);commentSection.append(commentHeading,chatLog,chatForm,chatError);$('loreDetailVote').after(commentSection);
 const me=()=>model?.author==='Ben'?'ben':'nico';
 const commentRoleName=r=>r==='nico'?'Nico':'Ben';
 const tileStatus=i=>i.unread_idea?'Non lue · ouvrir':isLoreAwaitingVote(i)?'À noter · ouvrir':`${i.vote_count} vote${i.vote_count===1?'':'s'} · ouvrir`;
 const drafts=new Map(),attempts=new Map();let chatIdea=null,chatMessages=[],chatBoundary=null,chatRequest=0,chatSession=0,chatSending=false,chatReading=false,chatLoaded=false,chatLoading=false;const reacting=new Set();
 const outerScroll=$('loreDetailScroll');let detailFresh=null,pendingIdeaRead=null;
 const chatVisible=()=>detail.open&&!document.hidden&&![...document.querySelectorAll('dialog[open]')].some(d=>d!==detail);
 function syncChatBadge(id,unread){
  const i=currentIdeas().find(x=>x.id===id);if(!i)return;
  if(i.unread_comment===unread)return;i.unread_comment=unread;
  const node=[...tree.querySelectorAll('.lore-tile')].find(n=>n.dataset.idea===id);
  if(node){const label=node.getAttribute('aria-label').replace(', nouveau commentaire','');node.setAttribute('aria-label',label+(unread?', nouveau commentaire':''));}
  const badge=[...tree.querySelectorAll('.lore-chat-badge')].find(n=>n.dataset.commentIdea===id);
  if(!unread)badge?.remove();
  else if(!badge&&stage){const box=layout?.boxes.find(b=>b.idea.id===id);if(box)stage.append(chatBadge(box));}
  applyTypeFilters();
 }
 function renderComments(i){
  if(chatIdea===i.id){chatForm.hidden=i.state!=='active';return;}
  if(chatIdea)drafts.set(chatIdea,chatText.value);
  chatIdea=i.id;chatSession++;chatMessages=[];chatBoundary=null;chatLoaded=false;chatLoading=false;chatSending=false;chatReading=false;chatText.value=drafts.get(i.id)??'';chatSend.disabled=false;chatThumb.disabled=false;chatText.disabled=false;chatForm.hidden=i.state!=='active';chatError.textContent='';chatLog.replaceChildren(el('p','Chargement de la discussion…','lore-chat-empty'));
 }
 function showChatMessages({bottom=false,jump=false}={}){
  const previous=chatLog.scrollTop,nearBottom=chatLog.scrollHeight-chatLog.clientHeight-previous<40;
  const nodes=[];for(const m of chatMessages){
   if(m.id===chatBoundary){const divider=el('div','Nouveaux messages','lore-chat-divider');divider.id='loreChatUnread';nodes.push(divider);}
   const row=el('div',null,'lore-chat-row'),bubble=el('article',null,'lore-chat-bubble'),header=el('div',null,'lore-chat-meta');
   row.dataset.messageId=m.id;row.classList.toggle('own',m.author_role===me());
   const time=m.legacy?'Ancien commentaire':new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Paris'}).format(new Date(m.created_at));
   const thumbOnly=isThumbOnlyMessage(m.text);
   if(thumbOnly){bubble.classList.add('lore-chat-thumb-only');bubble.setAttribute('aria-label','Pouce envoyé par '+commentRoleName(m.author_role));}
   else{header.append(el('strong',commentRoleName(m.author_role)),el('small',time));bubble.append(header);}
   bubble.append(el('div',m.text,'lore-chat-message'));row.append(bubble);
   const likes=m.reactions??[],liked=likes.includes(me());
   if(likes.length){const chip=button('👍'+(likes.length>1?' '+likes.length:''),()=>void reactTo(m),'lore-chat-reaction');chip.title=likes.map(commentRoleName).join(', ');chip.setAttribute('aria-label',(liked?'Retirer ta réaction. ':'Ajouter une réaction. ')+chip.title);chip.setAttribute('aria-pressed',String(liked));chip.disabled=chatForm.hidden;bubble.append(chip);}
   if(!chatForm.hidden){
    const action=button(liked?'👍 Retirer':'👍',()=>void reactTo(m),'lore-chat-react-action');action.title=liked?'Retirer ton pouce':'Réagir avec un pouce';action.setAttribute('aria-label',action.title);action.setAttribute('aria-pressed',String(liked));bubble.append(action);
    let timer=null,start=null,longPressed=false;
    const stop=()=>{clearTimeout(timer);timer=null;start=null;};
    const reveal=()=>{for(const open of chatLog.querySelectorAll('.lore-react-open'))if(open!==bubble)open.classList.remove('lore-react-open');bubble.classList.add('lore-react-open');};
    bubble.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('button'))return;start=[e.clientX,e.clientY];longPressed=false;timer=setTimeout(()=>{if(bubble.isConnected){longPressed=true;reveal();}},480);});
    bubble.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>9)stop();});
    for(const ev of ['pointerup','pointercancel','pointerleave'])bubble.addEventListener(ev,stop);
    bubble.addEventListener('contextmenu',e=>{if(e.target.closest('button'))return;e.preventDefault();stop();reveal();});
    bubble.addEventListener('click',e=>{if(longPressed&&!e.target.closest('button')){e.stopPropagation();longPressed=false;}});
   }
   nodes.push(row);
  }
  chatLog.replaceChildren(...(nodes.length?nodes:[el('p','Aucun message pour le moment. Lance la discussion !','lore-chat-empty')]));
  if(jump&&chatBoundary){const divider=$('loreChatUnread');if(divider)chatLog.scrollTop+=divider.getBoundingClientRect().top-chatLog.getBoundingClientRect().top-6;}
  else if(bottom||nearBottom)chatLog.scrollTop=chatLog.scrollHeight;else chatLog.scrollTop=previous;
 }
 function syncIdeaRead(id,round){
  const current=currentIdeas().find(i=>i.id===id);
  if(current&&(current.vote_round??0)===round){
   current.unread_idea=false;
   for(const tile of tree.querySelectorAll('.lore-tile'))if(tile.dataset.idea===id){
    tile.classList.remove('lore-unread-idea');tile.querySelector('.lore-vote-count').textContent=tileStatus(current);
    tile.setAttribute('aria-label',tile.getAttribute('aria-label').replace(', non lue',''));
   }
   applyTypeFilters();
  }
  if(detailFresh?.id===id&&(detailFresh.vote_round??0)===round)detailFresh.unread_idea=false;
 }
 async function acknowledgeOpenedIdea(){
  const target=pendingIdeaRead;if(!target||target.inFlight||!chatVisible()||selected!==target.id||target.session!==chatSession)return;
  target.inFlight=true;
  try{await api('/'+target.id,'PATCH',{action:'idea_seen',vote_round:target.round});
   if(pendingIdeaRead===target){pendingIdeaRead=null;syncIdeaRead(target.id,target.round);}
  }catch{if(pendingIdeaRead===target){pendingIdeaRead=null;/* A newer edit must remain unread until opened again. */}}
 }
 function applyFreshDetail(fresh){
  if(!fresh||fresh.id!==selected||!detail.open||sending)return;
  const previous=detailFresh?.id===fresh.id?detailFresh:currentIdeas().find(i=>i.id===fresh.id);
  if(!previous||fresh.edit_rev<previous.edit_rev)return;
  const next={...previous,...fresh};
  // The graph uses the last map snapshot; refresh the currently open sheet
  // without changing its scroll, chat draft, or the positions of its nodes.
  if(['title','details','review','edit_rev','own_rating','vote_count','average','vote_round','comments','state','image_asset','image_cleanup','is_place','space_extra','parent_id','category','unread_idea'].some(k=>JSON.stringify(next[k])!==JSON.stringify(previous[k]))){
   detailFresh=next;renderDetail();
  }
 }
 const pruningChats=new Set(),pruneAttemptAt=new Map();
 function maybePruneChat(){
  if(!chatVisible()||!chatLoaded||chatForm.hidden||chatSending||chatReading||!chatIdea)return;
  const id=chatIdea,session=chatSession,regular=chatMessages.filter(m=>!m.legacy);
  if(regular.length<30||regular.slice(0,10).some(m=>m.unread)||pruningChats.has(id)||Date.now()-(pruneAttemptAt.get(id)??0)<30000)return;
  pruningChats.add(id);pruneAttemptAt.set(id,Date.now());
  void (async()=>{try{
   const result=await api('/'+id,'PATCH',{action:'chat_prune'});
   if(result.removed){pruneAttemptAt.delete(id);if(session===chatSession&&detail.open&&selected===id)await loadChat({reload:true});}
  }catch{/* Cleanup never interferes with sending or reading. */}
  finally{pruningChats.delete(id);}})();
 }
 async function loadChat({initial=false,bottom=false,reload=false}={}){
  if(!detail.open||!chatIdea||(!initial&&chatLoading&&!bottom&&!reload))return;
  const id=chatIdea,session=chatSession,request=++chatRequest;chatLoading=true;
  try{
   const data=await api('/'+id);if(session!==chatSession||request!==chatRequest||!detail.open||selected!==id)return;
   applyFreshDetail(data.idea);
   if(initial&&data.idea?.unread_idea){pendingIdeaRead={id,session,round:data.idea.vote_round??0,inFlight:false};requestAnimationFrame(()=>void acknowledgeOpenedIdea());}
   const firstUnread=data.messages.find(m=>m.unread);if(chatBoundary&&!data.messages.some(m=>m.id===chatBoundary))chatBoundary=null;if(!chatBoundary&&firstUnread)chatBoundary=firstUnread.id;
   const changed=!chatLoaded||JSON.stringify(chatMessages)!==JSON.stringify(data.messages);
   chatMessages=data.messages;chatForm.hidden=!data.active;
   if(changed)showChatMessages({bottom:bottom||initial&&!firstUnread,jump:initial&&!!firstUnread});
   chatLoaded=true;syncChatBadge(id,!!firstUnread);
   // Position only the conversation's own scroll area; the idea always opens at the top.
   requestAnimationFrame(()=>{checkVisibleComments();maybePruneChat();});
  }catch(e){if(session===chatSession&&request===chatRequest){if(!chatLoaded){chatLog.replaceChildren(el('p','Discussion indisponible.','lore-chat-empty'),button('Réessayer',()=>void loadChat({initial:true})));}chatError.textContent=e.message||'Impossible de charger la discussion.';}}
  finally{if(request===chatRequest)chatLoading=false;}
 }
 chatText.addEventListener('input',()=>{if(chatIdea)drafts.set(chatIdea,chatText.value);});
 bindLoreChatEnter(chatText,()=>chatForm.requestSubmit());
 chatForm.onsubmit=e=>{e.preventDefault();void sendChat(chatText.value.trim());};
 async function sendChat(message,quick=false){
  if(!chatIdea||!detail.open||chatSending||chatForm.hidden||!message)return;
  const id=chatIdea,session=chatSession,key=id+(quick?':thumb':''),sentDraft=chatText.value;let attempt=attempts.get(key);if(!attempt||attempt.message!==message){attempt={message,message_id:crypto.randomUUID()};attempts.set(key,attempt);}
  // Keep the text field enabled: disabling it dismisses the iPad/iPhone
  // keyboard and loses the caret. Focus synchronously inside the send gesture.
  chatSending=true;chatSend.disabled=true;chatThumb.disabled=true;chatError.textContent='';
  if(!quick&&chatVisible())chatText.focus({preventScroll:true});
  try{await api('/'+id,'PATCH',{action:'chat_send',...attempt});attempts.delete(key);
   if(!quick){const same=session===chatSession&&detail.open,draft=same?chatText.value:(drafts.get(id)??'');
    // Keep characters typed while waiting. Remove only the already-sent prefix.
    const next=draft===sentDraft?'':draft.startsWith(sentDraft)?draft.slice(sentDraft.length):draft;
    if(next)drafts.set(id,next);else drafts.delete(id);if(same)chatText.value=next;}
   if(session!==chatSession||!detail.open)return;await loadChat({bottom:true});
  }catch(e){if(session===chatSession)chatError.textContent=e.message||'Message non envoyé. Réessaie.';}
  finally{if(session===chatSession){chatSending=false;chatSend.disabled=false;chatThumb.disabled=false;}}
 }
 async function reactTo(m){
  if(!chatIdea||!detail.open||chatForm.hidden)return;const id=chatIdea,session=chatSession,key=id+':'+m.id;if(reacting.has(key))return;
  reacting.add(key);chatError.textContent='';try{await api('/'+id,'PATCH',{action:'chat_react',message_id:m.id,liked:!(m.reactions??[]).includes(me())});if(session===chatSession&&detail.open)await loadChat({reload:true});}
  catch(e){if(session===chatSession)chatError.textContent=e.message||'Réaction non enregistrée.';}finally{reacting.delete(key);}
 }
 chatLog.addEventListener('click',e=>{if(!e.target.closest('.lore-chat-bubble'))for(const b of chatLog.querySelectorAll('.lore-react-open'))b.classList.remove('lore-react-open');});
 function checkVisibleComments(){
  if(!chatVisible()||!chatLoaded||chatReading||chatLoading||selected!==chatIdea)return;
  const id=chatIdea,session=chatSession,outer=outerScroll.getBoundingClientRect(),log=chatLog.getBoundingClientRect(),top=Math.max(outer.top,log.top),bottom=Math.min(outer.bottom,log.bottom);
  if(bottom<=top)return;const visible=[];
  // Advance only through consecutive unread incoming messages actually displayed.
  for(const m of chatMessages.filter(m=>m.unread)){
   const row=[...chatLog.children].find(n=>n.dataset.messageId===m.id);if(!row)break;const rect=row.getBoundingClientRect(),shown=Math.min(rect.bottom,bottom)-Math.max(rect.top,top);
   if(shown<Math.min(rect.height*.6,64))break;visible.push(m);
  }
  if(!visible.length)return;chatReading=true;
  void (async()=>{try{
   const legacy=visible.find(m=>m.legacy);if(legacy)await api('/'+id,'PATCH',{action:'comment_seen',comment_rev:legacy.rev});
   const last=visible.filter(m=>!m.legacy).at(-1);if(last)await api('/'+id,'PATCH',{action:'chat_seen',message_id:last.id});
   if(session!==chatSession||selected!==id)return;
   for(const m of chatMessages)if(m.legacy?legacy?.id===m.id&&legacy.rev===m.rev:last&&m.seq<=last.seq)m.unread=false;
   syncChatBadge(id,chatMessages.some(m=>m.unread));
  }catch{}finally{if(session===chatSession){chatReading=false;maybePruneChat();}}})();
 }
 chatLog.addEventListener('scroll',checkVisibleComments,{passive:true});outerScroll.addEventListener('scroll',checkVisibleComments,{passive:true});window.addEventListener('resize',checkVisibleComments);
 detail.addEventListener('close',()=>{if(chatIdea)drafts.set(chatIdea,chatText.value);chatIdea=null;detailFresh=null;pendingIdeaRead=null;chatSession++;chatRequest++;chatLoading=false;chatReading=false;chatLoaded=false;void refresh();});
 let liveRefreshTimer=null;
 function scheduleLiveLoreRefresh(delay=220){
  clearTimeout(liveRefreshTimer);
  liveRefreshTimer=setTimeout(()=>{
   liveRefreshTimer=null;if(!visible())return;
   if(sending||modal.open||mapPreview.open||searchDialog.open||groupDialog.open||canvas?.dataset.interacting||loading||detail.open&&(!chatVisible()||chatLoading||chatSending||chatReading)){scheduleLiveLoreRefresh(450);return;}
   if(detail.open){void loadChat({reload:true});return;}
   void refresh();
  },delay);
 }
 window.addEventListener('ivalis-data-changed',e=>{if(e.collection.startsWith('lore_'))scheduleLiveLoreRefresh();});
 function openDetail(id){hideMapPreview();detailFresh=null;pendingIdeaRead=null;selected=id;$('loreDetailStatus').textContent='';renderDetail();outerScroll.scrollTop=0;if(!detail.open)detail.showModal();void loadChat({initial:true});}
 function renderDetail(){
  if(!selected)return;const i=detailFresh?.id===selected?detailFresh:currentIdeas().find(x=>x.id===selected);if(!i){detail.close();return;}
  const body=$('loreDetailBody'),footer=$('loreDetailFooter'),edit=$('loreDetailEdit'),settings=$('loreDetailSettings'),active=i.state==='active';
  body.className='lore-detail-content lore-card';body.dataset.tone=tone(i);body.dataset.type=i.category;
  $('loreDetailKicker').textContent='LORE / '+sectionLabel(i.category)+(i.is_place?' · Lieu':'');$('loreDetailAuthor').textContent='Proposée par '+i.author;
  edit.hidden=!active;edit.onclick=()=>{if(!sending){detail.close();openForm(null,i);}};settings.onclick=()=>openSettings(i);
  const title=reviewedTitle(i);title.id='loreDetailTitle';const heading=el('div',null,'lore-detail-heading');heading.append(title,score(i));
  const content=[heading],photo=illustration(i);if(photo)content.push(photo);if(i.review?.removed)content.push(el('p',reviewNote(),'lore-review-note'));content.push(ideaTextBox(i));body.replaceChildren(...content);
  // Voting and the everyday actions live OUTSIDE the idea card, in a fixed footer.
  footer.dataset.tone=tone(i);const vote=$('loreDetailVote'),actions=$('loreDetailActions'),voteHead=el('div',null,'lore-vote-heading lore-individual-votes');
  for(const entry of loreIndividualVotes(i)){const note=el('span',null,'lore-individual-note');note.dataset.role=entry.role;note.append(el('span',entry.label),el('strong',entry.rating===null?'— / 5':entry.rating+' / 5'));voteHead.append(note);}
  const voteNodes=[voteHead];
  if(active){const group=el('div',null,'lore-vote-buttons');group.setAttribute('role','group');group.setAttribute('aria-label','Ta note');for(let rating=1;rating<=5;rating++){const b=button(String(rating),()=>mutate(i,'vote',rating));b.dataset.vote=String(rating);b.setAttribute('aria-pressed',String(i.own_rating===rating));b.setAttribute('aria-label',rating+' sur 5');group.append(b);}voteNodes.push(group);}
  vote.replaceChildren(...voteNodes);renderComments(i);if(detail.open)requestAnimationFrame(checkVisibleComments);
  const daily=[];if(active){const linked=button('＋ Idée liée',()=>{detail.close();openForm(i);},'primary lore-link-create');linked.setAttribute('aria-label','Créer une idée liée');daily.push(linked);if(!i.image_asset)daily.push(button('＋ Image',()=>chooseImage(i),'lore-quick-image'));}
  if(!active)daily.push(button('Restaurer l’idée',()=>confirmArchive(i),'primary lore-link-create'));daily.push(button('Créer une image',()=>openLorePrompt(i),'lore-create-prompt'));actions.replaceChildren(...daily);syncImageJobDetail();
 }
 async function toggleSpacing(i){if(sending)return;busy(true);$('loreDetailStatus').textContent='Enregistrement…';try{await api('/'+i.id,'PUT',{title:i.title,details:i.details,rev:i.edit_rev,space_extra:i.space_extra!==true});focusNext=i.id;await refresh(true);$('loreDetailStatus').textContent=retry.hidden?(i.space_extra?'Espacement normal rétabli.':'Espacement augmenté.'):status.textContent;}catch(e){await refresh(true);$('loreDetailStatus').textContent=e.message||'Impossible de modifier l’espacement.';}finally{busy(false);}}
 function openForm(parent=null,edit=null){if(!model||sending)return;form.reset();placeCheck.checked=edit?.is_place===true;editing=edit;parentId=parent?.id??null;spaceOption.hidden=!edit;spaceButton.setAttribute('aria-pressed',String(edit?.space_extra===true));spaceButton.classList.toggle('active',edit?.space_extra===true);const cat=form.elements.category;const map=edit?loreGroup(edit.category):parent?loreGroup(parent.category):category;const kinds=['world','monsters','characters','scenarios','other'].filter(k=>!map||sameLoreGroup(k,map));cat.replaceChildren(...kinds.map(k=>{const opt=el('option',k==='world'?'Idée monde':k==='monsters'?'Créature':k==='characters'?'Personnage':sectionLabel(k));opt.value=k;return opt;}));cat.closest('label').firstChild.textContent=map==='world'||!map?'Type d’idée':'Rubrique';cat.disabled=!!map&&map!=='world'||!!edit&&isLoreNucleus(edit);cat.closest('label').hidden=!!edit&&map!=='world';cat.value=edit?.category??(map==='world'?'world':map)??'world';$('loreDialogTitle').textContent=edit?'Modifier l’idée':parent?'Créer une idée liée':'Proposer une idée';$('loreParent').hidden=!parent&&!edit;$('loreParent').textContent=edit?'Ta note est conservée. L’autre devra renoter si tu modifies le titre, le texte ou le type.':parent?'Liée à : '+parent.title:'';$('loreFormError').hidden=true;$('loreAuthor').textContent='Proposée par '+(edit?.author??model.author);form.querySelector('.lore-rating').hidden=!!edit;for(const radio of form.querySelectorAll('[name="rating"]'))radio.disabled=!!edit;$('loreSubmit').textContent=edit?'Enregistrer la modification':'Ajouter l’idée';if(edit)form.elements.title.value=capitalizeLoreTitle(edit.title);loreEditor.reset(edit?.details??'',!edit);modal.showModal();loreEditor.resize();form.elements.title.focus();}
 async function refresh(force=false){if(!visible()||(!force&&(sending||modal.open||detail.open||mapPreview.open||searchDialog.open||groupDialog.open||canvas?.dataset.interacting)))return;if(loading){if(!force)return loading;await loading;}if(!model)render();loading=(async()=>{try{const data=await api();if(!force&&(mapPreview.open||detail.open||searchDialog.open))return;imageNeedsRefresh=false;if(force||JSON.stringify(model)!==JSON.stringify(data)){model=data;detailFresh=null;render();if(detail.open)renderDetail();}if(!retry.hidden||status.textContent==='Chargement…')message('');if(data.ideas.some(i=>i.image_cleanup))setTimeout(()=>void checkImageCleanup(data),0);}catch(e){message(e.message||'Impossible de charger le Lore.',true);if(!model)render();}finally{loading=null;}})();return loading;}
 const rateDialog=el('dialog',null,'lore-rate-on-close'),rateHeading=el('h2','Ta note ?'),rateIdea=el('p',null,'lore-rate-idea'),rateButtons=el('div',null,'lore-vote-buttons'),rateError=el('p',null,'lore-error'),rateLater=button('Plus tard',()=>rateDialog.close());
 rateDialog.id='loreRateOnClose';rateHeading.id='loreRateCloseTitle';rateDialog.setAttribute('aria-labelledby',rateHeading.id);rateButtons.setAttribute('role','group');rateButtons.setAttribute('aria-label','Attribuer une note');rateError.setAttribute('role','alert');rateError.hidden=true;
 rateDialog.append(rateHeading,rateIdea,rateButtons,rateError,rateLater);document.body.append(rateDialog);
 let rateTarget=null;
 for(let rating=1;rating<=5;rating++){const b=button(String(rating),()=>void saveCloseRating(rating));b.dataset.closeVote=String(rating);b.setAttribute('aria-label',rating+' sur 5');rateButtons.append(b);}
 function showRateOnClose(i){
  if(!i||!isLoreAwaitingVote(i)||!visible()||rateDialog.open)return;
  rateTarget={id:i.id,round:i.vote_round??0};rateIdea.textContent=capitalizeLoreTitle(i.title);rateError.hidden=true;rateDialog.showModal();
 }
 rateDialog.addEventListener('cancel',e=>{if(sending)e.preventDefault();});
 rateDialog.addEventListener('close',()=>{rateTarget=null;void refresh();});
 function requestCloseIdea(){
  if(sending)return;const i=detailFresh?.id===selected?detailFresh:currentIdeas().find(x=>x.id===selected);
  detail.close();showRateOnClose(i);
 }
 async function saveCloseRating(rating){
  if(sending||!rateTarget)return;const target=rateTarget;busy(true);rateError.hidden=true;
  const controls=[...rateButtons.querySelectorAll('button'),rateLater];controls.forEach(b=>b.disabled=true);
  try{await api('/'+target.id,'PATCH',{action:'vote',rating,vote_round:target.round});rateDialog.close();await refresh(true);if(retry.hidden)message('Note enregistrée.');}
  catch(e){await refresh(true);rateError.textContent=e.message||'Impossible d’enregistrer la note.';rateError.hidden=false;}
  finally{controls.forEach(b=>b.disabled=false);busy(false);}
 }
 let reopened=false;
 function busy(value){sending=value;tree.setAttribute('aria-busy',String(value));}
 async function mutate(i,action,rating,target_id){if(sending)return;busy(true);$('loreDetailStatus').textContent='';message('');try{await api('/'+i.id,action==='delete'?'DELETE':'PATCH',action==='delete'?undefined:{action,rating,target_id,rev:i.edit_rev,vote_round:i.vote_round??0});if(action!=='vote'&&action!=='link'&&action!=='reparent')detail.close();if(action==='link'||action==='reparent')focusNext=i.id;await refresh(true);const msg={vote:'Note enregistrée.',link:'Lien enregistré.',reparent:'Parent mis à jour.',archive:'Idée archivée.',restore:'Idée restaurée.',delete:'Idée supprimée.'}[action];if((action==='link'||action==='reparent')&&detail.open){$('loreDetailStatus').textContent=msg;}else if(action==='vote'&&detail.open){$('loreDetailStatus').textContent=msg;detail.querySelector('[data-vote="'+rating+'"]').focus({preventScroll:true});}else if(retry.hidden)message(msg);}catch(e){await refresh(true);$('loreDetailStatus').textContent=e.message||'Impossible d’enregistrer ce changement.';message(e.message,true);}finally{busy(false);}}
 $('loreActive').onclick=()=>{cameraSequence++;spotlightId=spotlightIds=null;archived=false;message('');canvas=null;render(true);};$('loreArchived').onclick=()=>{cameraSequence++;spotlightId=spotlightIds=null;archived=true;message('');canvas=null;render(true);};retry.onclick=()=>void refresh();$('loreNew').onclick=()=>openForm();$('loreClose').onclick=()=>{if(!sending)modal.close();};$('loreDetailClose').onclick=requestCloseIdea;modal.addEventListener('cancel',e=>{if(sending)e.preventDefault();});detail.addEventListener('cancel',e=>{e.preventDefault();requestCloseIdea();});
 form.onsubmit=async e=>{e.preventDefault();if(sending||!form.reportValidity())return;if(!form.elements.title.value.trim()){form.elements.title.value='';form.reportValidity();return;}const error=$('loreFormError');error.hidden=true;const detailsValue=loreEditor.value();const input=Object.fromEntries(new FormData(form));input.title=capitalizeLoreTitle(input.title);input.details=detailsValue;input.rating=Number(input.rating);input.category=form.elements.category.value;input.is_place=placeCheck.checked;if(parentId)input.parent_id=parentId;busy(true);$('loreSubmit').disabled=true;try{const edit=editing;const r=edit?await api('/'+edit.id,'PUT',{title:input.title,details:input.details,category:input.category,rev:edit.edit_rev,space_extra:spaceButton.getAttribute('aria-pressed')==='true',is_place:input.is_place}):await api('','POST',input);archived=false;category=loreGroup(input.category);focusNext=category==='world'&&!enabledTypes.has(input.category)?null:r.id;canvas=null;modal.close();await refresh(true);if(retry.hidden)message(edit?(r.votes_reset?(r.vote_preserved?'Idée modifiée, ta note est conservée.':'Idée modifiée, à noter.'):r.changed?'Idée mise à jour.':'Aucune modification.'):(category==='world'&&!enabledTypes.has(input.category)?'Idée ajoutée et notée. Active le filtre '+sectionLabel(input.category)+' pour la voir.':'Idée ajoutée et notée.'));}catch(err){error.textContent=err.message||'Impossible d’ajouter l’idée.';error.hidden=false;}finally{busy(false);$('loreSubmit').disabled=false;}};
 window.addEventListener('hashchange',()=>{hideMapPreview();if(location.hash!=='#lore'){if(rateDialog.open)rateDialog.close();clearSpotlight();if(searchDialog.open)searchDialog.close();if(groupDialog.open){naming=null;groupDialog.close();}openGroups.clear();reopened=true;if(reader.open)reader.close();if(promptDialog.open)promptDialog.close();if(settingsDialog.open)settingsDialog.close();if(detail.open)detail.close();if(fullscreen)setFullscreen(false,false);}else if(reopened){reopened=false;requestAnimationFrame(()=>{if(visible()&&model&&category)render(true);});}void refresh();});for(const event of ['pageshow','focus'])window.addEventListener(event,()=>void refresh());document.addEventListener('visibilitychange',()=>{void refresh();if(!document.hidden)scheduleLiveLoreRefresh();void acknowledgeOpenedIdea();});void refresh();
}
if(typeof document!=='undefined')mountLore();
