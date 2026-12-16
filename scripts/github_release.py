#!/usr/bin/env python3
"""Upload an explicit signed release bundle as a draft, then publish it after all uploads.
Credentials come from GITHUB_TOKEN/GH_TOKEN or Git's configured credential helper;
they are never written to disk or printed. Existing tags/releases are not overwritten.
"""
import argparse, json, mimetypes, os, pathlib, re, subprocess, urllib.parse, urllib.request

def token():
    value=os.environ.get('GH_TOKEN') or os.environ.get('GITHUB_TOKEN')
    if value:return value
    env=os.environ.copy();env['GIT_TERMINAL_PROMPT']='0'
    result=subprocess.run(['git','credential','fill'],input='protocol=https\nhost=github.com\n\n',text=True,capture_output=True,env=env,check=True)
    fields=dict(line.split('=',1) for line in result.stdout.splitlines() if '=' in line)
    if not fields.get('password'):raise RuntimeError('GitHub authentication is required')
    return fields['password']

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--repo',default='Khojimatov14/iPak')
    ap.add_argument('--tag',required=True)
    ap.add_argument('--commit',required=True)
    ap.add_argument('--notes',type=pathlib.Path,required=True)
    ap.add_argument('--dir',type=pathlib.Path,default=pathlib.Path('dist'))
    ap.add_argument('--prerelease',action='store_true')
    args=ap.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+',args.repo) or not re.fullmatch(r'[0-9a-f]{40}',args.commit):
        ap.error('invalid repository or commit SHA')
    # Deliberate allowlist: signing private keys, build caches and unrelated files never upload.
    names=['catalog.json','catalog.json.sig','public.key','SHA256SUMS','PREVIEW.md','ipak-darwin-amd64','ipak-darwin-arm64']
    catalog=json.loads((args.dir/'catalog.json').read_text())
    for package in catalog['packages']:
        names.extend(a['filename'] for a in package['artifacts'])
    names=sorted(set(names))
    for name in names:
        if pathlib.Path(name).name!=name or not (args.dir/name).is_file():raise RuntimeError('missing/unsafe release asset: '+name)
    credential=token()
    def request(url,data=None,method='GET',content_type='application/json'):
        body=(json.dumps(data).encode() if isinstance(data,dict) else data)
        req=urllib.request.Request(url,data=body,method=method,headers={'Authorization':'Bearer '+credential,'Accept':'application/vnd.github+json','Content-Type':content_type,'User-Agent':'iPak-release'})
        with urllib.request.urlopen(req,timeout=180) as response:return json.load(response)
    base='https://api.github.com/repos/'+args.repo
    release=request(base+'/releases',{'tag_name':args.tag,'target_commitish':args.commit,'name':'iPak '+args.tag,'body':args.notes.read_text(),'draft':True,'prerelease':args.prerelease},'POST')
    print('Created draft:',release['html_url'],flush=True)
    upload=release['upload_url'].split('{')[0]
    for name in names:
        request(upload+'?'+urllib.parse.urlencode({'name':name}),(args.dir/name).read_bytes(),'POST',mimetypes.guess_type(name)[0] or 'application/octet-stream')
        print('Uploaded:',name,flush=True)
    release=request(base+'/releases/'+str(release['id']),{'draft':False},'PATCH')
    print('Published:',release['html_url'],flush=True)
if __name__=='__main__':main()
