import {CommerceError} from './commerce-catalog.mjs';

export async function updateVisibilitySettings(client,value){
 const current=(await client.query('SELECT * FROM visibility_settings WHERE id FOR UPDATE')).rows[0];
 if(!current||current.revision!==value.revision)throw new CommerceError('SETTINGS_CHANGED','La configuración cambió. Actualice antes de guardar.',409);
 if(current.enabled&&(!value.enabled||value.boostExtra<Number(current.boost_extra))){
  const active=await client.query("SELECT 1 FROM wallet_entitlements WHERE benefit='featured' AND expires_at>clock_timestamp() LIMIT 1");
  if(active.rowCount)throw new CommerceError('ACTIVE_PROMOTIONS','Hay destacados pagados vigentes. Espere a que terminen o reembolse esos beneficios antes de apagar o reducir su visibilidad.',409);
 }
 await client.query('UPDATE visibility_settings SET enabled=$1,boost_extra=$2,free_percent=$3,rotation_minutes=$4,revision=revision+1,updated_at=now() WHERE id',[value.enabled,value.boostExtra,value.freePercent,value.rotationMinutes]);
 return {ok:true};
}
