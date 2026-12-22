import os,json,re,urllib.parse,urllib.request,urllib.error,threading,mimetypes
import attachment_inbox as ai
import zone_oauth as auth
import reader_ui as ui
from pathlib import Path
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
from functools import lru_cache
from concurrent.futures import ThreadPoolExecutor
ROOT=Path(__file__).resolve().parent
WEB=ROOT/'web'
MAX=32*1024*1024
PUBLIC_BASE=os.getenv('PUBLIC_BASE','').rstrip('/')
LANG={'eng':'en','chi':'zh','zho':'zh','fre':'fr','fra':'fr','ger':'de','deu':'de','spa':'es','jpn':'ja','rus':'ru'}
FORMATS={'epub':'application/epub+zip','pdf':'application/pdf','txt':'text/plain'}
SLOTS=threading.BoundedSemaphore(6)
class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        old=urllib.parse.urlsplit(req.full_url); new=urllib.parse.urlsplit(newurl)
        if new.scheme!='https' or new.hostname!=old.hostname or new.username or new.password or new.port not in (None,443):
            raise ValueError('Unexpected upstream redirect')
        return super().redirect_request(req,fp,code,msg,headers,newurl)
OPENER=urllib.request.build_opener(SafeRedirect())
def fetch(url,limit=2*1024*1024):
    req=urllib.request.Request(url,headers={'User-Agent':'ZoneBooks/2.0 (library search)','Accept':'*/*'})
    with OPENER.open(req,timeout=12) as res:
        data=res.read(limit+1)
        if len(data)>limit:raise ValueError('Upstream payload too large')
        return data
def fetch_json(url): return json.loads(fetch(url))
def url(base,**params):return base+'?'+urllib.parse.urlencode({k:v for k,v in params.items() if v not in ('',None)})
def years(value):
    m=re.search(r'\b(1[0-9]{3}|20[0-9]{2})\b',str(value or ''))
    return int(m.group(0)) if m else None
def gut_formats(book):
    return [fmt for fmt,mime in FORMATS.items() if any(k.split(';')[0]==mime for k in book.get('formats',{}))]
def search(q,language='',fmt='',year_from=None,year_to=None,source='all'):
    if not isinstance(q,str) or not q.strip():raise ValueError('请输入书名、作者或 ISBN')
    q=q.strip()[:200]; language=LANG.get(language,language)
    if fmt not in ('','epub','pdf','txt'):raise ValueError('Unsupported format')
    if source not in ('all','gutenberg','openlibrary'):raise ValueError('Unsupported source')
    for y in (year_from,year_to):
        if y is not None and (not isinstance(y,int) or not 1<=y<=9999):raise ValueError('Invalid year')
    if year_from and year_to and year_from>year_to:raise ValueError('Invalid year range')
    result=[];errors={}
    if source in ('all','gutenberg') and not(year_from or year_to):
        try:
            data=fetch_json(url('https://gutendex.com/books/',search=q,languages=language))
            for b in data.get('results',[])[:32]:
                f=gut_formats(b)
                if not f or (fmt and fmt not in f) or (language and language not in b.get('languages',[])) or b.get('copyright') is not False:continue
                bid=int(b['id']);result.append({'source':'gutenberg','id':str(bid),'title':b['title'],'author':', '.join(x['name'] for x in b.get('authors',[])),'languages':b.get('languages',[]),'year':None,'formats':f,'readable':True,'reader_url':f'{PUBLIC_BASE}/?book={bid}&format={fmt or f[0]}'})
        except Exception as e:errors['gutenberg']=type(e).__name__
    if source in ('all','openlibrary') and not fmt:
        try:
            data=fetch_json(url('https://openlibrary.org/search.json',q=q,fields='key,title,author_name,edition_key',limit=5))
            jobs=[(work,key) for work in data.get('docs',[])[:5] for key in work.get('edition_key',[])[:2] if re.fullmatch(r'OL\d+M',key)]
            def edition(job):
                work,key=job
                try:ed=fetch_json('https://openlibrary.org/books/'+key+'.json')
                except Exception:return None
                y=years(ed.get('publish_date'));langs=[LANG.get(x.get('key','').split('/')[-1],x.get('key','').split('/')[-1]) for x in ed.get('languages',[])]
                if language and language not in langs:return None
                if year_from and(y is None or y<year_from):return None
                if year_to and(y is None or y>year_to):return None
                return {'source':'openlibrary','id':key,'title':ed.get('title',work.get('title','')),'author':', '.join(work.get('author_name',[])),'languages':langs,'year':y,'publisher':', '.join(ed.get('publishers',[])),'formats':[],'readable':False,'catalog_url':'https://openlibrary.org/books/'+key}
            with ThreadPoolExecutor(max_workers=3) as pool:result.extend(x for x in pool.map(edition,jobs) if x)
        except Exception as e:errors['openlibrary']=type(e).__name__
    return {'books':result,'errors':errors,'notes':['年份筛选仅适用于已记录出版年份的版本。','目录与可阅读资源分开标注。']}
