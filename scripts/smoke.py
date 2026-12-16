#!/usr/bin/env python3
"""Isolated native install/run/remove test using an ephemeral development signing key."""
import argparse, json, os, pathlib, subprocess, tempfile

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--cli',type=pathlib.Path,default=pathlib.Path('bin/ipak'))
    ap.add_argument('--signer',type=pathlib.Path,default=pathlib.Path('bin/ipak-sign'))
    ap.add_argument('--bundle',type=pathlib.Path,default=pathlib.Path('dist'))
    args=ap.parse_args()
    cli,signer,bundle=[p.resolve() for p in [args.cli,args.signer,args.bundle]]
    with tempfile.TemporaryDirectory(prefix='ipak-smoke-') as temp:
        p=pathlib.Path(temp)
        other=p/'unrelated';other.mkdir()
        env=os.environ.copy();env['IPAK_CONFIG']=str(p/'config/config.json')
        def run(*cmd):
            return subprocess.check_output([str(x) for x in cmd],text=True,env=env,cwd=other)
        run(signer,'keygen',p/'private.key',p/'public.key')
        run(signer,'sign',p/'private.key',bundle/'catalog.json',p/'catalog.sig')
        root=p/'root'
        install=[cli,'install','--root',root,'--key',p/'public.key','--catalog',bundle/'catalog.json','--signature',p/'catalog.sig','--bundle',bundle]
        print(run(*install,'--dry-run','jq','ripgrep','tree'),end='')
        print(run(*install,'jq','ripgrep','tree'),end='')
        assert run(root/'bin/jq','-n','1 + 2').strip()=='3'
        assert 'ripgrep 16.0.0' in run(root/'bin/rg','--version')
        sample=p/'sample';sample.mkdir();(sample/'hello.txt').write_text('iPak smoke test\n')
        assert 'hello.txt' in run(root/'bin/tree','--noreport',sample)
        assert 'iPak smoke test' in run(root/'bin/rg','iPak',sample)
        print(run(cli,'doctor','--root',root),end='')
        assert len(run(cli,'list','--root',root).splitlines())==3
        print(run(cli,'remove','--root',root,'jq','ripgrep','tree'),end='')
        assert run(cli,'list','--root',root).strip()==''
        assert not (root/'bin/jq').exists()
        print(run(cli,'setup','--root',root,'--catalog',bundle/'catalog.json','--signature',p/'catalog.sig','--key',p/'public.key','--bundle',bundle),end='')
        tools=p/'tools';tools.mkdir();(tools/'ipak').symlink_to(cli)
        env['PATH']=str(tools)+os.pathsep+str(root/'bin')+os.pathsep+env.get('PATH','')
        print(run('ipak','install','jq','ripgrep','tree'),end='')
        assert run('jq','-n','1 + 2').strip()=='3'
        assert 'ripgrep 16.0.0' in run('rg','--version')
        assert 'hello.txt' in run('tree','--noreport',sample)
        print(run('ipak','remove','jq','ripgrep','tree'),end='')
        assert run('ipak','list').strip()==''
        print('Native install / execute / remove and configured plain-command smoke test PASSED')
if __name__=='__main__':
    main()
