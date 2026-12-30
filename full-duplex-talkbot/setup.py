"""Fetch only the three pinned browser runtime packages; do not install or run package scripts."""
import base64, hashlib, io, json, tarfile
from pathlib import Path, PurePosixPath
from urllib.request import Request, urlopen

root=Path(__file__).resolve().parent
site=root/'site'
def fetch_locked(info):
    name,version=info['name'],info['version']
    url=f"https://registry.npmjs.org/{name}/-/{name.rsplit('/',1)[-1]}-{version}.tgz"
    with urlopen(Request(url,headers={'User-Agent':'full-duplex-talkbot-runtime-setup'}),timeout=60) as response:
        data=response.read(32*1024*1024+1)
    if len(data)>32*1024*1024 or 'sha512-'+base64.b64encode(hashlib.sha512(data).digest()).decode()!=info['integrity']:
        raise ValueError(f'{name}: package integrity mismatch')
    return tarfile.open(fileobj=io.BytesIO(data),mode='r:gz')
def put(tar,src,dst,output):
    p=PurePosixPath(dst)
    if p.is_absolute() or '..' in p.parts: raise ValueError(dst)
    member=tar.getmember('package/'+src)
    if not member.isfile(): raise ValueError(src)
    path=output/p
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(tar.extractfile(member).read())
def install(output=site):
    lock=json.loads((root/'runtime-lock.json').read_text())
    for pkg in lock:
        with fetch_locked(pkg) as tar:
            name=pkg['name']
            if name=='@wllama/wllama':
                put(tar,'esm/index.min.js','lib/engine.js',output)
                put(tar,'esm/wasm/wllama.wasm','lib/wllama.wasm',output)
                put(tar,'LICENCE','lib/wllama-LICENCE.txt',output)
            elif name=='vosk-browser':
                put(tar,'dist/vosk.js','lib/vosk.js',output)
            elif name=='chibi-runtime':
                for m in tar:
                    if not m.isfile(): continue
                    key=m.name.removeprefix('package/')
                    if (key.startswith(('js/','dist/tts/web/','dist/yomi/web/')) and key.endswith(('.js','.mjs','.wasm'))) or key=='LICENSE':
                        put(tar,key,'lib/chibi/'+key,output)
            else: raise ValueError(name)
            print(name,pkg['version'],'OK')

if __name__=='__main__':
    from build_pages import build
    build(root/'dist')
    print('Runtime ready. Run npm start, then choose the model files in the browser.')
