'use client';
import {useEffect,useRef,useState} from 'react';
import {identityInstruction} from '../shared/identity-instructions.mjs';

export default function IdentityFaceCapture({challenge,file,onChange,disabled}:{challenge:string;file?:File;onChange:(file:File|undefined)=>void;disabled:boolean}){
 const video=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null),recorder=useRef<MediaRecorder|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),mounted=useRef(true),opening=useRef(false);
 const [ready,setReady]=useState(false),[recording,setRecording]=useState(false),[seconds,setSeconds]=useState(0),[error,setError]=useState(''),[preview,setPreview]=useState('');
 function stopCamera(){stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;}
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;if(timer.current)clearTimeout(timer.current);if(recorder.current?.state==='recording')recorder.current.stop();stream.current?.getTracks().forEach(track=>track.stop());};},[]);
 useEffect(()=>{if(!file)return;const url=URL.createObjectURL(file);const id=setTimeout(()=>{if(mounted.current)setPreview(url);},0);return()=>{clearTimeout(id);URL.revokeObjectURL(url);};},[file]);
 useEffect(()=>{if(!recording)return;const id=setInterval(()=>setSeconds(value=>value+1),1000);return()=>clearInterval(id);},[recording]);
 async function openCamera(){
  if(opening.current)return;opening.current=true;setError('');
  try{
   if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('unsupported');
   const source=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:720},height:{ideal:720}},audio:false});
   if(!mounted.current){source.getTracks().forEach(track=>track.stop());return;}
   stopCamera();stream.current=source;onChange(undefined);setPreview('');setReady(true);
   if(video.current){video.current.srcObject=source;await video.current.play();}
  }catch{stopCamera();setReady(false);setError('No pudimos abrir la cámara. Permite su acceso y vuelve a intentarlo. En el teléfono usa HTTPS. También puedes adjuntar un video siguiendo la misma indicación.');}finally{opening.current=false;}
 }
 function record(){
  if(!stream.current||recording)return;setError('');setSeconds(0);
  try{
   const mime=['video/webm;codecs=vp8','video/webm','video/mp4'].find(value=>MediaRecorder.isTypeSupported(value));
   const current=new MediaRecorder(stream.current,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:1800000}),chunks:BlobPart[]=[];recorder.current=current;
   current.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
   current.onerror=()=>{if(mounted.current){setError('No se pudo grabar. Intenta nuevamente.');setRecording(false);setReady(false);}stopCamera();};
   current.onstop=()=>{stopCamera();if(!mounted.current)return;setRecording(false);setReady(false);const blob=new Blob(chunks,{type:current.mimeType});if(!blob.size||blob.size>8*1024*1024){setError('No se pudo guardar el video. Grábalo nuevamente.');return;}onChange(new File([blob],current.mimeType.includes('mp4')?'rostro.mp4':'rostro.webm',{type:current.mimeType}));};
   current.start();setRecording(true);timer.current=setTimeout(()=>{if(current.state==='recording')current.stop();},8000);
  }catch{setError('Este navegador no pudo iniciar la grabación. Prueba con otro navegador o adjunta el video.');setReady(false);stopCamera();}
 }
 return <div className="identity-face-capture"><p id="identity-video-instruction"><strong>{identityInstruction(challenge)}</strong>Graba durante 8 segundos, sin filtros, con buena luz y el rostro descubierto. No necesitas hablar ni escribir en papel.</p><div className="identity-camera"><video ref={video} hidden={!ready} autoPlay muted playsInline aria-label="Vista previa de la cámara"/>{file&&preview&&<video src={preview} controls playsInline preload="metadata" aria-label="Revisar mi video"/>}{!ready&&!file&&<span>Tu rostro debe quedar dentro de la imagen.</span>}</div>{recording?<p role="status">{seconds<2?'Mira al frente':seconds<6?'Gira lentamente hacia el lado indicado':'Vuelve al centro'} · {Math.max(0,8-seconds)} s</p>:<><button type="button" className="secondary-button" disabled={disabled} onClick={()=>void openCamera()}>{file?'Volver a grabar':'Activar cámara'}</button>{ready&&<button type="button" className="save-button" disabled={disabled} onClick={record}>Grabar 8 segundos</button>}</>}{!recording&&<details><summary>¿No puedes grabar desde aquí?</summary><label className="identity-file">Video del rostro<small>Grábate siguiendo la indicación de arriba. WebM o MP4 · 5 a 12 segundos · hasta 8 MB. El equipo revisará el video completo.</small><input type="file" accept="video/webm,video/mp4" capture="user" disabled={disabled} onChange={event=>{stopCamera();setReady(false);onChange(event.target.files?.[0]);}}/></label></details>}{file&&<p>Video listo. Puedes verlo antes de continuar.</p>}{error&&<p role="alert">{error}</p>}</div>;
}
