"""Private attachment inbox. Bearer read key never enters the chat."""
import hashlib, hmac, json, os, re, secrets, threading, time, urllib.parse, urllib.request, urllib.error, io, zipfile
MAX=32*1024*1024
TTL=3600
DEVICE_TTL=86400
MIME={'epub':'application/epub+zip','pdf':'application/pdf','txt':'text/plain','md':'text/markdown'}
LOCK=threading.RLock()
DEVICES={}
JOBS={}
ACTIVE=0
BUDGET=80*1024*1024
CODE=re.compile(r'^[0-9a-f]{64}$')
def now():return time.time()
def clean():
    t=now()
    for k,v in list(JOBS.items()):
        if t-v['created']>TTL:del JOBS[k]
    for k,v in list(DEVICES.items()):
        if t-v>DEVICE_TTL:del DEVICES[k]
def key_code(key):
    if not isinstance(key,str) or not CODE.fullmatch(key):raise ValueError('Invalid device key')
    return hashlib.sha256(key.encode('ascii')).hexdigest()
def check_code(code):
    if not isinstance(code,str) or not CODE.fullmatch(code):raise ValueError('Invalid pairing code')
    return code
def register(key):
    c=key_code(key)
    with LOCK:
        clean()
        if c not in DEVICES and len(DEVICES)>=256:raise ValueError('Inbox capacity reached')
        DEVICES[c]=now()
    return {'paired':True}
def device(key):
    c=key_code(key)
    with LOCK:
        clean()
        if c not in DEVICES:raise ValueError('Open Zone Books and pair first')
    return c
def allowed_url(u):
    p=urllib.parse.urlsplit(u)
    host=p.hostname or ''
    return p.scheme=='https' and not p.username and not p.password and p.port in (None,443) and not p.fragment and (host=='files.openai.com' or host=='oaiusercontent.com' or host.endswith('.oaiusercontent.com'))
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        if not allowed_url(newurl):raise ValueError('File host not allowed')
        return super().redirect_request(req,fp,code,msg,headers,newurl)
def download(u):
    if not isinstance(u,str) or len(u)>12000 or not allowed_url(u):raise ValueError('Unsupported ChatGPT attachment host; use manual import')
    req=urllib.request.Request(u,headers={'User-Agent':'ZoneBooks/2.1','Accept-Encoding':'identity'})
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=15) as res:
        n=res.headers.get('Content-Length')
        if n and int(n)>MAX:raise ValueError('File exceeds 32 MB')
        data=res.read(MAX+1)
    if not data or len(data)>MAX:raise ValueError('Empty or oversized file')
    return data
def filename(file):
    name=file.get('file_name') or ''
    mime=file.get('mime_type') or ''
    if not isinstance(name,str) or not isinstance(mime,str):raise ValueError('Invalid file metadata')
    name=re.sub(r'[\x00-\x1f\x7f/\\:*?"<>|]','_',name).strip()[:180]
    ext=name.rsplit('.',1)[-1].lower() if '.' in name else ''
    if not ext:
        ext=next((k for k,v in MIME.items() if v==mime),'')
        name='attachment.'+ext
    if ext not in MIME:raise ValueError('Only EPUB, PDF, TXT and Markdown are supported')
    return name,ext
def validate(data,ext):
    if not data or len(data)>MAX:raise ValueError('Empty or oversized file')
    if ext=='pdf' and not data[:1024].lstrip().startswith(b'%PDF-'):raise ValueError('Invalid PDF')
    if ext in ('txt','md'):
        try:data.decode('utf-8-sig')
        except UnicodeDecodeError:raise ValueError('Text file must be UTF-8') from None
    if ext=='epub':
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                entries=z.infolist()
                if len(entries)>4000 or sum(i.file_size for i in entries)>96*1024*1024:raise ValueError('EPUB decompression limit exceeded')
                if any(i.flag_bits&1 or i.filename.startswith('/') or '..' in i.filename.split('/') or '\\' in i.filename for i in entries):raise ValueError('Invalid EPUB entries')
                info=z.getinfo('mimetype')
                if info.file_size>128 or z.read(info)!=b'application/epub+zip':raise ValueError('Invalid EPUB type')
                z.getinfo('META-INF/container.xml')
        except (zipfile.BadZipFile,KeyError):raise ValueError('Invalid EPUB') from None
