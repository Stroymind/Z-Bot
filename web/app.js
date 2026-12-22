const $=id=>document.getElementById(id);const frame=$('zone');let ready=false,seq=0,loadPromise=null;const pending=new Map();
function text(n,s){n.textContent=s;return n}function el(t,s,c){const n=document.createElement(t);if(s!==undefined)text(n,s);if(c)n.className=c;return n}
function tab(n){$('readerPane').classList.toggle('show',n==='reader');$('searchPane').classList.toggle('hidden',n==='settings');$('settings').classList.toggle('show',n==='settings');document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.tab===n));if(n==='reader')ensureReader().catch(e=>{text($('fallback'),e.message);$('fallback').classList.add('show')})}
function call(method,params={},transfer=[]){return new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('阅读器未响应：'+method))},20000);pending.set(id,{resolve,reject,timer});frame.contentWindow.postMessage({jsonrpc:'2.0',id,method:'zone_reader/'+method,params},location.origin,transfer)})}
window.addEventListener('message',e=>{if(e.origin!==location.origin||e.source!==frame.contentWindow||e.data?.jsonrpc!=='2.0')return;const msg=e.data,p=pending.get(msg.id);if(!p)return;clearTimeout(p.timer);pending.delete(msg.id);if(msg.error)p.reject(new Error(msg.error.message));else p.resolve(msg.result)});
async function check(){try{const s=await(await fetch('/api/status')).json();text($('installStatus'),s.zone_installed?'Zone Reader 已安装。':'Zone Reader 未安装。');return !!s.zone_installed}catch(e){text($('installStatus'),'服务不可用');return false}}
async function ensureReader(){if(ready)return;if(loadPromise)return loadPromise;loadPromise=(async()=>{if(!await check())throw new Error('阅读器尚未完成部署');$('fallback').classList.remove('show');frame.hidden=false;if(!frame.getAttribute('src'))await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('阅读器加载超时')),30000);frame.addEventListener('load',()=>{clearTimeout(t);resolve()},{once:true});frame.src='/zone/?reader=1&hostOrigin='+encodeURIComponent(location.origin)});const r=await call('handshake',{hostName:'Zone Books',aiComplete:false});if(!r?.tools?.some(x=>x.name==='import_file'))throw new Error('导入桥接不可用');ready=true})().finally(()=>{loadPromise=null});return loadPromise}
async function importBytes(name,bytes){tab('reader');await ensureReader();return call('import_file',{filename:name,bytes},[bytes])}
async function readBook(b,f,btn){btn.disabled=true;const old=btn.textContent;text(btn,'获取中…');try{const r=await fetch('/api/book?'+new URLSearchParams({id:b.id,format:f}));if(!r.ok)throw new Error((await r.json()).error||'书源不可用');await importBytes(b.title+'.'+f,await r.arrayBuffer());text(btn,'已导入')}catch(e){tab('search');text($('status'),e.message);text(btn,old)}finally{btn.disabled=false}}
function render(data){const t=$('results');t.replaceChildren();const books=data.books||[];text($('status'),'找到 '+books.length+' 条记录。'+(Object.keys(data.errors||{}).length?' 部分书源不可用：'+Object.keys(data.errors).join('、'):'')+(!books.length?' 请调整筛选。':''));for(const b of books){const item=el('article',undefined,'book');item.append(el('div',b.readable?'读':'目','symbol'));const i=el('div',undefined,'info');i.append(el('h3',b.title),el('div',[b.author,b.languages?.join('/'),b.year||'年份未记录',b.publisher,b.readable?'可获取电子书':'仅版本目录'].filter(Boolean).join(' · '),'meta'));item.append(i);const a=el('div',undefined,'actions');if(b.readable){for(const f of b.formats){const btn=el('button','读 '+f.toUpperCase());btn.onclick=()=>readBook(b,f,btn);a.append(btn)}}else if(b.catalog_url){const l=el('a','版本详情');l.href=b.catalog_url;l.target='_blank';l.rel='noopener noreferrer';a.append(l)}item.append(a);t.append(item)}}
$('search').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('button');btn.disabled=true;text($('status'),'检索中…');$('results').replaceChildren();try{const r=await fetch('/api/search?'+new URLSearchParams(new FormData(e.target)));const d=await r.json();if(!r.ok)throw new Error(d.error);render(d)}catch(err){text($('status'),err.message)}finally{btn.disabled=false}};
$('import').onclick=()=>$('file').click();$('file').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>32*1024*1024)throw new Error('文件超过 32 MB');await importBytes(f.name,await f.arrayBuffer())}catch(err){tab('search');text($('status'),err.message)}finally{e.target.value=''}};
$('context').onclick=async()=>{try{await ensureReader();const d=await call('get_reading_context');await navigator.clipboard.writeText('请结合我当前的阅读上下文回答：\n'+JSON.stringify(d,null,2));text($('context'),'已复制')}catch(e){text($('context'),'复制失败')}};
$('back').onclick=()=>tab('search');$('check').onclick=check;document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>tab(b.dataset.tab));check();const deep=new URLSearchParams(location.search);if(/^\d+$/.test(deep.get('book')||'')){const f=deep.get('format')||'epub';if(['epub','pdf','txt'].includes(f)){const b=el('button','打开这本书');b.onclick=()=>readBook({id:deep.get('book'),title:'Gutenberg-'+deep.get('book')},f,b);$('results').append(b);text($('status'),'已从书籍链接进入，点击打开。')}}

if('serviceWorker' in navigator)navigator.serviceWorker.register('/share-sw.js',{scope:'/'}).catch(()=>{});
if(deep.get('share_error'))text($('status'),'无法接收共享文件，请使用右上角导入按钮。');
const sharedId=deep.get('shared');
if(sharedId&&/^[0-9a-f-]{36}$/i.test(sharedId)){
 (async()=>{
  try{
   const record=await inbox('readonly',store=>store.get(sharedId));
   if(!record||record.created<Date.now()-86400000)throw new Error('共享文件已过期，请重新分享。');
   const file=validateSharedFile(record.file);
   text($('status'),'收到文件：'+file.name+'。确认后将加入本地书架并打开。');
   const b=el('button','导入并阅读','primary');
   b.onclick=async()=>{b.disabled=true;try{await importBytes(file.name,await file.arrayBuffer());await inbox('readwrite',store=>store.delete(sharedId));history.replaceState(null,'','/');b.remove();}catch(e){tab('search');text($('status'),e.message);b.disabled=false;}};
   $('results').prepend(b);
  }catch(e){text($('status'),e.message);}
 })();
}
