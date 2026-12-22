const $=id=>document.getElementById(id);
async function finish(approve){
 $('allow').disabled=$('deny').disabled=true;
 try{
  let key=localStorage.getItem('zonebooks-device-readkey-v1');
  if(approve&&!/^[0-9a-f]{64}$/.test(key||'')){
   key=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
   localStorage.setItem('zonebooks-device-readkey-v1',key);
  }
  const response=await fetch('/oauth/consent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({request:$('request').value,key:key||'',approve})});
  const result=await response.json();
  if(!response.ok||!result.redirect)throw new Error('授权已过期，请重新连接插件。');
  const u=new URL(result.redirect);
  if(u.origin!=='https://chatgpt.com'||u.pathname!=='/connector_platform_oauth_redirect')throw new Error('无效回调');
  location.replace(u.href);
 }catch(e){$('message').textContent=e.message;$('allow').disabled=$('deny').disabled=false;}
}
$('allow').onclick=()=>finish(true);$('deny').onclick=()=>finish(false);
