"""Integration suite. Uses the real Lean kernel, no mocked success."""
import json, os, subprocess, sys, tempfile
from pathlib import Path
from copy import deepcopy
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'formal'))
from certify import build, check_lean
SAMPLES={'route-standard':0,'route-tight':0,'route-infeasible':4,
         'tolerance-pass':0,'tolerance-fit':4,'tolerance-interior':4,'tolerance-unknown':5}
def run(raw,out,expect,check=False):
    cmd=[sys.executable,str(ROOT/'formal/certify.py'),str(raw),str(out)]
    if check: cmd.append('--check')
    r=subprocess.run(cmd,capture_output=True,text=True,timeout=160)
    if r.returncode!=expect: raise AssertionError((raw,r.returncode,r.stdout,r.stderr))
    if expect!=2:
        assert json.loads(r.stdout)['kernel']=='checked'
    print('PASS',raw.name,'check' if check else 'generate',expect,r.stdout.strip(),flush=True)
def write(path,d):
    path.write_text(json.dumps(d,ensure_ascii=False),encoding='utf8')
    return path
def read(path):return json.loads(path.read_text(encoding='utf8'))

def suite(root):
    for name,code in SAMPLES.items():
        raw=ROOT/'examples'/(name+'.json')
        run(raw,root/name,code)
        claim=read(root/name/'claims.json')
        assert len(claim['rows'])==(12 if name.startswith('route-') else 1)
        if name in ['route-standard','route-tight']:
            assert claim['selection'][3]==(12000 if name=='route-standard' else 12950)
        if name=='route-infeasible':
            assert not claim['selection'] and all(row['ruledOut'] for row in claim['rows'])
    orig=ROOT/'examples/route-standard.json'
    target=root/'route-standard'
    run(orig,target,0,True)
    with tempfile.TemporaryDirectory() as td:
        tmp=Path(td)
        for k in ['price','error','option','policy']:
            d=read(orig)
            if k=='price': d['options']['pins'][0]['priceFen']-=1
            if k=='error': d['options']['installation'][1]['errors']['AD']=.5
            if k=='option': d['options']['machining'].pop()
            if k=='policy': d['policy']['budgetFen']=1
            run(write(tmp/(k+'.json'),d),target,2,True)
        path=target/'claims.json';old=path.read_bytes()
        try:
            for k in ['price','missing','eligible','winner']:
                d=json.loads(old)
                if k=='price': d['rows'][0]['priceFen']=1
                if k=='missing': d['rows'].pop()
                if k=='eligible': d['rows'][0]['certifiedAllowed']=True
                if k=='winner': d['selection'][3]=1
                write(path,d);run(orig,target,2,True)
        finally: path.write_bytes(old)
        path=target/'Certificate.lean';old=path.read_bytes()
        try:
            path.write_bytes(old+b'\n#eval 1\n')
            run(orig,target,2,True)
        finally:path.write_bytes(old)
        # Cheaper, within-policy combinations fail the coarse lower-cost test
        # but the drive cannot use the 180 degree witness in this example.
        d=read(orig);d['linkage']['drivers'][0]['rangeDeg']=[30,120]
        run(write(tmp/'cheap-unknown.json',d),tmp/'unknown',5)
        c=read(tmp/'unknown/claims.json')
        assert c['selection'] and c['cheaperUnknownOrNoWinner']
        print('PASS cheaper unproved route blocks global claim',flush=True)
        for bad in ['bad-price','bad-proof','missing-combination','wrong-minimum']:
            src=old.decode()
            base,claims=src.split('def claims : List Row := ',1)
            line,tail=claims.split('\n',1)
            if bad=='bad-price':line=line.replace('5800,','5801,',1)
            if bad=='missing-combination':line='['+line.split('⟩, ',1)[1]
            if bad=='wrong-minimum':
                chosen=tail.split('def chosen : Row := ')[1].split('\n')[0]
                alternative=next(v for v in line[1:-1].split('⟩, ') if '12950, true' in v)
                tail=tail.replace(chosen,alternative.rstrip('⟩')+'⟩',1)
            if bad=='bad-proof':tail+='\nexample : (1 : Nat) = 2 := by decide\n'
            src=base+'def claims : List Row := '+line+'\n'+tail
            assert src!=old.decode()
            try: check_lean(src)
            except ValueError as exc:
                assert 'error:' in str(exc),str(exc)
                print('PASS kernel rejected',bad,flush=True)
            else: raise AssertionError(bad+' was accepted')
        for bad in ['duplicate','injected-id','negative']:
            d=read(orig);p=d['options']['pins'][0]
            if bad=='duplicate': d['options']['pins'].append(deepcopy(p))
            if bad=='injected-id': p['id']='p"\n#eval 0'
            if bad=='negative': p['errors']['pinDiameter']=-1
            run(write(tmp/(bad+'.json'),d),tmp/bad,2)
    print('PASS complete',flush=True)
if __name__=='__main__':
    if len(sys.argv)>1:
        root=Path(sys.argv[1]);root.mkdir();suite(root)
    else:
        with tempfile.TemporaryDirectory() as td:suite(Path(td))
