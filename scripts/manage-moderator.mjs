import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { initializeModeration } from '../server/music-moderation.mjs';

// Trusted host operation only. No HTTP endpoint or registration field grants this role.
export function manageModerator({action,email,dataDir=process.env.DATA_DIR||'data/aftertake',now=()=>new Date().toISOString()}) {
  if(!['grant','revoke'].includes(action))throw new Error('Action must be grant or revoke.');
  if(typeof email!=='string'||!email.trim()||email.includes('*'))throw new Error('An exact existing account email is required.');
  const file=join(resolve(dataDir),'music.sqlite');
  if(!existsSync(file))throw new Error('Existing Aftertake database not found. Start the application and create the account first.');
  const db=new DatabaseSync(file);
  try{
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    initializeModeration(db);
    const user=db.prepare('SELECT id,email FROM artists WHERE email=? AND is_demo=0').get(email.trim().toLowerCase());
    if(!user)throw new Error('No existing non-demo account matches this exact email. No role was changed.');
    db.exec('BEGIN IMMEDIATE');
    try{
      const at=now();
      const result=action==='grant'?db.prepare('INSERT OR IGNORE INTO music_moderators (artist_id,granted_at) VALUES (?,?)').run(user.id,at):db.prepare('DELETE FROM music_moderators WHERE artist_id=?').run(user.id);
      if(result.changes)db.prepare('INSERT INTO music_moderator_events (id,artist_id,action,created_at) VALUES (?,?,?,?)').run(randomUUID(),user.id,action,at);
      db.exec('COMMIT');return {artistId:user.id,email:user.email,isModerator:action==='grant',changed:!!result.changes};
    }catch(error){db.exec('ROLLBACK');throw error;}
  }finally{db.close();}
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const [action,...args]=process.argv.slice(2);const options={action};
    if(args.length%2)throw new Error('Usage: node --env-file-if-exists=.env scripts/manage-moderator.mjs grant|revoke --email exact@example.com [--data-dir path]');
    for(let index=0;index<args.length;index+=2){
      const key={'--email':'email','--data-dir':'dataDir'}[args[index]];
      if(!key||options[key]!==undefined)throw new Error('Unknown or duplicate option. Use --email and optionally --data-dir.');
      options[key]=args[index+1];
    }
    console.log(JSON.stringify(manageModerator(options),null,2));
  }catch(error){console.error(error.message);process.exitCode=1;}
}
