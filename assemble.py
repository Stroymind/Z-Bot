import pathlib, subprocess, tempfile, shutil
ROOT=pathlib.Path(__file__).resolve().parent
REV='adb8c4135fc387a7f18d1da2ceb57f856d515735'
PATCH="""    ['import_file', async (params = {}) => {
      if (!(params.bytes instanceof ArrayBuffer) || params.bytes.byteLength < 1 || params.bytes.byteLength > 32 * 1024 * 1024) throw new Error('Invalid file size');
      if (typeof params.filename !== 'string' || !/\\.(epub|pdf|txt|md)$/i.test(params.filename)) throw new Error('Unsupported format');
      if (typeof hooks.importBlob !== 'function') throw new Error('Import unavailable');
      const file = params.filename.replace(/[\\\\/:*?"<>|]/g, '_').slice(-180);
      const book = await hooks.importBlob(new Blob([params.bytes]), file, {quiet:true});
      if (!book || !['added','dup'].includes(book.status) || !book.id) throw new Error(book?.reason || 'Import failed');
      await hooks.renderLibrary?.();
      await hooks.openBook?.(book.id);
      return {ok:true, book:{id:book.id,title:book.title}};
    }],
"""
SCHEMA="""  { name: 'import_file', description: 'Import a user-selected or public-domain EPUB, PDF, TXT or Markdown from the authorized same-origin parent.', inputSchema: {type:'object',properties:{filename:{type:'string'},bytes:{}},required:['filename','bytes']} },
"""
def patch(text):
    anchor="    ['import_text', async (params = {}) => {"
    schema='export const READER_TOOL_SCHEMAS = ['
    if text.count(anchor)!=1 or text.count(schema)!=1: raise RuntimeError('Bridge changed; review required')
    return text.replace(schema,schema+'\n'+SCHEMA).replace(anchor,PATCH+anchor)
def main():
    with tempfile.TemporaryDirectory() as d:
        repo=pathlib.Path(d)/'Z-Bot'
        subprocess.run(['git','init',str(repo)],check=True)
        subprocess.run(['git','-C',str(repo),'fetch','--depth=1','https://github.com/Stroymind/Z-Bot.git',REV],check=True)
        subprocess.run(['git','-C',str(repo),'checkout','--detach','FETCH_HEAD'],check=True)
        sha=subprocess.check_output(['git','-C',str(repo),'rev-parse','HEAD'],text=True).strip()
        if sha!=REV: raise RuntimeError('Incorrect revision')
        bridge=repo/'reader-bridge.js';bridge.write_text(patch(bridge.read_text()))
        subprocess.run(['node','scripts/sync-www.mjs'],cwd=repo,check=True)
        dest=ROOT/'web'/'zone'
        if dest.exists(): shutil.rmtree(dest)
        shutil.copytree(repo/'www',dest)
        shutil.copyfile(ROOT/'web'/'zone-attachment-relay.mjs',dest/'zone-attachment-relay.mjs')
        # Keep the upstream visual design unchanged. Only update native file acceptance and PWA launch metadata.
        import json
        html=dest/'index.html'
        source=html.read_text()
        old='<input id="file-input" type="file" multiple hidden>'
        new='<input id="file-input" type="file" multiple hidden accept=".epub,.pdf,.txt,.md,.markdown,.mobi,.azw,.azw3,.fb2,.rtf,.docx,.json,.zip,.cbz,.html,.htm,application/epub+zip,application/pdf,text/plain,text/markdown,application/zip,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/octet-stream">'
        if source.count(old)!=1: raise RuntimeError('Native file input changed')
        html.write_text(source.replace(old,new))
        manifest=dest/'manifest.webmanifest'
        pwa=json.loads(manifest.read_text())
        pwa.update(id='/',start_url='/zone/?reader=1',scope='/',display='standalone',share_target={'action':'/share-import','method':'POST','enctype':'multipart/form-data','params':{'files':[{'name':'book','accept':['.epub','.pdf','.txt','.md','application/epub+zip','application/pdf','text/plain','text/markdown']}]}})
        manifest.write_text(json.dumps(pwa,ensure_ascii=False,indent=2))
        # Do not let the upstream cache-first worker serve an old empty shell or cache OAuth responses.
        worker=dest/'sw.js'
        worker.write_text("""const CACHE='zone-native-assets-v5';
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('zbot-')||(k.startsWith('zone-native-assets-')&&k!==CACHE)).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin||!u.pathname.startsWith('/zone/'))return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();e.waitUntil(caches.open(CACHE).then(cache=>cache.put(e.request,c)));}return r;}).catch(()=>caches.open(CACHE).then(c=>c.match(e.request)).then(r=>r||Response.error())));
});
""")
        app=dest/'app.js'
        source=app.read_text()
        anchor='async function openBook(id) {'
        close='function closeBook() {'
        if source.count(anchor)!=1 or source.count(close)!=1: raise RuntimeError('Native reader lifecycle changed')
        source=source.replace(anchor,anchor+"""
  // A user-initiated book open may hide browser chrome if the host supports fullscreen.
  if (isDesktopStandaloneReader() && navigator.userActivation?.isActive && !document.fullscreenElement && document.documentElement.requestFullscreen) {
    try { document.documentElement.requestFullscreen().then(() => { window.__zoneOwnedFullscreen = true; }).catch(() => {}); } catch {}
  }
""").replace(close,close+"""
  if (window.__zoneOwnedFullscreen) { window.__zoneOwnedFullscreen = false; if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }
""")
        app.write_text(source)
        with app.open('a',encoding='utf-8') as out:
            out.write("\nimport { start as startZoneAttachmentRelay } from './zone-attachment-relay.mjs';\nif (new URLSearchParams(location.search).get('reader') === '1') { document.documentElement.classList.add('legacy-reader-home'); showPane('shelf',{instant:true}); renderLibrary(); }\nstartZoneAttachmentRelay({importBlob,db,renderLibrary,openBook,pdfjsLib,toast});\n")
        (ROOT/'upstream-commit.txt').write_text(sha+'\n')
        print('Installed Zone Reader:',sha,flush=True)
if __name__=='__main__': main()
