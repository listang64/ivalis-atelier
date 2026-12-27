export const dimensionLimits={width:[70,480],height:[40,240]};

export function sheetLayout(layout,rows,cols,cells){
  if(layout===undefined)return {merges:[],widths:{},heights:{}};
  if(!layout||typeof layout!=='object'||Array.isArray(layout))return null;
  const {merges=[],widths={},heights={},name=''}=layout;
  if(typeof name!=='string'||name.length>80)return null;
  if(!Array.isArray(merges)||merges.length>Math.floor(rows*cols/2))return null;
  const dimensions=(values,count,[min,max])=>{
    if(!values||typeof values!=='object'||Array.isArray(values))return null;
    for(const [index,n] of Object.entries(values)){
      if(!/^(0|[1-9][0-9]*)$/.test(index)||Number(index)>=count||!Number.isInteger(n)||n<min||n>max)return null;
    }
    return values;
  };
  if(!dimensions(widths,cols,dimensionLimits.width)||!dimensions(heights,rows,dimensionLimits.height))return null;
  const styles=layout.styles??{};
  if(typeof styles!=='object'||Array.isArray(styles))return null;
  for(const [key,style] of Object.entries(styles)){
    const pos=/^([A-T])([1-9]\d{0,2})$/.exec(key);
    if(!pos||pos[1].charCodeAt(0)-64>cols||+pos[2]>rows||!style||typeof style!=='object'||Array.isArray(style))return null;
    for(const [property,value] of Object.entries(style)){
      if(property==='fill'||property==='color'){
        if(typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))return null;
      }else if(!['bold','italic','underline'].includes(property)||typeof value!=='boolean')return null;
    }
  }
  const occupied=new Set();
  for(const merge of merges){
    if(!Array.isArray(merge)||merge.length!==4||!merge.every(Number.isInteger))return null;
    const [r,c,b,e]=merge;
    if(r<0||c<0||b>=rows||e>=cols||r>b||c>e||(r===b&&c===e))return null;
    for(let i=r;i<=b;i++)for(let j=c;j<=e;j++){
      const key=String.fromCharCode(65+j)+(i+1);
      if(occupied.has(key)||((i!==r||j!==c)&&cells[key]))return null;
      occupied.add(key);
    }
  }
  return {merges,widths,heights,...(Object.keys(styles).length?{styles}:{}),...(name.trim()?{name:name.trim()}:{})};
}
