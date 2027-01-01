from pathlib import Path
import argparse,base64,hashlib,sys,tarfile,tempfile,subprocess
here=Path(__file__).resolve().parent;sha=lambda b:hashlib.sha256(b).hexdigest()
p=argparse.ArgumentParser();p.add_argument('--tarball',type=Path,required=True);p.add_argument('--wasm',type=Path,required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
package=a.tarball.read_bytes()
if base64.b64encode(hashlib.sha512(package).digest()).decode()!='xth8DsL5/pxqZXf48TiY7Y+kRz/mmpxe8Mbzj5NoymuLVk4NpAlHxg2R8eD3bcFJv/IIVqGlF8HxQ==':sys.exit('npm integrity mismatch')
with tarfile.open(a.tarball,'r:gz')as t:original=t.extractfile('package/esm/index.js').read();notice=t.extractfile('package/LICENCE').read()
if sha(original)!='39fe66c525981b00933f01f2d974cca051fd408cac27cf00720f8daf0421ac39':sys.exit('unexpected JS')
with tempfile.TemporaryDirectory()as tmp:
 f=Path(tmp)/'esm/index.js';f.parent.mkdir();f.write_bytes(original)
 for patch in (here/'patches/03-engine.patch',here/'patches/revision/engine-revision.patch'):subprocess.run(['git','apply',str(patch)],cwd=tmp,check=True)
 # The qualified wrapper was generated on Windows; retain its exact CRLF bytes.
 js=f.read_bytes().replace(b'\r\n',b'\n').replace(b'\n',b'\r\n')
wasm=a.wasm.read_bytes()
if sha(js)!='e1c320d5ffbdaa846bcd4a6ca7668f0ae305a6c8b1d9b07acd092c2abc130615':sys.exit('unexpected revision JS')
if sha(wasm)!='ba7f2ee116003630d573c46e9fbd3b4e0af0b9f91ba0ca717c37a9a642340d97':sys.exit('unexpected revision WASM')
lib=a.output/'lib';lib.mkdir(parents=True,exist_ok=False);(lib/'engine.js').write_bytes(js);(lib/'wllama.wasm').write_bytes(wasm);(lib/'wllama-LICENCE.txt').write_bytes(notice)
print('verified measured revision runtime')