@lru_cache(maxsize=64)
def public_book(bid,fmt):
    if not re.fullmatch(r'[1-9]\d{0,8}',bid) or fmt not in FORMATS:raise ValueError('Invalid book ID or format')
    b=fetch_json('https://gutendex.com/books/'+bid)
    if b.get('copyright') is not False or str(b.get('id'))!=bid:raise ValueError('No verified public-domain record')
    for k,v in b.get('formats',{}).items():
        if k.split(';')[0]!=FORMATS[fmt]:continue
        u=urllib.parse.urlsplit(v)
        if u.scheme=='https' and u.hostname in ('www.gutenberg.org','gutenberg.org') and not u.username and not u.password and u.port in (None,443):return v
    raise ValueError('Requested format unavailable')
TOOLS=[{'name':'search_books','description':'Find public-domain reading copies or edition metadata. Never label catalog entries as readable.','inputSchema':{'type':'object','properties':{'query':{'type':'string'},'language':{'type':'string'},'format':{'type':'string','enum':['epub','pdf','txt']},'year_from':{'type':'integer'},'year_to':{'type':'integer'},'source':{'type':'string','enum':['all','gutenberg','openlibrary']}},'required':['query']}}]
TOOLS.extend(ai.TOOLS)
TOOLS.append(ui.TOOL)
def rpc(m,base='',device=None):
    i=m.get('id');method=m.get('method');p=m.get('params') or {}
    if 'id' not in m:return None
    try:
        if method=='initialize':
            v=p.get('protocolVersion','2025-03-26')
            result={'protocolVersion':v if v in ('2025-03-26','2025-06-18','2025-11-25') else '2025-03-26','capabilities':{'tools':{},'resources':{}},'serverInfo':{'name':'zone-books','version':'2.0.0'}}
        elif method=='ping':result={}
        elif method=='tools/list':result={'tools':TOOLS}
        elif method=='resources/list':result={'resources':[ui.RESOURCE]}
        elif method=='resources/templates/list':result={'resourceTemplates':[]}
        elif method=='resources/read' and p.get('uri')==ui.URI:result=ui.resource()
        elif method=='tools/call' and p.get('name')=='open_reader':result={'content':[{'type':'text','text':'Zone Reader'}],'isError':False}
        elif method=='tools/call' and p.get('name')=='search_books':
            a=p.get('arguments',{});data=search(a['query'],a.get('language',''),a.get('format',''),a.get('year_from'),a.get('year_to'),a.get('source','all'))
            for b in data['books']:
                if b.get('reader_url','').startswith('/') and base:b['reader_url']=base+b['reader_url']
            result={'content':[{'type':'text','text':json.dumps(data,ensure_ascii=False)}],'isError':False}
        elif method=='tools/call' and p.get('name') in ('import_book','get_import_status'):
            if not device:
                result={'content':[{'type':'text','text':'Connect Zone Books once to send files.'}],'isError':True,'_meta':{'mcp/www_authenticate':['Bearer resource_metadata="'+auth.BASE+'/.well-known/oauth-protected-resource/mcp", error="invalid_token", error_description="Authorize Zone Books"']}}
                return {'jsonrpc':'2.0','id':i,'result':result}
            data=ai.call(p['name'],p.get('arguments',{}),device);result={'content':[{'type':'text','text':json.dumps(data,ensure_ascii=False)}],'isError':False}
        else:return {'jsonrpc':'2.0','id':i,'error':{'code':-32601,'message':'Method not found'}}
        return {'jsonrpc':'2.0','id':i,'result':result}
    except (ValueError,KeyError,TypeError,AttributeError) as e:return {'jsonrpc':'2.0','id':i,'error':{'code':-32602,'message':str(e)}}
