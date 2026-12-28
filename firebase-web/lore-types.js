// Storage categories stay unchanged so existing ideas, links, votes and MCP
// clients keep their identity. The three world types share one visible map.
export const worldTypes=['world','monsters','characters'];
export const loreGroup=kind=>worldTypes.includes(kind)?'world':kind;
export const sameLoreGroup=(a,b)=>loreGroup(a)===loreGroup(b);
export const loreTypeLabel={world:'Monde',monsters:'Monstres',characters:'Personnages',scenarios:'Scénarios',other:'Autre'};
export const loreTileDimensions=kind=>kind==='monsters'?{w:176,h:176,shape:'circle'}:kind==='characters'?{w:224,h:180,shape:'diamond'}:{w:224,h:128,shape:'rect'};
