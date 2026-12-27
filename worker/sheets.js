const sheetIdPattern='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const sheetRoutePattern=new RegExp('^/api/tasks/('+sheetIdPattern+')/sheets(?:/('+sheetIdPattern+'))?$');
const sheetMaxRows=100,sheetMaxCols=20,sheetMaxCell=500,sheetMaxBytes=700000;
const sheetAPI='id,title,row_count AS rows,col_count AS cols,rev,updated_at';
function parseSheet(input){
  if(typeof input?.title!=='string'||input.title.length>80||!input.title.trim())return null;
  if(!Number.isInteger(input.rows)||input.rows<1||input.rows>sheetMaxRows||!Number.isInteger(input.cols)||input.cols<1||input.cols>sheetMaxCols)return null;
  if(!input.cells||typeof input.cells!=='object'||Array.isArray(input.cells))return null;
  const cells={};
  const cellOK=key=>{
    const match=typeof key==='string'&&/^([A-T])([1-9][0-9]{0,2})$/.exec(key);
    return match&&+match[2]<=input.rows&&match[1].charCodeAt(0)-64<=input.cols;
  };
  if(!Array.isArray(input.headings)||input.headings.length>input.rows*input.cols||!input.headings.every(cellOK))return null;
  for(const [key,value] of Object.entries(input.cells)){
    if(!cellOK(key)||typeof value!=='string'||value.length>sheetMaxCell)return null;
    if(value!=='')cells[key]=value;
  }
  const layout=sheetLayout(input.layout,input.rows,input.cols,cells);if(!layout)return null;
  return {title:input.title.trim(),rows:input.rows,cols:input.cols,cells,headings:[...new Set(input.headings)],layout};
}
async function sheetRead(request){
  if(!request.body||Number(request.headers.get('Content-Length'))>sheetMaxBytes)return null;
  const reader=request.body.getReader(),decoder=new TextDecoder();
  let bytes=0,raw='';
  for(;;){
    const {value,done}=await reader.read();if(done)break;
    bytes+=value.length;
    if(bytes>sheetMaxBytes){await reader.cancel();return null;}
    raw+=decoder.decode(value,{stream:true});
  }
  return raw+decoder.decode();
}
async function taskSheets(request,u,env,match){
  const [,taskId,id]=match, method=request.method;
  if(!request.headers.get('oai-authenticated-user-id'))return json({error:'Connexion requise.'},401);
  if(!env.DB)return json({error:'Les tableurs sont indisponibles pour le moment.'},503);
  const db=env.DB;
  try{
    if(method==='GET'){
      const {results:parent}=await db.prepare('SELECT id FROM tasks WHERE id=? AND deleted_at IS NULL').bind(taskId).all();
      if(!parent.length)return json({error:'Tâche introuvable.'},404);
      if(!id){
        const {results}=await db.prepare('SELECT '+sheetAPI+' FROM task_sheets WHERE task_id=? AND deleted_at IS NULL ORDER BY updated_at DESC,id').bind(taskId).all();
        return json(results);
      }
      const {results}=await db.prepare('SELECT '+sheetAPI+',cells,headings,layout FROM task_sheets WHERE task_id=? AND id=? AND deleted_at IS NULL').bind(taskId,id).all();
      return results.length?json({...results[0],cells:JSON.parse(results[0].cells),headings:JSON.parse(results[0].headings),layout:JSON.parse(results[0].layout)}):json({error:'Tableur introuvable.'},404);
    }
    if(!((method==='POST'&&!id)||(['PUT','DELETE'].includes(method)&&id)))return json({error:'Action inconnue.'},405);
    if(request.headers.get('Origin')!==u.origin)return json({error:'Origine inattendue.'},403);
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return json({error:'Format inattendu.'},415);
    const raw=await sheetRead(request);
    if(raw===null)return json({error:'Tableur trop volumineux.'},413);
    let input;try{input=JSON.parse(raw);}catch{return json({error:'Format invalide.'},400);}
    if(method!=='POST'&&(!Number.isSafeInteger(input?.rev)||input.rev<1))return json({error:'Version invalide.'},400);
    const parent='EXISTS(SELECT 1 FROM tasks WHERE id=? AND deleted_at IS NULL)';
    const changed='Ce tableur ou sa tâche a changé depuis l’ouverture. Aucun contenu n’a été écrasé.';
    if(method==='DELETE'){
      const result=await db.prepare('UPDATE task_sheets SET deleted_at=?,rev=rev+1 WHERE id=? AND task_id=? AND rev=? AND deleted_at IS NULL AND '+parent)
        .bind(Date.now(),id,taskId,input.rev,taskId).run();
      return result.meta.changes?json({deleted:true}):json({error:changed},409);
    }
    const p=parseSheet(input);if(!p)return json({error:'Vérifie le nom, les dimensions ou le contenu du tableur.'},400);
    const now=Date.now(),cells=JSON.stringify(p.cells),headings=JSON.stringify(p.headings),layout=JSON.stringify(p.layout);
    if(method==='POST'){
      const newId=crypto.randomUUID();
      const result=await db.prepare('INSERT INTO task_sheets(id,task_id,title,row_count,col_count,cells,headings,layout,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE '+parent+' AND (SELECT COUNT(*) FROM task_sheets WHERE task_id=? AND deleted_at IS NULL)<20')
        .bind(newId,taskId,p.title,p.rows,p.cols,cells,headings,layout,now,taskId,taskId).run();
      return result.meta.changes?json({...p,id:newId,rev:1,updated_at:now},201):json({error:'Tâche introuvable ou limite de 20 tableurs atteinte.'},409);
    }
    const result=await db.prepare('UPDATE task_sheets SET title=?,row_count=?,col_count=?,cells=?,headings=?,layout=?,updated_at=?,rev=rev+1 WHERE id=? AND task_id=? AND rev=? AND deleted_at IS NULL AND '+parent+
      (input.layout===undefined?" AND layout IN ('{}','{\"merges\":[],\"widths\":{},\"heights\":{}}')":''))
      .bind(p.title,p.rows,p.cols,cells,headings,layout,now,id,taskId,input.rev,taskId).run();
    return result.meta.changes?json({...p,id,rev:input.rev+1,updated_at:now}):json({error:changed},409);
  }catch{return json({error:'Les tableurs sont indisponibles pour le moment.'},503);}
}
