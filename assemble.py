import pathlib, subprocess, tempfile, shutil
ROOT=pathlib.Path(__file__).resolve().parent
REV='adb8c4135fc387a7f18d1da2ceb57f856d515735'
PATCH="""    ['import_file', async (params = {}) => {
      if (!(params.bytes instanceof ArrayBuffer) || params.bytes.byteLength < 1 || params.bytes.byteLength > 32 * 1024 * 1024) throw new Error('Invalid file size');
      if (typeof params.filename !== 'string' || !/\\.(epub|pdf|txt|md)$/i.test(params.filename)) throw new Error('Unsupported format');
      if (typeof hooks.importBlob !== 'function') throw new Error('Import unavailable');
      const file = params.filename.replace(/[\\\\/:*?"<>|]/g, '_').slice(-180);
      const book = await hooks.importBlob(new Blob([params.bytes]), file, {quiet:true});
      if (!book) throw new Error('Import failed');
      await hooks.renderLibrary?.();
      await hooks.openBook?.(book.id);
      return {ok:true, book:{id:book.id,title:book.title,type:book.type}};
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
        (ROOT/'upstream-commit.txt').write_text(sha+'\n')
        print('Installed Zone Reader:',sha,flush=True)
if __name__=='__main__': main()
