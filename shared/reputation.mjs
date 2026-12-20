import {moderationNotice} from './moderation-notifications.mjs';
import {randomUUID} from 'node:crypto';

export const TRAJECTORY_REQUIREMENTS={vip:{days:30,reviews:5,recent:2,average:4.5},'vip-plus':{days:90,reviews:15,recent:5,average:4.7}};

export async function notifyReleasedReviews(db,limit=100,userIds=null){
 const client=await db.connect();try{
  await client.query('BEGIN');
  const rows=(await client.query(`SELECT r.id,i.owner_id FROM reviews r JOIN review_invitations i ON i.id=r.invitation_id
   WHERE r.release_notified_at IS NULL AND r.moderation_state='approved' AND r.hidden_at IS NULL AND i.encounter_id IS NOT NULL
   AND ($2::text[] IS NULL OR i.owner_id=ANY($2)) AND review_is_public(r.id)
   ORDER BY r.created_at,r.id LIMIT $1 FOR UPDATE OF r SKIP LOCKED`,[limit,userIds])).rows;
  for(const row of rows){
   await client.query('UPDATE reviews SET release_notified_at=now() WHERE id=$1',[row.id]);
   await moderationNotice(client,row.owner_id,{eventKey:'review-published:'+row.id,kind:'review-published',title:'Tiene una nueva reseña publicada',body:'Una opinión moderada ya cumplió las condiciones de publicación. Puede consultarla en su perfil.',link:'/?section=profile&tab=reputation'});
  }
  await client.query('COMMIT');return rows.length;
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function refreshTrajectory(db,limit=100,userIds=null){
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  const jobs=(await client.query('SELECT user_id FROM reputation_queue WHERE due_at<=now() AND ($2::text[] IS NULL OR user_id=ANY($2)) ORDER BY due_at,user_id LIMIT $1 FOR UPDATE SKIP LOCKED',[limit,userIds])).rows;
  for(const {user_id:id} of jobs){
   const progress=(await client.query('SELECT vip_progress($1) AS value',[id])).rows[0].value;
   if(!progress){await client.query('DELETE FROM reputation_queue WHERE user_id=$1',[id]);continue;}
   const old=(await client.query('SELECT level FROM vip_trajectory_states WHERE user_id=$1 FOR UPDATE',[id])).rows[0];
   await client.query('INSERT INTO vip_trajectory_states(user_id,level) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET level=EXCLUDED.level,checked_at=now()',[id,progress.level]);
   if(old?.level!==progress.level&&(old||progress.level!=='none')){
    const title=progress.level==='none'?'Su reconocimiento VIP está en pausa':progress.level==='vip-plus'?'Obtuvo VIP+ por trayectoria':'Obtuvo VIP por trayectoria';
    await moderationNotice(client,id,{eventKey:`trajectory:${id}:${randomUUID()}`,kind:'trajectory',title,body:progress.level==='none'?'Consulte su progreso y los requisitos vigentes en Reseñas y VIP.':'Su trayectoria cumple los requisitos de reseñas válidas, antigüedad y verificación. Puede consultar el detalle en su perfil.',link:'/?section=profile&tab=reputation'});
   }
   await client.query("UPDATE reputation_queue SET due_at=now()+interval '1 hour' WHERE user_id=$1",[id]);
  }
  await client.query('COMMIT');return jobs.length;
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
