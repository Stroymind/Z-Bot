importScripts('/share-inbox.js');
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(u.origin!==self.location.origin||u.pathname!=='/share-import'||e.request.method!=='POST')return;
 e.respondWith((async()=>{
  try{
   const origin=e.request.headers.get('Origin');
   if(origin&&origin!=='null'&&origin!==self.location.origin)throw new Error('Untrusted source');
   const form=await e.request.formData();
   const file=validateSharedFile(form.get('book'));
   const id=crypto.randomUUID();
   await inbox('readwrite',store=>{const req=store.openCursor();req.onsuccess=()=>{const cursor=req.result;if(cursor){if(cursor.value.created<Date.now()-86400000)cursor.delete();cursor.continue();}};return store.put({file,created:Date.now()},id);});
   return Response.redirect(new URL('/?shared='+encodeURIComponent(id),self.location.origin).href,303);
  }catch(e){return Response.redirect(new URL('/?share_error=1',self.location.origin).href,303);}
 })());
});