def submit(code,file):
    global ACTIVE
    c=check_code(code)
    if not isinstance(file,dict) or not re.fullmatch(r'file_[A-Za-z0-9_-]{1,128}',str(file.get('file_id',''))):raise ValueError('ChatGPT file object required')
    name,ext=filename(file)
    with LOCK:
        clean()
        if c not in DEVICES:raise ValueError('Device not paired or service restarted. Open Zone Books first.')
        for job in JOBS.values():
            if job['device']==c and job['file_id']==file['file_id']:return info(job)
        if len(JOBS)>=128 or sum(len(j.get('data',b'')) for j in JOBS.values())+ACTIVE*MAX+MAX>BUDGET or ACTIVE>=2 or sum(j['device']==c and j['status']=='queued' for j in JOBS.values())>=3:raise ValueError('Inbox busy; try again after reading the pending files')
        ACTIVE+=1
    try:
        data=download(file.get('download_url'))
        validate(data,ext)
        with LOCK:
            clean()
            if c not in DEVICES:raise ValueError('Device unpaired')
            for job in JOBS.values():
                if job['device']==c and job['file_id']==file['file_id']:return info(job)
            jid=secrets.token_hex(16)
            job={'id':jid,'device':c,'file_id':file['file_id'],'name':name,'ext':ext,'data':data,'size':len(data),'status':'queued','created':now()}
            JOBS[jid]=job
            return info(job)
    except (urllib.error.URLError,TimeoutError,OSError):raise ValueError('Attachment download failed; no book was imported') from None
    finally:
        with LOCK:ACTIVE-=1
def info(j):
    return {k:j[k] for k in ('id','name','size','status')}
def status(code,jid):
    c=check_code(code)
    with LOCK:
        clean()
        j=JOBS.get(jid)
        if not j or not hmac.compare_digest(j['device'],c):return {'status':'unknown_or_expired'}
        return info(j)
def queue(key):
    c=device(key)
    with LOCK:return {'files':[info(j) for j in JOBS.values() if j['device']==c and j['status']=='queued']}
def content(key,jid):
    c=device(key)
    with LOCK:
        j=JOBS.get(jid)
        if not j or j['device']!=c or j['status']!='queued':raise ValueError('File unavailable')
        return j['data'],MIME[j['ext']]
def ack(key,jid,success):
    c=device(key)
    with LOCK:
        j=JOBS.get(jid)
        if not j or j['device']!=c:raise ValueError('File unavailable')
        if j['status']=='queued':
            j['status']='imported' if success is True else 'failed'
            j.pop('data',None)
        return info(j)
def revoke(key):
    c=key_code(key)
    with LOCK:
        DEVICES.pop(c,None)
        for jid,j in list(JOBS.items()):
            if j['device']==c:del JOBS[jid]
    return {'revoked':True}
FILE={'type':'object','properties':{'download_url':{'type':'string'},'file_id':{'type':'string'},'file_name':{'type':'string'},'mime_type':{'type':'string'}},'required':['download_url','file_id'],'additionalProperties':False}
PAIR={'type':'string','description':'The 64-character send-only pairing code copied from Zone Books settings. Never ask for the browser read key.'}
TOOLS=[{'name':'import_book','description':'Send a user-uploaded EPUB, PDF, TXT or Markdown attachment to their paired Zone Books reader. Reports queued, not imported, until the reader confirms. Transfer expires after one hour; do not send without user request.','inputSchema':{'type':'object','properties':{'file':FILE},'required':['file'],'additionalProperties':False},'securitySchemes':[{'type':'oauth2','scopes':['ebooks:import']}],'_meta':{'openai/fileParams':['file'],'securitySchemes':[{'type':'oauth2','scopes':['ebooks:import']}]},'annotations':{'readOnlyHint':False,'destructiveHint':False,'idempotentHint':True,'openWorldHint':True}},{'name':'get_import_status','description':'Check the receipt for an explicitly requested attachment import. Imported means the paired reader confirmed it.','inputSchema':{'type':'object','properties':{'import_id':{'type':'string'}},'required':['import_id'],'additionalProperties':False},'securitySchemes':[{'type':'oauth2','scopes':['ebooks:import']}],'_meta':{'securitySchemes':[{'type':'oauth2','scopes':['ebooks:import']}]},'annotations':{'readOnlyHint':True,'destructiveHint':False,'idempotentHint':True,'openWorldHint':False}}]
def call(name,args,device):
    if name=='import_book':return submit(device,args['file'])
    if name=='get_import_status':return status(device,args['import_id'])
    raise ValueError('Unknown attachment tool')
