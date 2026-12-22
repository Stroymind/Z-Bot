"""Scoped OAuth PKCE pairing for the browser's private file inbox."""
import base64, hashlib, hmac, html, json, os, re, secrets, threading, time, urllib.parse
import attachment_inbox as inbox
BASE='https://zone-books-v2.onrender.com'
RESOURCE=BASE+'/mcp'
REDIRECT='https://chatgpt.com/connector_platform_oauth_redirect'
SCOPE='ebooks:import'
LOCK=threading.RLock()
REQUESTS={}
CODES={}
USED={}
MAX=256
def now():return int(time.time())
def b64(b):return base64.urlsafe_b64encode(b).rstrip(b'=').decode('ascii')
def unb64(s):return base64.urlsafe_b64decode(s+'='*((-len(s))%4))
def secret():
    v=os.environ.get('ZONE_OAUTH_SIGNING_KEY','')
    if not re.fullmatch('[0-9a-f]{64}',v):raise ValueError('OAuth not configured')
    return bytes.fromhex(v)
def sign(kind,claims,ttl):
    body=b64(json.dumps(dict(claims,kind=kind,iss=BASE,aud=RESOURCE,exp=now()+ttl),separators=(',',':')).encode())
    return body+'.'+b64(hmac.digest(secret(),body.encode(),'sha256'))
def verify(token,kind):
    try:
        if not isinstance(token,str) or len(token)>4000:raise ValueError()
        body,sig=token.split('.')
        if not hmac.compare_digest(hmac.digest(secret(),body.encode(),'sha256'),unb64(sig)):raise ValueError()
        d=json.loads(unb64(body))
        if d['kind']!=kind or d['iss']!=BASE or d['aud']!=RESOURCE or d['exp']<=now():raise ValueError()
        return d
    except (ValueError,TypeError,KeyError,UnicodeError):raise ValueError('Invalid or expired token') from None
def metadata():
    return {'issuer':BASE,'authorization_endpoint':BASE+'/oauth/authorize','token_endpoint':BASE+'/oauth/token','registration_endpoint':BASE+'/oauth/register','authorization_response_iss_parameter_supported':True,'response_types_supported':['code'],'grant_types_supported':['authorization_code','refresh_token'],'code_challenge_methods_supported':['S256'],'token_endpoint_auth_methods_supported':['none'],'scopes_supported':[SCOPE]}
def protected():
    return {'resource':RESOURCE,'authorization_servers':[BASE],'scopes_supported':[SCOPE],'bearer_methods_supported':['header']}
def register(p):
    if p.get('redirect_uris')!=[REDIRECT] or p.get('token_endpoint_auth_method','none')!='none':raise ValueError('Unsupported redirect or client authentication method')
    if not isinstance(p.get('grant_types',['authorization_code']),list) or any(x not in ('authorization_code','refresh_token') for x in p.get('grant_types',['authorization_code'])):raise ValueError('Unsupported grant')
    client=sign('client',{'nonce':secrets.token_hex(16)},365*86400)
    return {'client_id':client,'client_id_issued_at':now(),'redirect_uris':[REDIRECT],'token_endpoint_auth_method':'none','response_types':['code'],'grant_types':['authorization_code','refresh_token'],'scope':SCOPE}
def cleanup():
    for bucket in (REQUESTS,CODES,USED):
        for k,v in list(bucket.items()):
            if v['exp']<=now():del bucket[k]
def start(p):
    cid=p.get('client_id','');verify(cid,'client')
    if p.get('redirect_uri')!=REDIRECT or p.get('response_type')!='code' or p.get('code_challenge_method')!='S256':raise ValueError('Invalid authorization request')
    if p.get('resource',RESOURCE)!=RESOURCE or p.get('scope',SCOPE)!=SCOPE:raise ValueError('Invalid resource or scope')
    if not re.fullmatch(r'[A-Za-z0-9_-]{43}',p.get('code_challenge','')) or not 1<=len(p.get('state',''))<=2048:raise ValueError('Invalid PKCE or state')
    with LOCK:
        cleanup()
        if len(REQUESTS)>=MAX:raise ValueError('Authorization busy')
        request=secrets.token_urlsafe(32)
        REQUESTS[request]={'client_id':cid,'challenge':p['code_challenge'],'state':p['state'],'exp':now()+600}
    return request
