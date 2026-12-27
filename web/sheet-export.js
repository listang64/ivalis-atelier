import {address,sheetValues,sheetInk} from './sheet-math.js';
const encode=new TextEncoder();
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const types='http://schemas.openxmlformats.org/package/2006/content-types';
const prefix='application/vnd.openxmlformats-officedocument.spreadsheetml.';
export const excelMime=prefix+'sheet';
const xml=x=>String(x).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,'').replace(/[<>&"']/g,t=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[t]));
const doc=x=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+x;
function crc32(data){
  let crc=-1;
  for(const n of data){
    crc^=n;
    for(let b=0;b<8;b++)crc=(crc>>>1)^((0-(crc&1))&0xedb88320);
  }
  return (crc^(-1))>>>0;
}
function zip(entries){
  let offset=0,centralSize=0;
  const chunks=[],records=[];
  const block=(n,fields)=>{
    const bytes=new Uint8Array(n),d=new DataView(bytes.buffer);
    for(const [pos,size,value] of fields)if(size===2)d.setUint16(pos,value,true);else d.setUint32(pos,value,true);
    return bytes;
  };
  for(const [filename,content] of Object.entries(entries)){
    const name=encode.encode(filename), bytes=encode.encode(content), crc=crc32(bytes);
    const h=block(30,[[0,4,0x04034b50],[4,2,20],[12,2,33],[14,4,crc],[18,4,bytes.length],[22,4,bytes.length],[26,2,name.length]]);
    const c=block(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[14,2,33],[16,4,crc],[20,4,bytes.length],[24,4,bytes.length],[28,2,name.length],[42,4,offset]]);
    chunks.push(h,name,bytes);records.push(c,name);
    offset+=h.length+name.length+bytes.length;
    centralSize+=c.length+name.length;
  }
  const total=Object.keys(entries).length;
  return new Blob([...chunks,...records,block(22,[[0,4,0x06054b50],[8,2,total],[10,2,total],[12,4,centralSize],[16,4,offset]])],{type:excelMime});
}
// One Excel format per distinct combination, including cells with a fill but no text.
function excelStyles(){
  const fonts=new Map(),fills=new Map(),formats=new Map();
  const index=(map,value)=>{
    if(!map.has(value))map.set(value,map.size);
    return map.get(value);
  };
  const rgb=color=>'FF'+color.slice(1).toUpperCase();
  for(const type of ['none','gray125'])index(fills,'<fill><patternFill patternType="'+type+'"/></fill>');
  function format(style={},heading=false){
    const fill=style.fill||(heading?'#e3e5e9':null),color=style.color||sheetInk(fill);
    const fontId=index(fonts,'<font>'+((style.bold??heading)?'<b/>':'')+(style.italic?'<i/>':'')+
      (style.underline?'<u/>':'')+(color?'<color rgb="'+rgb(color)+'"/>':'')+'<sz val="11"/><name val="Calibri"/></font>');
    const fillId=fill?index(fills,'<fill><patternFill patternType="solid"><fgColor rgb="'+rgb(fill)+'"/><bgColor indexed="64"/></patternFill></fill>'):0;
    return index(formats,'<xf numFmtId="0" fontId="'+fontId+'" fillId="'+fillId+'" borderId="'+Number(heading)+
      '" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>');
  }
  format();
  const group=(tag,items)=>'<'+tag+' count="'+items.size+'">'+[...items.keys()].join('')+'</'+tag+'>';
  const border=['left','right','top','bottom'].map(side=>'<'+side+' style="thin"><color rgb="FF747985"/></'+side+'>').join('');
  const render=()=>doc('<styleSheet xmlns="'+ns+'">'+group('fonts',fonts)+group('fills',fills)+
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>'+border+'<diagonal/></border></borders>'+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+group('cellXfs',formats)+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  return {format,render};
}
export function excelFile(sheet){
  const formats=excelStyles();
  let tab=Array.from(sheet.title.replace(/[\u0000-\u001F\\/\[\]*?:]/g,' ').trim().replace(/^'+|'+$/g,'')).slice(0,31).join('')||'Feuille';
  if(tab.toLowerCase()==='history')tab='History 1';
  const measure=sheetValues(sheet.cells),rows=[],headings=new Set(sheet.headings??[]);
  const {merges=[],widths={},heights={}}=sheet.layout??{};
  const covered=new Set();
  for(const [r,c,b,e] of merges)for(let i=r;i<=b;i++)for(let j=c;j<=e;j++)if(i!==r||j!==c)covered.add(address(i,j));
  const cols=Array.from({length:sheet.cols},(_,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+(widths[i]?((widths[i]-5)/7).toFixed(2):19)+'" customWidth="1"/>').join('');
  const mergeXML=merges.length?'<mergeCells count="'+merges.length+'">'+merges.map(([r,c,b,e])=>'<mergeCell ref="'+address(r,c)+':'+address(b,e)+'"/>').join('')+'</mergeCells>':'';
  for(let r=0;r<sheet.rows;r++){
    const data=[];
    for(let c=0;c<sheet.cols;c++){
      const a=address(r,c);if(covered.has(a))continue;
      const raw=sheet.cells[a],styleId=formats.format(sheet.layout?.styles?.[a],headings.has(a));
      const style=styleId?' s="'+styleId+'"':'';
      if(raw===undefined||raw===''){if(style)data.push('<c r="'+a+'"'+style+'/>');continue;}
      const v=measure(a);
      if(v.excel&&!v.error){
        data.push('<c r="'+a+'"'+style+'><f>'+xml(v.excel)+'</f><v>'+v.value+'</v></c>');
      }else if(v.excel&&v.error==='#REF!'){
        data.push('<c r="'+a+'"'+style+' t="e"><f>'+xml(v.excel)+'</f><v>#REF!</v></c>');
      }else if(!v.error&&typeof v.value==='number'){
        data.push('<c r="'+a+'"'+style+'><v>'+v.value+'</v></c>');
      }else{
        // Formula-like data outside the supported language is never handed to Excel as a formula.
        data.push('<c r="'+a+'"'+style+' t="inlineStr"><is><t xml:space="preserve">'+xml(raw)+'</t></is></c>');
      }
    }
    if(data.length||heights[r])rows.push('<row r="'+(r+1)+'"'+(heights[r]?' ht="'+heights[r]*.75+'" customHeight="1"':'')+'>'+data.join('')+'</row>');
  }
  return zip({
    '[Content_Types].xml':doc('<Types xmlns="'+types+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+prefix+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+prefix+'worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="'+prefix+'styles+xml"/></Types>'),
    '_rels/.rels':doc('<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+office+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml':doc('<workbook xmlns="'+ns+'" xmlns:r="'+office+'"><sheets><sheet name="'+xml(tab)+'" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'),
    'xl/_rels/workbook.xml.rels':doc('<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+office+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+office+'/styles" Target="styles.xml"/></Relationships>'),
    'xl/styles.xml':formats.render(),
    'xl/worksheets/sheet1.xml':doc('<worksheet xmlns="'+ns+'"><dimension ref="A1:'+address(sheet.rows-1,sheet.cols-1)+'"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="16"/><cols>'+cols+'</cols><sheetData>'+rows.join('')+'</sheetData>'+mergeXML+'</worksheet>')
  });
}
export function excelName(title){
  return (title.trim().replace(/[\x00-\x1F\\/:*?"<>|]+/g,'-').replace(/^[. ]+|[. ]+$/g,'').slice(0,72)||'Tableur')+'.xlsx';
}
