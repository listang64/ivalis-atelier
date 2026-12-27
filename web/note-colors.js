export function normalizeNoteRed(ranges,length){
  if(!Array.isArray(ranges)||ranges.length>2000)return null;
  const sorted=[];
  for(const pair of ranges){
    if(!Array.isArray(pair)||pair.length!==2)return null;
    const [a,b]=pair;
    if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<=a||b>length)return null;
    sorted.push([a,b]);
  }
  sorted.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const out=[];
  for(const [a,b] of sorted){
    const last=out.at(-1);
    if(last&&a<=last[1])last[1]=Math.max(last[1],b);
    else out.push([a,b]);
  }
  return out;
}
export function readNoteRed(raw,length){
  try{return normalizeNoteRed(typeof raw==='string'?JSON.parse(raw):raw,length)??[];}catch{return [];}
}
export function trimNote(raw,ranges){
  const description=raw.trim(), start=raw.length-raw.trimStart().length, end=start+description.length;
  const note_red=[];
  for(const [a,b] of ranges){
    const l=Math.max(a,start),r=Math.min(b,end);
    if(l<r)note_red.push([l-start,r-start]);
  }
  return {description,note_red};
}
export function shiftNoteRed(before,after,ranges,selection){
  if(before===after)return ranges;
  const delta=after.length-before.length;
  let start=0,suffix=0;
  if(selection){
    const [a,b]=selection;
    let left=a,right=b;
    if(a===b&&delta<0){
      if(selection[2]==='deleteContentBackward')left=Math.max(0,a+delta);
      else if(selection[2]==='deleteContentForward')right=Math.min(before.length,b-delta);
    }
    const tail=before.length-right;
    if(left+tail<=after.length&&before.slice(0,left)===after.slice(0,left)&&before.slice(right)===after.slice(after.length-tail)){
      start=left;suffix=tail;
    }else selection=null;
  }
  if(!selection){
    while(start<Math.min(before.length,after.length)&&before[start]===after[start])start++;
    while(suffix<Math.min(before.length,after.length)-start&&before[before.length-1-suffix]===after[after.length-1-suffix])suffix++;
  }
  const oldEnd=before.length-suffix,newEnd=after.length-suffix;
  const out=[];
  for(const [a,b] of ranges){
    if(b<=start)out.push([a,b]);
    else if(a>=oldEnd)out.push([a+delta,b+delta]);
    else{
      if(a<start)out.push([a,start]);
      if(b>oldEnd)out.push([newEnd,b+delta]);
    }
  }
  return normalizeNoteRed(out,after.length)??[];
}
