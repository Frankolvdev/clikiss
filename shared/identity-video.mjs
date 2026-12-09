import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import ffmpeg from 'ffmpeg-static';

// Decode locally with no network protocols, strip audio/metadata and bound processing.
export async function normalizeIdentityVideo(input,{minimumDuration=5}={}){
 if(input.length>8*1024*1024||!(input.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))||input.subarray(4,8).toString()==='ftyp'))throw Error('VIDEO_FORMAT');
 const directory=await mkdtemp(path.join(tmpdir(),'clikiss-identity-'));
 try{
  const source=path.join(directory,'input'),output=path.join(directory,'face.mp4');await writeFile(source,input);
  let duration=0;
  await new Promise((resolve,reject)=>{
   const child=spawn(process.env.FFMPEG_PATH||ffmpeg,['-nostdin','-v','error','-protocol_whitelist','file,crypto,data','-threads','1','-i',source,'-map','0:v:0','-t','13','-an','-map_metadata','-1','-vf',"scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=15",'-c:v','libx264','-threads','1','-preset','veryfast','-pix_fmt','yuv420p','-crf','25','-maxrate','2M','-bufsize','4M','-movflags','+faststart','-progress','pipe:1',output],{stdio:['ignore','pipe','ignore'],windowsHide:true});
   let progress='',timedOut=false;const timeout=setTimeout(()=>{timedOut=true;child.kill();},30000);
   child.stdout.on('data',chunk=>{progress=(progress+chunk).slice(-4096);for(const match of progress.matchAll(/out_time_us=(\d+)/g))duration=Math.max(duration,Number(match[1])/1e6);});
   child.on('error',error=>{clearTimeout(timeout);reject(error);});child.on('close',code=>{clearTimeout(timeout);if(code===0&&!timedOut)resolve();else reject(Error(timedOut?'VIDEO_TIMEOUT':'VIDEO_INVALID'));});
  });
  const bytes=await readFile(output);if(duration<minimumDuration||duration>12.5||bytes.length>8*1024*1024)throw Error('VIDEO_DURATION');return bytes;
 }finally{
  if(path.dirname(path.resolve(directory))!==path.resolve(tmpdir())||!path.basename(directory).startsWith('clikiss-identity-'))throw Error('UNSAFE_TEMP_PATH');
  await rm(directory,{recursive:true,force:true});
 }
}