def consent(request,key,approve):
    with LOCK:
        cleanup()
        p=REQUESTS.pop(request,None)
        if not p:raise ValueError('Authorization request expired')
        if not approve:
            return REDIRECT+'?'+urllib.parse.urlencode({'error':'access_denied','state':p['state'],'iss':BASE})
        code=inbox.key_code(key)
        inbox.register(key)
        if len(CODES)>=MAX:raise ValueError('Authorization busy')
        grant=secrets.token_urlsafe(32)
        CODES[grant]=dict(p,device=code,exp=now()+120)
        return REDIRECT+'?'+urllib.parse.urlencode({'code':grant,'state':p['state'],'iss':BASE})
def tokens(client,device):
    claims={'client_id':client,'device':device,'scope':SCOPE}
    return {'access_token':sign('access',claims,3600),'token_type':'Bearer','expires_in':3600,'refresh_token':sign('refresh',dict(claims,jti=secrets.token_hex(24)),30*86400),'scope':SCOPE}
def token(p):
    client=p.get('client_id','');verify(client,'client')
    if p.get('resource',RESOURCE)!=RESOURCE:raise ValueError('Invalid resource')
    with LOCK:
        cleanup()
        if p.get('grant_type')=='authorization_code':
            if p.get('redirect_uri')!=REDIRECT:raise ValueError('Invalid redirect')
            grant=CODES.get(p.get('code',''))
            verifier=p.get('code_verifier','')
            if not grant or grant['client_id']!=client or not re.fullmatch(r'[A-Za-z0-9._~-]{43,128}',verifier):raise ValueError('Invalid grant')
            if not hmac.compare_digest(b64(hashlib.sha256(verifier.encode()).digest()),grant['challenge']):raise ValueError('Invalid PKCE')
            del CODES[p['code']]
            return tokens(client,grant['device'])
        if p.get('grant_type')=='refresh_token':
            d=verify(p.get('refresh_token'),'refresh')
            if d['client_id']!=client or d.get('scope')!=SCOPE or d['jti'] in USED:raise ValueError('Invalid refresh grant')
            if len(USED)>=8192:raise ValueError('Refresh capacity reached')
            USED[d['jti']]={'exp':d['exp']}
            return tokens(client,d['device'])
        raise ValueError('Unsupported grant')
def access(header):
    if not header.startswith('Bearer '):raise ValueError('Authorization required')
    d=verify(header[7:],'access')
    if d.get('scope')!=SCOPE:raise ValueError('Invalid scope')
    return inbox.check_code(d['device'])
def page(request):
    request=html.escape(request,quote=True)
    return '''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>连接 Zone Books</title><style>body{font:16px system-ui;background:#f4f2ec;color:#252923;margin:0;padding:24px}main{max-width:420px;margin:12vh auto}button{font:inherit;padding:14px;width:100%;margin:8px 0;border:1px solid #ccc;border-radius:12px;background:white}#allow{background:#252923;color:white;border:0}p{line-height:1.65}</style></head><body><main><h1>连接 Zone Books</h1><p>允许 ChatGPT 将你主动选择的电子书附件发送到此浏览器中的 Zone Reader。ChatGPT 无权读取现有书架。请在你平常阅读的浏览器中完成授权。</p><p>授权后，打开阅读器时会自动接收，文件最长暂存一小时。</p><input id="request" type="hidden" value="'''+request+'''"><button id="allow">授权并连接</button><button id="deny">取消</button><p id="message" role="status"></p></main><script src="/oauth-consent.js"></script></body></html>'''
