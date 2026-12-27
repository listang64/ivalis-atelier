import {normalizeNoteRed,readNoteRed,shiftNoteRed,trimNote} from './note-colors.js';

export function renderTaskNote(node,text,raw,{editor=false}={}){
  const out=document.createDocumentFragment();
  let end=0;
  for(const [a,b] of readNoteRed(raw,text.length)){
    out.append(document.createTextNode(text.slice(end,a)));
    const red=document.createElement('span');red.className='note-red';red.textContent=text.slice(a,b);
    out.append(red);end=b;
  }
  out.append(document.createTextNode(text.slice(end)+(editor&&text.endsWith('\n')?'\u200b':'')));
  node.replaceChildren(out);
}

export function makeNoteEditor(input,button){
  const mirror=document.createElement('div');mirror.className='note-mirror';mirror.setAttribute('aria-hidden','true');
  input.before(mirror);
  let text='',red=[],previous=null,held=null;
  const scroll=()=>{mirror.scrollTop=input.scrollTop;mirror.scrollLeft=input.scrollLeft;};
  const paint=()=>{renderTaskNote(mirror,text,red,{editor:true});input.classList.toggle('has-note-red',!!red.length);scroll();};
  const selection=()=>[input.selectionStart,input.selectionEnd];
  const apply=(range=selection())=>{
    const [a,b]=range;
    if(a===b)return false;
    red=normalizeNoteRed([...red,[a,b]],text.length)??red;
    paint();return true;
  };
  input.addEventListener('beforeinput',e=>{previous=[...selection(),e.inputType];});
  input.addEventListener('input',()=>{
    red=shiftNoteRed(text,input.value,red,previous);
    text=input.value;previous=null;held=null;paint();
  });
  input.addEventListener('scroll',scroll);
  input.addEventListener('keydown',e=>{
    if(e.key==='c'&&!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&apply())e.preventDefault();
  });
  button.addEventListener('pointerdown',e=>{
    held=selection();
    if(e.pointerType==='mouse')e.preventDefault();
  });
  button.addEventListener('pointercancel',()=>{held=null;});
  button.addEventListener('click',()=>{
    const bounds=held??selection();held=null;
    if(apply(bounds)){
      input.focus({preventScroll:true});input.setSelectionRange(...bounds);
    }else input.focus({preventScroll:true});
  });
  return {
    set(value,raw){input.value=value??'';text=input.value;red=readNoteRed(raw,text.length);held=null;previous=null;paint();},
    get({trim=true}={}){return trim?trimNote(text,red):{description:text,note_red:red};}
  };
}
