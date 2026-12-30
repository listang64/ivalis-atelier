// Track unreviewed changes separately for each member. Masks use UTF-16 offsets,
// like String.slice, so punctuation, accents, and emoji are rendered faithfully.
const roles=['nico','ben'];
const fields=['title','details'];
// Firestore documents cannot exceed 1 MiB. Reserve enough space for both
// UTF-16 review masks and metadata even before the first edit.
export const loreDetailsFit=value=>typeof value==='string'&&new TextEncoder().encode(value.trim()).length+2*value.trim().length<=1048576-4096;
export const loreStorageError='Cette fiche dépasse la capacité de stockage. Répartis le texte entre plusieurs idées.';
const tokenize=text=>text.match(/[\p{L}\p{M}\p{N}]+|\s+|[^\p{L}\p{M}\p{N}\s]/gu)??[];
const offsets=tokens=>{let pos=0;return tokens.map(t=>{const start=pos;pos+=t.length;return start;});};
const validMask=(mask,text)=>typeof mask==='string'&&mask.length===text.length&&/^[01]*$/.test(mask)?mask:'0'.repeat(text.length);
function changes(before,after,masks,actor){
 const allA=tokenize(before),allB=tokenize(after),ai=offsets(allA);
 let left=0,right=0;
 while(left<allA.length&&left<allB.length&&allA[left]===allB[left])left++;
 while(right<allA.length-left&&right<allB.length-left&&allA[allA.length-1-right]===allB[allB.length-1-right])right++;
 const a=allA.slice(left,allA.length-right),b=allB.slice(left,allB.length-right);
 // Longest common subsequence of words and punctuation; unchanged tokens retain
 // their existing review marks, while inserted/replaced words belong to this edit.
 const width=b.length+1,cells=(a.length+1)*width;
 // Keep the exact diff for ordinary edits. For an enormous replacement,
 // never allocate a quadratic table: retain the common ends and mark only
 // the changed middle as requiring review.
 if(cells>4_000_000){
  const start=ai[left]??before.length,end=right?ai[allA.length-right]:before.length;
  const middle=b.join('');
  return {masks:Object.fromEntries(roles.map(r=>[r,masks[r].slice(0,start)+(r!==actor?'1':'0').repeat(middle.length)+masks[r].slice(end)])),removed:a.join('').trim().length>0&&!middle.trim()};
 }
 const dp=new Uint16Array(cells);
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)
  dp[i*width+j]=a[i]===b[j]?1+dp[(i+1)*width+j+1]:Math.max(dp[(i+1)*width+j],dp[i*width+j+1]);
 const out=Object.fromEntries(roles.map(r=>[r,[masks[r].slice(0,ai[left]??before.length)]]));let i=0,j=0,removed=false,inserted=false;
 while(i<a.length||j<b.length){
  if(i<a.length&&j<b.length&&a[i]===b[j]){
   for(const r of roles)out[r].push(masks[r].slice(ai[left+i],ai[left+i]+a[i].length));i++;j++;
  }else if(j===b.length||(i<a.length&&dp[(i+1)*width+j]>=dp[i*width+j+1])){
   if(a[i].trim())removed=true;i++;
  }else{
   if(b[j].trim())inserted=true;
   for(const r of roles)out[r].push((r!==actor?'1':'0').repeat(b[j].length));j++;
  }
 }
 if(right)for(const r of roles)out[r].push(masks[r].slice(ai[allA.length-right]));
 return {masks:Object.fromEntries(roles.map(r=>[r,out[r].join('')])),removed:removed&&!inserted};
}
export function nextLoreReview(old,next,votes,actor){
 const priorRound=old.vote_round??0,prior=old.review_changes?.round===priorRound?old.review_changes:null;
 const priorFor=r=>votes[r]&&(votes[r].vote_round??0)===priorRound?null:prior?.[r];
 const result={round:priorRound+1,actor,...Object.fromEntries(roles.map(r=>[r,{removed:priorFor(r)?.removed===true}]))};
 for(const f of fields){
  const before=old[f]??'',after=next[f]??'';
  const masks=Object.fromEntries(roles.map(r=>[r,validMask(priorFor(r)?.[f],before)]));
  const diff=before===after?{masks,removed:false}:changes(before,after,masks,actor);
  for(const r of roles){result[r][f]=diff.masks[r];if(r!==actor&&diff.removed)result[r].removed=true;}
 }
 return result;
}
export async function collectLoreReview(tr,old,next,actor){
 const [nico,ben]=await Promise.all(roles.map(r=>tr.get('lore_votes',old.id+'_'+r)));
 return nextLoreReview(old,next,{nico,ben},actor);
}
export function pendingLoreReview(idea,role,ownRating){
 if(ownRating!==null||idea.review_changes?.round!==(idea.vote_round??0))return null;
 const changes=idea.review_changes?.[role];if(!changes)return null;
 const review={title:validMask(changes.title,idea.title),details:validMask(changes.details,idea.details),removed:changes.removed===true};
 return review.removed||review.title.includes('1')||review.details.includes('1')?review:null;
}
// Opening a fiche and voting are distinct. A receipt acknowledges only the
// exact textual revision that was displayed. Legacy records can still use
// their personal masks without treating every historical idea as new.
export function unreadLoreIdea(idea,role,ownRating,seenRound){
 const round=idea.vote_round??0;
 if(idea.state!=='active'||ownRating!==null||(seenRound??-1)>=round)return false;
 const change=idea.review_changes?.round===round?idea.review_changes:null;
 if(change?.actor==='nico'||change?.actor==='ben')return change.actor!==role;
 if(round===0)return idea.author!==(role==='nico'?'Nico':'Ben');
 return !!pendingLoreReview(idea,role,ownRating);
}
// Never interpret user text as HTML; rendering uses these plain-text runs.
export function reviewRuns(text,mask){
 mask=validMask(mask,text);
 const result=[];for(let i=0;i<text.length;){let j=i+1;while(j<text.length&&mask[j]===mask[i])j++;result.push({text:text.slice(i,j),changed:mask[i]==='1'});i=j;}
 return result;
}
