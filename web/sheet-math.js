export const SHEET_LIMITS={rows:100,cols:20,cell:500};
export function address(r,c){return String.fromCharCode(65+c)+(r+1);}
const functions={SUM:'SUM',SOMME:'SUM',AVERAGE:'AVERAGE',MOYENNE:'AVERAGE',MIN:'MIN',MAX:'MAX',COUNT:'COUNT',NB:'COUNT'};
const coordinate=/^[A-T](?:[1-9]\d?|100)$/;
const rowOf=s=>Number(s.slice(1))-1,colOf=s=>s.charCodeAt(0)-65;
export function numberValue(raw){
  const value=raw.trim();
  if(!/^[+-]?(?:(?:0|[1-9]\d*)(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(value))return null;
  const n=Number(value.replace(',','.'));
  return Number.isFinite(n)?n:null;
}
export function parseFormula(raw){
  const source=raw.slice(1).trim().toUpperCase(), tokens=[];
  const match=/\s*(#REF!|[A-Z]+[0-9]+|[A-Z]+|(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?|[+*/^(),;:-])/y;
  while(match.lastIndex<source.length){
    const token=match.exec(source);
    if(!token||tokens.length>=150)return null;
    tokens.push(token[1]);
  }
  let i=0;
  const consume=value=>tokens[i]===value?(i++,true):false;
  const expect=value=>{if(!consume(value))throw 0;};
  function term(){
    if(consume('(')){const value=add();expect(')');return value;}
    const token=tokens[i++];
    if(token==='#REF!')return ['error'];
    if(coordinate.test(token??''))return ['ref',token];
    if(token&&/^(?:\d|\.)/.test(token)&&Number.isFinite(+token))return ['number',+token];
    if(!Object.hasOwn(functions,token))throw 0;
    expect('(');
    const args=[];
    do{
      if(coordinate.test(tokens[i]??'')&&tokens[i+1]===':'){
        const first=tokens[i],end=tokens[i+2];i+=3;
        if(!coordinate.test(end??''))throw 0;
        args.push(['range',first,end]);
      }else args.push(add());
    }while(consume(',')||consume(';'));
    expect(')');
    return [functions[token],...args];
  }
  function unary(){
    if(consume('+'))return ['pos',unary()];
    if(consume('-'))return ['neg',unary()];
    return term();
  }
  function power(){let value=unary();while(consume('^'))value=['^',value,unary()];return value;}
  function product(){let value=power();while(tokens[i]==='*'||tokens[i]==='/'){const op=tokens[i++];value=[op,value,power()];}return value;}
  function add(){let value=product();while(tokens[i]==='+'||tokens[i]==='-'){const op=tokens[i++];value=[op,value,product()];}return value;}
  try{
    const ast=add();if(i!==tokens.length)return null;
    return {ast,excel:tokens.map(t=>Object.hasOwn(functions,t)?functions[t]:t===';'?',':t).join('')};
  }catch{return null;}
}
export function sheetValues(cells){
  const memo=new Map(),active=new Set();
  const fail=text=>{throw {text};};
  const numeric=v=>v===null?0:typeof v==='number'?v:fail('#VALEUR!');
  function cell(id){
    if(memo.has(id))return memo.get(id);
    if(active.has(id)||active.size>150)return {error:'#CYCLE!'};
    const raw=cells[id];
    if(raw===undefined||raw==='')return {value:null};
    if(raw[0]!=='='){
      const value=numberValue(raw);
      const data={value:value??raw};memo.set(id,data);return data;
    }
    const p=parseFormula(raw);
    if(!p){const data={error:'#FORMULE!'};memo.set(id,data);return data;}
    active.add(id);
    let result;
    try{
      const value=numeric(run(p.ast));
      result=Number.isFinite(value)?{value,excel:p.excel}:{error:'#NOMBRE!',excel:p.excel};
    }catch(err){result={error:err?.text??'#FORMULE!',excel:p.excel};}
    active.delete(id);memo.set(id,result);return result;
  }
  function readRef(k){
    const ref=cell(k);
    if(ref.error)fail(ref.error);
    return ref.value;
  }
  function run(node){
    const [op,a,b]=node;
    if(op==='error')fail('#REF!');
    if(op==='number')return a;
    if(op==='ref')return readRef(a);
    if(op==='pos'||op==='neg')return (op==='pos'?1:-1)*numeric(run(a));
    if(['+','-','*','/','^'].includes(op)){
      const lhs=numeric(run(a)),rhs=numeric(run(b));
      if(op==='/'){if(rhs===0)fail('#DIV/0!');return lhs/rhs;}
      if(op==='+')return lhs+rhs;
      if(op==='-')return lhs-rhs;
      if(op==='*')return lhs*rhs;
      return lhs**rhs;
    }
    let sum=0,count=0,min=Infinity,max=-Infinity;
    const include=value=>{
      if(typeof value!=='number')return;
      count++;sum+=value;min=Math.min(min,value);max=Math.max(max,value);
    };
    for(const n of node.slice(1)){
      if(n[0]!=='range'){include(run(n));continue;}
      const r1=rowOf(n[1]),r2=rowOf(n[2]),c1=colOf(n[1]),c2=colOf(n[2]);
      for(let r=Math.min(r1,r2);r<=Math.max(r1,r2);r++)for(let c=Math.min(c1,c2);c<=Math.max(c1,c2);c++)include(readRef(address(r,c)));
    }
    if(op==='COUNT')return count;
    if(op==='MIN')return count?min:0;
    if(op==='MAX')return count?max:0;
    if(op==='SUM')return sum;
    if(!count)fail('#DIV/0!');
    return sum/count;
  }
  return cell;
}
// Keep surviving formula references, merged rectangles and dimensions attached to the moved cells.
export function removeSheetAxis(sheet,axis,index){
  if(!['rows','cols'].includes(axis)||!Number.isInteger(index)||index<0||index>=sheet[axis]||sheet[axis]<=1)return null;
  const row=axis==='rows',axisOf=k=>row?rowOf(k):colOf(k);
  const shift=n=>n>index?n-1:n;
  const withAxis=(key,n)=>row?address(n,colOf(key)):address(rowOf(key),n);
  const move=key=>withAxis(key,shift(axisOf(key)));
  const formula=raw=>{
    if(raw[0]!=='='||!parseFormula(raw))return raw;
    return raw.replace(/(?<![A-Z0-9.])([A-T](?:100|[1-9][0-9]?))(?:\s*:\s*([A-T](?:100|[1-9][0-9]?)))?(?![A-Z0-9])/gi,(_,first,last)=>{
      const a=first.toUpperCase(),start=axisOf(a);
      if(!last)return start===index?'#REF!':move(a);
      const b=last.toUpperCase(),end=axisOf(b);
      if(start===end&&start===index)return '#REF!';
      return withAxis(a,shift(start===index?start+Math.sign(end-start):start))+':'+
        withAxis(b,shift(end===index?end+Math.sign(start-end):end));
    });
  };
  const cells=Object.fromEntries(Object.entries(sheet.cells).filter(([k])=>axisOf(k)!==index).map(([k,v])=>[move(k),formula(v)]));
  const headings=sheet.headings.filter(k=>axisOf(k)!==index).map(move);
  const layout={...sheet.layout},key=row?'heights':'widths',start=row?0:1,end=start+2;
  if(layout.styles)layout.styles=Object.fromEntries(Object.entries(layout.styles).filter(([k])=>axisOf(k)!==index).map(([k,v])=>[move(k),v]));
  layout[key]=Object.fromEntries(Object.entries(layout[key]??{}).filter(([i])=>Number(i)!==index).map(([i,v])=>[shift(Number(i)),v]));
  layout.merges=(layout.merges??[]).flatMap(range=>{
    const m=[...range];
    if(m[start]===index&&m[end]===index)return [];
    m[start]=shift(m[start]===index?index+1:m[start]);
    m[end]=shift(m[end]===index?index-1:m[end]);
    return m[0]===m[2]&&m[1]===m[3]?[]:[m];
  });
  return {...sheet,[axis]:sheet[axis]-1,cells,headings,layout};
}
export function pasteCells(text){
  // Handle TSV copied from Excel, including quoted cells and embedded line breaks.
  const table=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(ch==='"'&&(quoted||cell==='')){
      if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;
    }else if(!quoted&&ch==='\t'){row.push(cell);cell='';}
    else if(!quoted&&(ch==='\r'||ch==='\n')){
      if(ch==='\r'&&text[i+1]==='\n')i++;
      row.push(cell);table.push(row);row=[];cell='';
    }else cell+=ch;
  }
  if(row.length||cell!==''||!table.length){row.push(cell);table.push(row);}
  return table;
}

// A light fill needs a dark default ink. An explicit text colour always wins.
export function sheetInk(fill){
  if(!fill)return '';
  const [r,g,b]=fill.slice(1).match(/../g).map(c=>parseInt(c,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b>.18?'#10121d':'#ffffff';
}
export function applySheetStyle(td,style={},heading=false){
  td.style.backgroundColor=style.fill||'';
  td.style.color=style.color||sheetInk(style.fill);
  td.style.fontWeight=(style.bold??heading)?'bold':'normal';
  td.style.fontStyle=style.italic?'italic':'normal';
  td.style.textDecoration=style.underline?'underline':'none';
}
