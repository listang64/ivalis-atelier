// Storage categories stay unchanged so existing ideas, links, votes and MCP
// clients keep their identity. The three world types share one visible map.
export const capitalizeLoreTitle=value=>String(value??'').replace(/^([^\p{L}]*)(\p{L})/u,(_,prefix,letter)=>prefix+letter.toLocaleUpperCase('fr-FR'));
export const worldTypes=['world','monsters','characters'];
export const loreGroup=kind=>worldTypes.includes(kind)?'world':kind;
export const sameLoreGroup=(a,b)=>loreGroup(a)===loreGroup(b);
export const loreTypeLabel={world:'Monde',monsters:'Créatures',characters:'Personnages',scenarios:'Scénarios',other:'Autre'};
export const loreTileDimensions=kind=>kind==='monsters'?{w:148,h:148,shape:'circle'}:kind==='characters'?{w:224,h:180,shape:'hexagon'}:{w:224,h:128,shape:'rect'};

// A single parent per idea. Old undirected links are kept in storage for
// reversibility; only an unassigned idea may inherit one. The explicit
// parent_id (including null) always wins over a historical association.
export const isLoreNucleus=i=>i.category==='world'&&i.title?.trim().toUpperCase()==='IVALIS';
export function loreParentMap(ideas,links=[]){
 const byId=new Map(ideas.map(i=>[i.id,i])),parents=new Map(),fixed=new Set();
 const fits=(child,parent)=>{const a=byId.get(child),b=byId.get(parent);return a&&b&&a.id!==b.id&&a.state===b.state&&sameLoreGroup(a.category,b.category)&&!isLoreNucleus(a);};
 const acyclic=(child,parent)=>{const visited=new Set([child]);for(let p=parent;p;p=parents.get(p)){if(visited.has(p))return false;visited.add(p);}return true;};
 const sorted=[...ideas].sort((a,b)=>a.created_at-b.created_at||a.id.localeCompare(b.id));
 for(const i of sorted)if(Object.hasOwn(i,'parent_id')||isLoreNucleus(i)){fixed.add(i.id);if(fits(i.id,i.parent_id)&&acyclic(i.id,i.parent_id))parents.set(i.id,i.parent_id);}
 for(const l of [...links].sort((a,b)=>(a.created_at??0)-(b.created_at??0)||a.from.localeCompare(b.from)||a.to.localeCompare(b.to))){
   const [child,parent]=byId.has(l.to)&&isLoreNucleus(byId.get(l.to))?[l.from,l.to]:[l.to,l.from];if(!fixed.has(child)&&!parents.has(child)&&fits(child,parent)&&acyclic(child,parent))parents.set(child,parent);
 }
 return parents;
}
// A group is one closed triangle on the map: a direct child of the IVALIS
// nucleus with all its descendants, or a whole independent constellation.
// An idea without any linked idea stays an ordinary tile.
export function loreGroups(ideas){
 const parents=loreParentMap(ideas),nuclei=new Set(ideas.filter(isLoreNucleus).map(i=>i.id)),groups=new Map();
 for(const i of [...ideas].sort((a,b)=>a.created_at-b.created_at||a.id.localeCompare(b.id))){
  if(nuclei.has(i.id))continue;
  let root=i.id;while(parents.has(root)&&!nuclei.has(parents.get(root)))root=parents.get(root);
  if(!groups.has(root))groups.set(root,{id:root,ids:[]});groups.get(root).ids.push(i.id);
 }
 const byId=new Map(ideas.map(i=>[i.id,i]));
 // Golden-angle steps keep every group on its own hue, tied to its creation.
 return [...groups.values()].filter(g=>g.ids.length>1).sort((a,b)=>byId.get(a.id).created_at-byId.get(b.id).created_at||a.id.localeCompare(b.id)).map((g,n)=>({...g,hue:Math.round((262+n*137.508)%360),light:[56,64,49][n%3]}));
}
// Follow only the effective single-parent tree of the current view.
export function loreBranch(ideas,id){
 const root=ideas.find(i=>i.id===id);if(!root||root.state==='deleted')return [];
 const children=new Map();for(const i of ideas)if(i.state===root.state&&sameLoreGroup(i.category,root.category)&&i.parent_id){const kids=children.get(i.parent_id)??[];kids.push(i);children.set(i.parent_id,kids);}
 const out=[root],seen=new Set([id]);for(let at=0;at<out.length;at++)for(const child of children.get(out[at].id)??[]){if(seen.has(child.id))continue;seen.add(child.id);out.push(child);}
 return out;
}
// Breadcrumbs follow the same effective parent tree as the current map.
export function loreAncestry(ideas,id){
 const byId=new Map(ideas.map(i=>[i.id,i])),root=byId.get(id),seen=new Set(),path=[];
 for(let i=root;i&&i.state===root.state&&sameLoreGroup(i.category,root.category)&&!seen.has(i.id);i=byId.get(i.parent_id)){seen.add(i.id);path.unshift(i);}
 return path;
}
export function loreBranchSnapshot(branch){return branch.map(i=>({id:i.id,rev:i.edit_rev,parent_id:i.parent_id??null})).sort((a,b)=>a.id.localeCompare(b.id));}
export function parentCandidates(idea,ideas,layout){
 const byId=new Map(ideas.map(i=>[i.id,i])),pos=new Map((layout?.boxes??[]).map(b=>[b.idea.id,b])),a=pos.get(idea.id);
 const descendant=i=>{const seen=new Set();for(let x=i;x?.parent_id&&!seen.has(x.id);x=byId.get(x.parent_id)){seen.add(x.id);if(x.parent_id===idea.id)return true;}return false;};
 const distance=i=>{const b=pos.get(i.id);return a&&b?Math.hypot(a.x-b.x,a.y-b.y):Infinity;};
 return ideas.filter(i=>i.id!==idea.id&&i.state==='active'&&sameLoreGroup(i.category,idea.category)&&!descendant(i)).sort((a,b)=>distance(a)-distance(b)||a.title.localeCompare(b.title,'fr')||a.id.localeCompare(b.id));
}
