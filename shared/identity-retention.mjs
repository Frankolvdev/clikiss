export async function purgeIdentityEvidence(db){
 const client=await db.connect();try{
  await client.query('BEGIN');
  const rows=(await client.query('SELECT id FROM identity_submissions WHERE purged_at IS NULL AND purge_after<now() ORDER BY purge_after LIMIT 100 FOR UPDATE SKIP LOCKED')).rows;
  if(rows.length){const ids=rows.map(row=>row.id);
   await client.query("UPDATE identity_submissions SET status=CASE WHEN status IN ('draft','pending') THEN 'resubmit' ELSE status END,revision=revision+1,reason=CASE WHEN status IN ('draft','pending') THEN 'El plazo de la solicitud venció. Envía nuevas evidencias.' ELSE reason END,details_encrypted=NULL,purged_at=now() WHERE id=ANY($1::uuid[])",[ids]);
   await client.query('DELETE FROM identity_documents WHERE submission_id=ANY($1::uuid[])',[ids]);
   await client.query("UPDATE identity_verifications SET status='review',is_adult=false,valid_until=NULL,updated_at=now() WHERE provider='manual' AND session_id=ANY($1::uuid[])",[ids]);
   for(const id of ids)await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES(NULL,'identity.evidence-purge',$1,'{}')",[id]);
  }
  await client.query('COMMIT');return rows.length;
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
