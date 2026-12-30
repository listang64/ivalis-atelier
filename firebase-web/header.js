import {installOpenAIKeyUI} from './openai-image.js';
export function isIPadDevice(nav=globalThis.navigator){return !!nav&&(/iPad/i.test(nav.userAgent??'')||(nav.platform==='MacIntel'&&nav.maxTouchPoints>1));}
// A native disclosure keeps all account controls accessible without crowding navigation.
export function installHeader(doc=document,win=window){
 doc.documentElement.classList.toggle('atelier-ipad',isIPadDevice(win.navigator));
 const settings=doc.getElementById('atelierSettings');
 installOpenAIKeyUI(doc);
 const trigger=doc.getElementById('settingsToggle');
 const close=(restore=false)=>{if(!settings.open)return;settings.open=false;if(restore)trigger.focus();};
 doc.addEventListener('pointerdown',event=>{if(settings.open&&!settings.contains(event.target))close();});
 doc.addEventListener('keydown',event=>{if(settings.open&&event.key==='Escape'){event.preventDefault();close(true);}});
 win.addEventListener('hashchange',()=>close());
 doc.getElementById('museOpen').addEventListener('click',()=>close());
 doc.getElementById('museDialog').addEventListener('close',()=>trigger.focus());
}
