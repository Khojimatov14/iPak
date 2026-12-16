#!/usr/bin/env python3
"""Download and execute a published release in isolated native macOS storage.
The explicit key authenticates the catalog; the released executable is bootstrapped
through HTTPS/GitHub identity and release checksums, as in install_release.py.
"""
import argparse,hashlib,json,os,pathlib,platform,re,subprocess,sys,tempfile,urllib.request

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--repo',default='Khojimatov14/iPak')
    ap.add_argument('--tag',required=True)
    ap.add_argument('--key',type=pathlib.Path,required=True)
    args=ap.parse_args()
    if sys.platform!='darwin':ap.error('native macOS required')
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+',args.repo) or not re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?',args.tag):ap.error('invalid repository or tag')
    arch='arm64' if platform.machine()=='arm64' else 'amd64'
    native=subprocess.run(['/usr/sbin/sysctl','-n','hw.optional.arm64'],capture_output=True,text=True)
    if native.returncode==0 and native.stdout.strip()=='1':arch='arm64'
    name='ipak-darwin-'+arch;key=args.key.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix='ipak-published-smoke-') as tmp:
        p=pathlib.Path(tmp);env=os.environ.copy();env['IPAK_CONFIG']=str(p/'config.json')
        for file in [name,'catalog.json','catalog.json.sig','SHA256SUMS']:
            url='https://github.com/'+args.repo+'/releases/download/'+args.tag+'/'+file
            with urllib.request.urlopen(url,timeout=120) as response:data=response.read((64<<20)+1)
            if len(data)>64<<20:raise RuntimeError('oversized release asset')
            (p/file).write_bytes(data)
        sums={line.split()[1]:line.split()[0] for line in (p/'SHA256SUMS').read_text().splitlines()}
        for file in [name,'catalog.json','catalog.json.sig']:
            if hashlib.sha256((p/file).read_bytes()).hexdigest()!=sums.get(file):raise RuntimeError('checksum mismatch: '+file)
        cli=p/name;cli.chmod(0o755)
        def run(*cmd):return subprocess.check_output([str(x) for x in cmd],env=env,cwd=p,text=True)
        print(run(cli,'setup','--root',p/'store','--catalog',p/'catalog.json','--key',key),end='',flush=True)
        assert not list((p/'store/cache').iterdir())
        print(run(cli,'install','jq','ripgrep','tree'),end='',flush=True)
        assert run(p/'store/bin/jq','-n','1 + 2').strip()=='3'
        sample=p/'sample';sample.mkdir();(sample/'hello.txt').write_text('iPak release smoke\n')
        assert 'iPak release smoke' in run(p/'store/bin/rg','iPak',sample)
        assert 'hello.txt' in run(p/'store/bin/tree','--noreport',sample)
        assert len(list((p/'store/cache').iterdir()))==3
        assert len(run(cli,'list').splitlines())==3
        print(run(cli,'doctor'),end='',flush=True)
        print(run(cli,'remove','jq','ripgrep','tree'),end='',flush=True)
        assert run(cli,'list').strip()==''
        print('Published release native '+arch+' HTTPS install/execute/remove PASSED',flush=True)
if __name__=='__main__':main()
