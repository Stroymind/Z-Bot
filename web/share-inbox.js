const DB='zone-books-import-inbox';
const STORE='files';
const LIMIT=32*1024*1024;
function openInbox(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore(STORE);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function inbox(mode,fn){const db=await openInbox();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,mode),r=fn(tx.objectStore(STORE));tx.oncomplete=()=>resolve(r?.result);tx.onabort=tx.onerror=()=>reject(tx.error||new Error('Inbox unavailable'));});}finally{db.close()}}
function validateSharedFile(file){if(!file||typeof file.name!=='string'||!/\.(epub|pdf|txt|md)$/i.test(file.name)||!file.size||file.size>LIMIT)throw new Error('请分享不超过 32 MB 的 EPUB、PDF、TXT 或 Markdown 文件。');return file;}
