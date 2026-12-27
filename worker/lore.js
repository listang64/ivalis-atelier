const loreCategories=['world','characters','scenarios','other'];
const loreScore=n=>Number.isInteger(n)&&n>=1&&n<=5;
const lorePath=/^\/api\/lore(?:\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}))?$/;
function loreParticipant(request){
  const email=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  if(email==='nico@example.test')return 'Nico';
  if(email==='ben@example.test')return 'Ben';
  return null;
}
async function loreRoute(request,u,env,id,internal={}){
  const user=request.headers.get('oai-authenticated-user-id');
  if(!user)return json({error:'Connecte-toi pour ouvrir le carnet Lore.'},401);
  const author=loreParticipant(request);
  if(!author)return json({error:'Ce carnet est réservé à Nico et Ben.'},403);
  const db=env.DB;
  if(!db)return json({error:'Carnet Lore temporairement indisponible.'},503);
  const {method}=request;
  try{
    if(method==='GET'&&!id){
      const {results}=await db.prepare(`SELECT i.id,i.category,i.title,i.details,i.author,i.state,i.edit_rev,
        COUNT(v.rating) AS vote_count, AVG(v.rating) AS average,
        MAX(CASE WHEN v.voter_id=? THEN v.rating END) AS own_rating
        FROM lore_ideas i JOIN lore_votes v ON v.idea_id=i.id
        WHERE i.state<>'deleted' GROUP BY i.id
        ORDER BY average DESC, vote_count DESC, i.created_at DESC, i.id`).bind(user).all();
      return json({author,ideas:results});
    }
    if(!((method==='POST'&&!id)||(id&&['PATCH','DELETE'].includes(method))))return json({error:'Action inconnue.'},404);
    if(request.headers.get('Origin')!==u.origin)return json({error:'Origine inattendue.'},403);
    if(method==='DELETE'){
      const r=await db.prepare("UPDATE lore_ideas SET state='deleted',edit_rev=edit_rev+1 WHERE id=? AND state<>'deleted'").bind(id).run();
      return r.meta.changes?json({id}):json({error:'Cette idée a déjà été supprimée.'},404);
    }
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))return json({error:'Format inattendu.'},415);
    const reader=request.body?.getReader();
    if(!reader)return json({error:'Saisie manquante.'},400);
    const decoder=new TextDecoder();let raw='',size=0;
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>24000){await reader.cancel();return json({error:'Idée trop longue.'},413);}
      raw+=decoder.decode(value,{stream:true});
    }
    let input;try{input=JSON.parse(raw+decoder.decode());}catch{return json({error:'Format invalide.'},400);}
    if(!input||typeof input!=='object'||Array.isArray(input))return json({error:'Format invalide.'},400);
    if(method==='POST'){
      const {category,title,details,rating}=input;
      if(!loreCategories.includes(category)||typeof title!=='string'||!title.trim()||title.length>100||
        typeof details!=='string'||details.length>4000||!loreScore(rating))
        return json({error:'Choisis une rubrique, saisis un titre et donne ta note de 1 à 5.'},400);
      const idea=internal.createId??crypto.randomUUID();
      if(internal.createId){const {results}=await db.prepare("SELECT id FROM lore_ideas WHERE id=?").bind(idea).all();if(results.length)return json({error:"Cette référence de création a déjà été utilisée.",id:idea},409);}
      await db.batch([
        db.prepare('INSERT INTO lore_ideas (id,category,title,details,author,created_at) VALUES (?,?,?,?,?,?)')
          .bind(idea,category,title.trim(),details.trim(),author,Date.now()),
        db.prepare('INSERT INTO lore_votes (idea_id,voter_id,rating) VALUES (?,?,?)').bind(idea,user,rating)
      ]);
      return json({id:idea},201);
    }
    if(input.action==='vote'&&loreScore(input.rating)){
      const r=await db.prepare(`INSERT INTO lore_votes (idea_id,voter_id,rating)
        SELECT id,?,? FROM lore_ideas WHERE id=? AND state='active'
        ON CONFLICT(idea_id,voter_id) DO UPDATE SET rating=excluded.rating`).bind(user,input.rating,id).run();
      return r.meta.changes?json({id}):json({error:'Cette idée n’est plus ouverte au vote.'},409);
    }
    if(['archive','restore'].includes(input.action)){
      const archiving=input.action==='archive';
      const r=await db.prepare('UPDATE lore_ideas SET state=?,edit_rev=edit_rev+1 WHERE id=? AND state=?')
        .bind(archiving?'archived':'active',id,archiving?'active':'archived').run();
      return r.meta.changes?json({id}):json({error:'Cette idée a déjà changé d’état.'},409);
    }
    return json({error:'Choisis une note entière de 1 à 5.'},400);
  }catch{return json({error:'Carnet Lore temporairement indisponible. Réessaie.'},503);}
}
