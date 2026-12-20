import {createServer} from 'node:net';
import {spawn,execFile} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';

export async function localStage2Server(extraEnv={}){
 const probe=createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const origin=`http://127.0.0.1:${port}`,config=await readFile('tsconfig.json','utf8');let log='',child,retried=false;
 const launch=()=>{const processChild=spawn(process.execPath,[...(extraEnv.QA_PAYPAL_ORIGIN?['--import','./scripts/qa-paypal-fetch.mjs']:[]),'node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port',String(port)],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_ENV:'development',CLIKISS_QA_BUILD:'true',APP_URL:origin,NEXT_TELEMETRY_DISABLED:'1',...extraEnv}});for(const stream of [processChild.stdout,processChild.stderr])stream.on('data',data=>{log=(log+data).slice(-40000);});return processChild;};
 const stop=async()=>{try{if(child?.exitCode===null){if(process.platform==='win32')await new Promise((resolve,reject)=>execFile('taskkill',['/pid',String(child.pid),'/t','/f'],{windowsHide:true,timeout:10000},error=>{
  if(!error||child.exitCode!==null)return resolve();
  try{process.kill(child.pid,0);}catch(probeError){if(probeError.code==='ESRCH')return resolve();}
  reject(error);
 }));else{child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));}}}finally{await mkdir('.data/qa/stage2',{recursive:true});await writeFile('.data/qa/stage2/server.log',log);await writeFile('tsconfig.json',config);}};
 child=launch();
 try{let healthy=0;for(let attempt=0;attempt<160;attempt++){
  if(child.exitCode!==null){if(!retried&&log.includes('This command stopped to show the upgrade recommendation.')){retried=true;child=launch();healthy=0;}else throw Error('QA server exited before ready.');}
  try{if((await fetch(origin+'/api/health',{signal:AbortSignal.timeout(1500)})).ok){if(!healthy)healthy=Date.now();if(Date.now()-healthy>3000)return {origin,stop};}else healthy=0;}catch{healthy=0;}
  await new Promise(resolve=>setTimeout(resolve,250));
 }throw Error('QA server did not become stable.');}catch(error){await stop();throw error;}
}
