#!/usr/bin/env python3
"""One-time installation from a versioned GitHub Release and an explicit trusted key.
TLS/GitHub account identity and release checksums bootstrap the executable; the CLI
then verifies the package catalog signature against the caller's trusted key.
"""
import argparse,hashlib,os,pathlib,platform,re,subprocess,sys,tempfile,urllib.request

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--repo',default='Khojimatov14/iPak')
    ap.add_argument('--tag',required=True)
    ap.add_argument('--key',type=pathlib.Path,required=True)
    args=ap.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+',args.repo) or not re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?',args.tag):ap.error('invalid repository or tag')
    if sys.platform!='darwin':ap.error('macOS is required')
    key=args.key.resolve(strict=True)
    arch='arm64' if platform.machine()=='arm64' else 'amd64'
    native=subprocess.run(['/usr/sbin/sysctl','-n','hw.optional.arm64'],capture_output=True,text=True)
    if native.returncode==0 and native.stdout.strip()=='1':arch='arm64'
    binary='ipak-darwin-'+arch
    base='https://github.com/'+args.repo+'/releases/download/'+args.tag+'/'
    with tempfile.TemporaryDirectory(prefix='ipak-release-') as tmp:
        root=pathlib.Path(tmp)
        for name in ['SHA256SUMS','catalog.json','catalog.json.sig',binary]:
            with urllib.request.urlopen(base+name,timeout=120) as response:
                data=response.read((64<<20)+1)
            if len(data)>64<<20:raise RuntimeError('oversized release asset')
            (root/name).write_bytes(data)
        sums={line.split()[1]:line.split()[0] for line in (root/'SHA256SUMS').read_text().splitlines()}
        for name in [binary,'catalog.json','catalog.json.sig']:
            if hashlib.sha256((root/name).read_bytes()).hexdigest()!=sums.get(name):raise RuntimeError('release checksum mismatch: '+name)
        (root/binary).chmod(0o755)
        subprocess.run([sys.executable,str(pathlib.Path(__file__).with_name('install_user.py')),'--cli',str(root/binary),'--catalog',str(root/'catalog.json'),'--key',str(key),'--online'],check=True)
if __name__=='__main__':main()