class Handler(BaseHTTPRequestHandler):
    def send_data(self,status,data,mime='application/json; charset=utf-8',reader_embed=False):
        self.send_response(status);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','no-referrer');self.send_header('Cache-Control','no-store')
        if reader_embed:self.send_header('Content-Security-Policy',ui.ANCESTORS)
        else:self.send_header('X-Frame-Options','SAMEORIGIN')
        self.end_headers();self.wfile.write(data)
    def j(self,status,obj):self.send_data(status,json.dumps(obj,ensure_ascii=False).encode())
    def log_message(self,fmt,*args): pass
    def read_key(self):
        auth=self.headers.get('Authorization','')
        if not auth.startswith('Bearer '):raise ValueError('Device authentication required')
        return auth[7:]
    def do_GET(self):
        u=urllib.parse.urlsplit(self.path);p=urllib.parse.parse_qs(u.query);arg=lambda k,d='':p.get(k,[d])[0]
        try:
            if u.path in ('/','/index.html'):
                params={'reader':'1'}
                for name in ('shared','share_error','book','format'):
                    if name in p:params[name]=arg(name)
                self.send_response(302);self.send_header('Location','/zone/?'+urllib.parse.urlencode(params));self.send_header('Cache-Control','no-store');self.send_header('Content-Length','0');self.end_headers();return
            if u.path in ('/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/mcp'):return self.j(200,auth.protected())
            if u.path=='/.well-known/oauth-authorization-server':return self.j(200,auth.metadata())
            if u.path=='/oauth/authorize':
                request=auth.start({k:v[0] for k,v in p.items()})
                return self.send_data(200,auth.page(request).encode(),'text/html; charset=utf-8')
            if u.path=='/api/inbox/queue':return self.j(200,ai.queue(self.read_key()))
            if u.path=='/api/inbox/file':
                data,mime=ai.content(self.read_key(),arg('id'))
                return self.send_data(200,data,mime)
            if u.path in ('/api/status','/health'):
                installed=(WEB/'zone'/'index.html').is_file()
                return self.j(200 if installed or u.path!='/health' else 503,{'zone_installed':installed,'mcp':'/mcp','attachment_import':True,'oauth_pairing':True})
            if u.path in ('/api/search','/api/book'):
                if not SLOTS.acquire(blocking=False):return self.j(429,{'error':'服务繁忙，请稍后重试'})
                try:
                    if u.path=='/api/search':
                        n=lambda k:int(arg(k)) if arg(k) else None
                        return self.j(200,search(arg('q'),arg('language'),arg('format'),n('year_from'),n('year_to'),arg('source','all')))
                    fmt=arg('format','epub');data=fetch(public_book(arg('id'),fmt),MAX)
                    return self.send_data(200,data,FORMATS[fmt])
                finally:SLOTS.release()
            if u.path=='/mcp':return self.j(405,{'error':'Use POST'})
            rel=urllib.parse.unquote(u.path).lstrip('/') or 'index.html'
            if rel.endswith('/'):rel+='index.html'
            path=(WEB/rel).resolve()
            if not path.is_relative_to(WEB.resolve()) or not path.is_file():return self.j(404,{'error':'Not found'})
            mime=mimetypes.guess_type(path)[0] or 'application/octet-stream'
            return self.send_data(200,path.read_bytes(),mime,reader_embed=(u.path in ('/zone/','/zone/index.html') and arg('embed')=='1' and arg('reader')=='1'))
        except (ValueError,TypeError):return self.j(400,{'error':'Invalid request or unavailable format'})
        except (urllib.error.URLError,TimeoutError):return self.j(502,{'error':'Upstream unavailable'})
    def do_POST(self):
        if self.path in ('/oauth/register','/oauth/token','/oauth/consent'):
            try:
                length=int(self.headers.get('Content-Length','0'))
                if not 0<length<=16384:raise ValueError('Invalid request')
                raw=self.rfile.read(length)
                if self.path=='/oauth/token':
                    if not self.headers.get('Content-Type','').startswith('application/x-www-form-urlencoded'):raise ValueError('Invalid content type')
                    return self.j(200,auth.token(dict(urllib.parse.parse_qsl(raw.decode(),max_num_fields=20))))
                args=json.loads(raw)
                if self.path=='/oauth/register':return self.j(201,auth.register(args))
                if self.headers.get('Origin')!=auth.BASE:raise ValueError('Invalid consent origin')
                if not isinstance(args.get('approve'),bool):raise ValueError('Invalid consent')
                return self.j(200,{'redirect':auth.consent(args['request'],args.get('key',''),args['approve'])})
            except (ValueError,TypeError,KeyError,AttributeError,UnicodeError):return self.j(400,{'error':'invalid_request'})
        if self.path in ('/api/inbox/register','/api/inbox/ack','/api/inbox/revoke'):
            try:
                key=self.read_key()
                length=int(self.headers.get('Content-Length','0'))
                if not 0<=length<=4096:raise ValueError('Invalid request')
                args=json.loads(self.rfile.read(length)) if length else {}
                if self.path.endswith('/register'):result=ai.register(key)
                elif self.path.endswith('/revoke'):result=ai.revoke(key)
                else:
                    if not isinstance(args.get('success'),bool):raise ValueError('Invalid status')
                    result=ai.ack(key,args['id'],args['success'])
                return self.j(200,result)
            except (ValueError,KeyError,TypeError,AttributeError):return self.j(400,{'error':'Invalid or expired device request'})
        if self.path!='/mcp':return self.j(404,{'error':'Not found'})
        token=os.getenv('MCP_TOKEN','')
        if self.headers.get('Origin') or(token and self.headers.get('Authorization')!='Bearer '+token):return self.j(403,{'error':'Forbidden'})
        if not SLOTS.acquire(blocking=False):return self.j(429,{'error':'Busy'})
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=65536:raise ValueError('Invalid payload size')
            msg=json.loads(self.rfile.read(length))
            if not isinstance(msg,dict):raise ValueError('Invalid JSON-RPC')
            base=PUBLIC_BASE or os.getenv('RENDER_EXTERNAL_URL','')
            device=None
            try:device=auth.access(self.headers.get('Authorization',''))
            except ValueError:pass
            result=rpc(msg,base,device)
            if result is None:return self.send_data(202,b'')
            return self.j(200,result)
        except (ValueError,TypeError,AttributeError):return self.j(400,{'error':'Invalid JSON-RPC'})
        finally:SLOTS.release()
if __name__=='__main__':
    port=int(os.getenv('PORT','8787'))
    print('Zone Books listening on',port,flush=True)
    ThreadingHTTPServer(('0.0.0.0',port),Handler).serve_forever()
