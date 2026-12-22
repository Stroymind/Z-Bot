// Native reader background integration. No extra visible controls.
export async function importNative(api,name,blob){
 if(!/\.(epub|pdf|txt|md)$/i.test(name)||!blob.size||blob.size>32*1024*1024)throw Error('不支持的文件');
 const result=await api.importBlob(blob,name,{pdfjsLib:api.pdfjsLib,quiet:true});
 if(!['added','dup'].includes(result?.status)||!result.id)throw Error(result?.reason||'导入失败');
 const book=await api.db.get('books',result.id),file=await api.db.get('files',result.id);
 if(!book||!file)throw Error('书架尚未保存完整文件');
 await api.renderLibrary();await api.openBook(book.id);return book.id;
}
export function start(api){
 if(window.top!==window)return;
 let busy=false;
 const key=()=>localStorage.getItem('zonebooks-device-readkey-v1');
 const receiptKey='zonebooks-import-receipts-v1';
 function receipts(){try{return JSON.parse(localStorage.getItem(receiptKey)||'{}')}catch{return {}}}
 function remember(id,state){const r=receipts();r[id]=state;for(const k of Object.keys(r).slice(0,Math.max(0,Object.keys(r).length-100)))delete r[k];localStorage.setItem(receiptKey,JSON.stringify(r))}
 const report=e=>api.toast(String(e.message||e),3500,null,'',{isError:true});
 async function request(path,k,method='GET',body){
  const options={method,headers:{Authorization:'Bearer '+k},cache:'no-store'};
  if(body){options.headers['Content-Type']='application/json';options.body=JSON.stringify(body)}
  const r=await fetch('/api/inbox/'+path,options);if(!r.ok)throw Error('附件接收暂不可用');return r;
 }
 async function poll(){
  const k=key();if(!k||busy||document.hidden)return;busy=true;
  try{
   await request('register',k,'POST');
   const q=await(await request('queue',k)).json();
   for(const item of q.files||[]){
    if(document.hidden||key()!==k)break;
    const prior=receipts()[item.id];
    if(prior==='pending')continue;
    if(prior==='imported'||prior==='failed'){await request('ack',k,'POST',{id:item.id,success:prior==='imported'});continue}
    try{
     const blob=await(await request('file?id='+encodeURIComponent(item.id),k)).blob();
     remember(item.id,'pending');await importNative(api,item.name,blob);
     remember(item.id,'imported');await request('ack',k,'POST',{id:item.id,success:true});
    }catch(e){if(receipts()[item.id]!=='imported'){remember(item.id,'failed');try{await request('ack',k,'POST',{id:item.id,success:false})}catch{}report(e)}}
   }
  }catch{}finally{busy=false}
 }
 async function deepLink(){
  const p=new URLSearchParams(location.search);
  if(p.has('share_error'))report(Error('分享失败，请通过原版导入功能选择文件'));
  const shared=p.get('shared');
  if(shared&&/^[0-9a-f-]{36}$/i.test(shared)){
   try{
    const db=await new Promise((ok,no)=>{const r=indexedDB.open('zone-books-import-inbox',1);r.onupgradeneeded=()=>r.result.createObjectStore('files');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
    try{
     const rec=await new Promise((ok,no)=>{const r=db.transaction('files').objectStore('files').get(shared);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
     if(!rec||Date.now()-rec.created>86400000)throw Error('共享文件已过期');
     await importNative(api,rec.file.name,rec.file);
     await new Promise((ok,no)=>{const t=db.transaction('files','readwrite');t.objectStore('files').delete(shared);t.oncomplete=ok;t.onerror=()=>no(t.error)});
     p.delete('shared');history.replaceState(history.state,'',location.pathname+'?'+p);
    }finally{db.close()}
   }catch(e){report(e)}
  }
  const book=p.get('book'),format=p.get('format')||'epub';
  if(/^\d+$/.test(book||'')&&['epub','pdf','txt'].includes(format)){
   try{const r=await fetch('/api/book?'+new URLSearchParams({id:book,format}));if(!r.ok)throw Error('电子书暂不可用');await importNative(api,'Gutenberg-'+book+'.'+format,await r.blob());p.delete('book');p.delete('format');history.replaceState(history.state,'',location.pathname+'?'+p)}catch(e){report(e)}
  }
 }
 if('serviceWorker' in navigator)navigator.serviceWorker.register('/share-sw.js',{scope:'/'}).catch(()=>{});
 deepLink().finally(poll);setInterval(poll,15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()});
}
