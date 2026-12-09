import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import ffmpeg from 'ffmpeg-static';
import {normalizeIdentityVideo} from '../shared/identity-video.mjs';
import {IDENTITY_CAPTURE_MS,identityCapturePhase,identityInstruction} from '../shared/identity-instructions.mjs';

async function clip(seconds,webm=false){const {stdout}=await promisify(execFile)(process.env.FFMPEG_PATH||ffmpeg,['-v','error','-f','lavfi','-i','testsrc2=size=320x320:rate=15','-t',String(seconds),'-an','-c:v',webm?'libvpx':'libx264',...(webm?['-deadline','realtime']:['-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov']),'-f',webm?'webm':'mp4','pipe:1'],{encoding:'buffer',maxBuffer:8*1024*1024,windowsHide:true});return stdout;}
test('private identity capture accepts short MP4/WebM but rejects photos, malformed, oversized, too short and too long video',async()=>{
 for(const webm of [false,true]){const normalized=await normalizeIdentityVideo(await clip(8,webm));assert.equal(normalized.subarray(4,8).toString(),'ftyp');assert(normalized.length<8*1024*1024);}
 await assert.rejects(normalizeIdentityVideo(Buffer.from('not a video')));
 await assert.rejects(normalizeIdentityVideo(Buffer.from('0000ftypcorrupt')));
 await assert.rejects(normalizeIdentityVideo(Buffer.alloc(8*1024*1024+1)));
 await assert.rejects(normalizeIdentityVideo(await clip(1)));
 await assert.rejects(normalizeIdentityVideo(await clip(14)));
 await assert.rejects(normalizeIdentityVideo(await clip(8),{minimumDuration:9.5}));
 assert.equal((await normalizeIdentityVideo(await clip(10),{minimumDuration:9.5})).subarray(4,8).toString(),'ftyp');
 assert.match(identityInstruction('CLIKISS-A0'),/izquierda/);assert.match(identityInstruction('CLIKISS-A1'),/derecha/);
});
test('ten-second capture explicitly guides both directions at fixed elapsed-time boundaries',()=>{
 assert.equal(IDENTITY_CAPTURE_MS,10000);
 assert.equal(identityCapturePhase(0).direction,'center');assert.equal(identityCapturePhase(1999).direction,'center');assert.equal(identityCapturePhase(2000).direction,'right');assert.equal(identityCapturePhase(4999).direction,'right');assert.equal(identityCapturePhase(5000).direction,'left');assert.equal(identityCapturePhase(7999).direction,'left');assert.equal(identityCapturePhase(8000).direction,'center');assert.equal(identityCapturePhase(10000).direction,'center');assert.match(identityInstruction('QA'),/derecha.*izquierda/);
});
