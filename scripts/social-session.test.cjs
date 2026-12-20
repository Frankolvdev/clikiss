const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createRuntime}=require('./test-runtime.cjs');

function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
function record(postIds=[]){return {profileId:'me',posts:postIds.map(id=>({id,caption:id,kind:'photo',story:false,createdAt:1})),invitations:[],reviews:[]};}
function socialRuntime(api,overrides={}){
 const modules={
  './api-client':{api,send:(path,data)=>api(path,{method:'POST',body:JSON.stringify(data)})},
  './photo-face-consent':{requestPublicationDeclaration:async()=>({emails:[],ownerConfirmed:true})},
  './publication-access':{ensurePublicationAccess:async()=>true,PublicationAccessDeferred:class extends Error{}},
  ...overrides,
 };
 return createRuntime({FormData,setTimeout,require:name=>{if(!(name in modules))throw Error('Unexpected dependency: '+name);return modules[name];}}).load('social-store');
}
const outcome=promise=>promise.then(value=>({value}),error=>({error}));

test('an old account update cannot delete the new account posts when both reads finish together',async()=>{
 const oldRead=deferred(),newRead=deferred(),writes=[];let reads=0;
 const store=socialRuntime((path,options={})=>{
  if(path==='social/me')return reads++===0?oldRead.promise:newRead.promise;
  writes.push({path,method:options.method});return Promise.resolve({ok:true});
 });
 const staleUpdate=outcome(store.updateSocialRecord('me',value=>({...value,posts:[]})));
 store.clearSocialCache();const freshRead=store.readSocialRecord('me');
 oldRead.resolve(record(['account-a-post']));newRead.resolve(record(['account-b-post']));
 const [stale]=await Promise.all([staleUpdate,freshRead]);
 assert.deepEqual(writes,[],'An operation started in account A must never delete a post belonging to account B.');
 assert.match(stale.error?.message??'',/sesión cambió/);
});

test('a record copied from a previous session cannot be saved after switching accounts',async()=>{
 let current=record(['account-a-post']);const writes=[];
 const store=socialRuntime((path,options={})=>{if(path==='social/me')return Promise.resolve(current);writes.push({path,method:options.method});return Promise.resolve({ok:true});});
 const old=await store.readSocialRecord('me'),stale={...old,posts:[]};
 store.clearSocialCache();current=record(['account-b-post']);await store.readSocialRecord('me');
 await assert.rejects(store.writeSocialRecord(stale),/sesión cambió/);assert.deepEqual(writes,[]);
});

test('switching sessions during a deletion stops the remaining operations and preserves the new cache',async()=>{
 const pendingDelete=deferred(),started=deferred(),writes=[];let current=record(['a-first','a-second']);
 const store=socialRuntime((path,options={})=>{if(path==='social/me')return Promise.resolve(current);writes.push({path,method:options.method});started.resolve();return pendingDelete.promise;});
 const old=await store.readSocialRecord('me'),pending=outcome(store.writeSocialRecord({...old,posts:[]}));await started.promise;
 store.clearSocialCache();current=record(['b-post']);const fresh=await store.readSocialRecord('me');pendingDelete.resolve({ok:true});
 assert.match((await pending).error?.message??'',/sesión cambió/);assert.deepEqual(writes,[{path:'posts/a-first',method:'DELETE'}]);
 await store.writeSocialRecord({...fresh});assert.equal(writes.length,1,'The new account cache must survive the old operation completing.');
});

for(const phase of ['publication access','participant declaration']){
 test('a pending '+phase+' cannot continue uploading under a new session',async()=>{
  const pause=deferred(),started=deferred(),writes=[];let current=record();
  const store=socialRuntime((path,options={})=>{if(path==='social/me')return Promise.resolve(current);writes.push({path,method:options.method});return Promise.resolve({id:'asset',status:'ready'});},{
   './publication-access':{PublicationAccessDeferred:class extends Error{},ensurePublicationAccess:()=>{if(phase==='publication access'){started.resolve();return pause.promise;}return Promise.resolve(true);}},
   './photo-face-consent':{requestPublicationDeclaration:()=>{started.resolve();return pause.promise;}},
  });
  const base=await store.readSocialRecord('me'),pending=outcome(store.writeSocialRecord({...base,posts:[{...record(['new-post']).posts[0],media:new Blob(['image'])}]}));await started.promise;
  store.clearSocialCache();current=record(['b-post']);await store.readSocialRecord('me');pause.resolve(phase==='publication access'?true:{emails:[],ownerConfirmed:true});
  assert.match((await pending).error?.message??'',/sesión cambió/);assert.deepEqual(writes,[]);
 });
}

test('an upload completed after a session change cannot create a post in the new account',async()=>{
 const uploaded=deferred(),started=deferred(),writes=[];let current=record();
 const store=socialRuntime((path,options={})=>{if(path==='social/me')return Promise.resolve(current);writes.push({path,method:options.method});if(path==='media'){started.resolve();return uploaded.promise;}return Promise.resolve({ok:true});});
 const base=await store.readSocialRecord('me'),pending=outcome(store.writeSocialRecord({...base,posts:[{...record(['a-post']).posts[0],media:new Blob(['image'])}]}));await started.promise;
 store.clearSocialCache();current=record(['b-post']);await store.readSocialRecord('me');uploaded.resolve({id:'uploaded-in-a',status:'ready'});
 assert.match((await pending).error?.message??'',/sesión cambió/);assert.deepEqual(writes,[{path:'media',method:'POST'}]);
});

test('the current session can publish and reuse a copied snapshot without duplicate uploads',async()=>{
 const writes=[],store=socialRuntime((path,options={})=>{if(path==='social/me')return Promise.resolve(record());writes.push({path,method:options.method});return Promise.resolve(path==='media'?{id:'asset',status:'ready'}:{ok:true});});
 const base=await store.readSocialRecord('me'),next={...base,posts:[{...record(['post']).posts[0],media:new Blob(['image'])}]};
 await store.writeSocialRecord(next);await store.writeSocialRecord({...next});
 assert.deepEqual(writes,[{path:'media',method:'POST'},{path:'posts',method:'POST'}]);
 assert.equal(JSON.parse(JSON.stringify(next)).profileId,'me');
});

test('switching accounts closes a pending participant declaration and clears its entered data',async()=>{
 const elements=[];
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.open=false;}
  setAttribute(){}append(...children){this.children.push(...children);}focus(){}
  showModal(){this.open=true;}close(){this.open=false;this.onclose?.();}
  remove(){this.removed=true;}
 }
 const document={createElement:tag=>{const element=new Element(tag);elements.push(element);return element;},body:new Element('body')};
 const modules={
  './api-client':{api:async()=>record(),send:async()=>({ok:true})},
  './publication-access':{ensurePublicationAccess:async()=>true,PublicationAccessDeferred:class extends Error{}},
 };
 const runtime=createRuntime({document,FormData,setTimeout,require:name=>name==='./photo-face-consent'?runtime.load('photo-face-consent'):modules[name]});
 const store=runtime.load('social-store'),declaration=runtime.load('photo-face-consent');
 const pending=declaration.requestPublicationDeclaration(),dialog=elements.find(element=>element.tag==='dialog');
 elements.find(element=>element.tag==='textarea').value='old-account@example.test';assert.equal(dialog.open,true);
 store.clearSocialCache();assert.equal(await pending,null);assert.equal(dialog.open,false);assert.equal(dialog.removed,true);assert.equal(elements.find(element=>element.tag==='textarea').value,'');
});
