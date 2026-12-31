"""Generate and kernel-check a closed Lean file from a trusted raw JSON input."""
import argparse, hashlib, itertools, json, os, re, shutil, subprocess, sys, tempfile
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
VERSION = "4.12.0"
U = 10**6
SUPPLIED = [
    "原始 JSON 为外部可信基准。字段解析、单位换算、选项编码与校验器本身在 Lean 信任边界之外。",
    "误差独立有界，孔销平行、局部偏心有界。板件平行，名义厚度 4 mm，最近中心距 6 mm，孔径 6 mm，销径 5 mm。",
    "长度在任意共同有理细分网格上。实际 BD 距离满足 |AD−AB| ≤ BD ≤ AD+AB。地架沿 +X，若 180° 在行程内，零角误差时允许 BD=AD+AB。",
    "角误差不改变全方向三角包络。未证明实数三角函数区间、圆交点存在、分支连续性、CAD、承载或实际工艺能力。",
    "仅比较输入三个选项组的完整笛卡尔积，按分相加，不推断未列出的供应商、采购或工艺数据。"
]
GROUPS = {"machining": "AB BC CD holeDiameter thickness", "pins": "pinDiameter",
          "installation": "AD mountDeg zeroDeg axisOffset centerZ"}
FACES = {s+a for s in '+-' for a in 'XYZ'}

def require(test, msg):
    if not test:
        raise ValueError(msg)

def unique(items):
    result = {}
    for key, value in items:
        require(key not in result, "JSON 字段重复 "+key)
        result[key] = value
    return result

def keys(x, spec):
    require(type(x) is dict and set(x) == set(spec.split()), "缺少必要字段或包含额外字段，应为 "+spec)
    return [x[k] for k in spec.split()]

def micro(v, signed=False):
    require(type(v) in (int, Decimal) and abs(v) <= 10**6 and (signed or v >= 0), "数值越界")
    require(v == 0 or not isinstance(v, Decimal) or v.adjusted() >= -6, "超出六位小数")
    a,b = v.as_integer_ratio()
    require(a*U % b == 0, "无法精确转换至百万分之一")
    return a*U//b

def token(s):
    require(type(s) is str and re.fullmatch(r'[A-Za-z0-9._-]{1,80}',s), "非法编号或工艺名称")
    return s

def money(v):
    require(type(v) is int and 0 <= v <= 10**10, "金额须用整数分")
    return v

def link(d, requirements):
    schema,title,units,joints,lengths,drives,branch,samples = keys(d,'schema title units joints lengths drivers branch samples')
    require(schema=='mechanica.planar4r/0.7' and type(title) is str and units=='mm' and branch in ('positive','negative') and type(samples) is int and 2<=samples<=33,'仅接受带 samples 的 v0.7 四杆')
    require(type(joints) is list and len(joints)==4 and {j['id'] for j in joints}==set('ABCD'),'需要 A B C D')
    points={}
    for j in joints:
        fixed=j['id'] in 'AD'
        keys(j,'id kind fixed' if fixed else 'id kind')
        require(j['kind']=='R','仅支持转动副')
        if fixed:
            require(type(j['fixed']) is list and len(j['fixed'])==2,'坐标无效')
            points[j['id']]=[micro(v, True) for v in j['fixed']]
    g=points['D'][0]-points['A'][0]
    require(points['D'][1]==points['A'][1] and 14*U<=g<=5000*U,'本版仅接受名义地架朝 +X')
    lens={}
    for l in lengths:
        k,v=keys(l,'between mm')
        require(k in ('AD','AB','BC','CD') and k not in lens,'杆名重复或不支持')
        lens[k]=micro(v)
    require(lens.get('AD',g)==g and all(14*U<=lens[k]<=5000*U for k in ('AB','BC','CD')),'无效杆长或地架不一致')
    require(type(drives) is list and len(drives)==1,'需要单个驱动')
    k,span,v=keys(drives[0],'link rangeDeg valueDeg')
    lo,hi=[micro(x,True) for x in span]
    require(k=='AB' and -3600*U<=lo<hi<=3600*U and hi-lo<=360*U and lo<=micro(v,True)<=hi,'驱动范围无效')
    return [g,lens['AB'],lens['BC'],lens['CD'],lo,hi,*map(micro,requirements)]

def parse(d):
    route=d['schema']=='mechanica.tolerance-routes/0.9'
    if route:
        _,raw,req,pol,opts=keys(d,'schema linkage requirements policy options')
        l=link(raw,keys(req,'requiredRadial requiredGap'))
        budget,allowed,faces,n=keys(pol,'budgetFen allow allowedFaces maxFaces')
        require(type(allowed) is list and type(faces) is list and set(faces)<=FACES and type(n) is int and 0<=n<=6,'政策无效')
        policy=[money(budget),list(map(token,allowed)),faces,n]
        keys(opts,'machining pins installation')
    else:
        schema,raw,e,f,t=keys(d,'schema linkage errors fit layers')
        require(schema=='mechanica.planar-tolerance/0.8','不支持的输入版本')
        keys(e,'AB BC CD AD mountDeg zeroDeg')
        keys(f,'holeDiameter pinDiameter axisOffset requiredRadial')
        keys(t,'centerZ thickness requiredGap')
        l=link(raw,[f['requiredRadial'],t['requiredGap']])
        policy=[0,['local'],['+Z'],1]
        opts={k:[dict(id=k,process='local',priceFen=0,faces=['+Z'] if k=='machining' else [],
              errors={z:(e|f|t)[z] for z in names.split()})] for k,names in GROUPS.items()}
    groups=[]
    count=1
    for group,names in GROUPS.items():
        require(type(opts[group]) is list and opts[group],'选项组为空')
        count*=len(opts[group])
        require(count<=64,'本核验器上限为 64 个组合')
        rows=[]; seen=set()
        for o in opts[group]:
            ident,proc,cost,faces,errors=keys(o,'id process priceFen faces errors')
            require(token(ident) not in seen and type(faces) is list and set(faces)<=FACES and
                    len(faces)==len(set(faces)) and bool(faces)==(group=='machining'),'选项重复或加工面无效')
            seen.add(ident)
            rows.append([[ident,token(proc),money(cost),faces],*map(micro,keys(errors,names))])
        groups.append(rows)
    return route,l,policy,groups

def evaluate(l,policy,m,p,i):
    g,a,b,c,lo,hi,rad,gap=l
    _,ea,eb,ec,eh,et=m
    _,ep=p
    _,eg,em,ezero,off,ez=i
    require(min(g-eg,a-ea,b-eb,c-ec)>=14*U and max(em,ezero)<=180*U and eh<6*U and ep<5*U and ez<3*U and et<4*U,'选项误差越界')
    offers=[v[0] for v in [m,p,i]]
    price=sum(o[2] for o in offers)
    flags=price<=policy[0] and all(o[1] in policy[1] for o in offers) and len(m[0][3])<=policy[3] and set(m[0][3])<=set(policy[2])
    r=U-eh-ep-2*(off+rad)
    z=2*U-2*ez-et-gap
    inner=abs(g-a)-eg-ea-abs(b-c)-eb-ec
    outer=b-eb+c-ec-g-eg-a-ea
    ok=flags and min(r,z,inner,outer)>0
    excluded=not flags or min(r,z)<=0 or (lo<=180*U<=hi and outer<=0)
    return [*[o[0] for o in offers],price,flags,r,z,inner,outer,ok,excluded]

def lean(x):
    if type(x) is str: return json.dumps(x)
    if type(x) is bool: return 'true' if x else 'false'
    if type(x) is list: return '['+', '.join(map(lean,x))+']'
    if type(x) is tuple: return '⟨'+', '.join(map(lean,x))+'⟩'
    if type(x) is int: return str(x)
    raise ValueError('不支持的 Lean 编码')

def build(raw):
    d=json.loads(raw.decode('utf-8'),parse_float=Decimal,object_pairs_hook=unique,
                 parse_constant=lambda _: require(False,'非法数值'))
    route,l,policy,groups=parse(d)
    combos=list(itertools.product(*groups))
    rows=[evaluate(l,policy,*c) for c in combos]
    winner=min((j for j,v in enumerate(rows) if v[9]),key=lambda j:(rows[j][3],rows[j][:3]),default=None)
    unknown=[v[:4] for v in rows if not v[9] and not v[10] and (winner is None or v[3]<rows[winner][3])]
    status=('conditional' if winner is not None else 'excluded') if not unknown else 'unresolved'
    sha=hashlib.sha256(raw).hexdigest()
    lines=[(HERE/'Mechanica.lean').read_text(), '-- RAW SHA256 '+sha,'open Mechanica','namespace Instance',
           'set_option maxHeartbeats 8000000','set_option maxRecDepth 8192']
    offers=[[tuple([tuple(v[0]),*v[1:]]) for v in group] for group in groups]
    lines+=['def job : Job := '+lean((tuple(l),tuple(policy),*offers)),
            'def claims : List Row := '+lean([tuple(v) for v in rows]),
            'theorem reconstruction : rows job = claims := by decide',
            '#print axioms reconstruction']
    if winner is not None:
        lines+=['def chosen : Row := '+lean(tuple(rows[winner])),
                'theorem optimum : Cheapest job chosen := by',
                '  apply minimum_of_scan','  · rw [reconstruction]; decide','  · decide','  · rw [reconstruction]; decide',
                'theorem safe : ∃ m ∈ job.machines, ∃ p ∈ job.pins, ∃ i ∈ job.installs,',
                '    row job m p i = chosen ∧ allowed job.policy m p i = true ∧ Robust (limits job.link m p i) :=',
                '  selected_sound job chosen optimum','#print axioms optimum','#print axioms safe']
    else:
        lines+=['theorem no_certified : ∀ m ∈ job.machines, ∀ p ∈ job.pins, ∀ i ∈ job.installs,',
                '    ¬ (allowed job.policy m p i = true ∧ certified (limits job.link m p i) = true) := by',
                '  apply none_of_scan','  rw [reconstruction]; decide','#print axioms no_certified']
    if route:
        scan = 'r.ruledOut' if winner is None else 'decide (chosen.cost ≤ r.cost) || r.ruledOut'
        lines += [f'theorem unresolved_audit : (rows job).all (fun r => {scan}) = {lean(not unknown)} := by',
                  '  rw [reconstruction]; decide','#print axioms unresolved_audit']
    if not route:
        m,p,i=[tuple(g[0]) for g in offers]
        lines+=['def x := limits job.link '+lean(m)+' '+lean(p)+' '+lean(i)]
        v=rows[0]
        if v[5]>0:
            lines+=['theorem goodFit : ∀ k hole pin off : Int, 0 < k → k*x.holeMin ≤ hole → pin ≤ k*x.pinMax → off ≤ k*x.offset → k*x.radial+k*x.radial < hole-pin-(off+off) :=',
                    '  fun k a b c hk => radial_bound x k a b c hk (by decide)','#print axioms goodFit']
        if v[6]>0:
            lines+=['theorem goodGap : ∀ k s a b t u : Int, 0 < k → k*6000000 ≤ s → a ≤ k*x.centerZ → -(k*x.centerZ) ≤ b → t ≤ k*(4000000+x.thickness) → u ≤ k*(4000000+x.thickness) → k*x.gap+k*x.gap < (s+b-a)+(s+b-a)-t-u :=',
                    '  fun k s a b t u hk => plate_bound x k s a b t u hk (by decide)','#print axioms goodGap']
        if v[5]<=0:
            lines+=['theorem badFit : x.holeMin-x.pinMax-(x.offset+x.offset) ≤ x.radial+x.radial := radial_failure x (by decide)','#print axioms badFit']
        if v[6]<=0:
            lines+=['theorem badGap : 6000000-x.centerZ-x.centerZ-(4000000+x.thickness) ≤ x.gap := plate_failure x (by decide)','#print axioms badGap']
        if v[8]<=0 and l[4]<=180*U<=l[5]:
            lines+=['theorem bad180 : straight job.link = true ∧ ∀ d : Int, d = x.gHi+x.aHi → x.bLo+x.cLo ≤ d :=',
                    '  ⟨by decide, fun d h => straight_failure x d h (by decide)⟩','#print axioms bad180']
    lines+=['#print axioms radial_bound','#print axioms plate_bound','#print axioms strict_closure','#print axioms complete','end Instance','']
    keys0='machining pins installation priceFen permitted radialMargin2 layerMargin innerMargin outerMargin certifiedAllowed ruledOut'.split()
    report={'schema':'mechanica.lean/0.11','rawSHA256':sha,'kind':'routes' if route else 'tolerance',
        'lean':VERSION,'SUPPLIED':SUPPLIED,'status':status,'units':'1e-6 mm; radialMargin2 doubled; costs in fen',
        'selection':None if winner is None or not route else rows[winner][:4],
        'cheaperUnknownOrNoWinner':unknown,'rows':[dict(zip(keys0,v)) for v in rows]}
    if not route and l[4]<=180*U<=l[5] and rows[0][8]<=0:
        m,p,i=combos[0]
        report['straightWitness']={'commandDeg':180,'mountDeg':0,'zeroDeg':0,'AD':l[0]+i[1],'AB':l[1]+m[1],'BC':l[2]-m[2],'CD':l[3]-m[3]}
    return '\n'.join(lines),report

def describe(r):
    labels={'conditional':'条件证明成立','excluded':'当前证书条件下无合规项','unresolved':'未证，不能放行'}
    out=['Lean 4.12.0 · '+labels[r['status']],'输入 SHA-256 '+r['rawSHA256'],
         '证书核已证：整数边界推导、组合表重建和已证许可集合的最低价或空集。' if r['kind']=='routes'
         else '证书核已证：整数余量与保守三角界的算术。单个公差输入使用固定零价、全许可的单行编码。',
         '条件证明：依赖 SUPPLIED，不能等同于全实数闭环几何或生产认证。']
    if 'straightWitness' in r:
        out.append('条件反例：180° 共线时，最长 AD+AB ≥ 最短 BC+CD。参数 '+json.dumps(r['straightWitness']))
    if r['selection']:
        a,b,c,price=r['selection']
        out.append(f'已证合规集合内最低价 {price} 分，{a} / {b} / {c}。')
    if r['cheaperUnknownOrNoWinner']:
        out.append('存在更低价或仍可能可行的未证项，不能断言全局最优或物理无解。')
    if r['kind']=='routes':
        out.append('仅比较该有限集合，不断言全局最优。')
    out.append('单位为百万分之一毫米。依次为二倍径向、板层、内侧、外侧裕量。')
    for v in r['rows']:
        reasons=[]
        if not v['permitted']: reasons.append('政策或预算拒绝')
        if v['radialMargin2']<=0: reasons.append('孔销最坏余量不足')
        if v['layerMargin']<=0: reasons.append('板层最坏余量不足')
        if v['outerMargin']<=0 or v['innerMargin']<=0:
            reasons.append('闭环保守界未通过')
        if not v['ruledOut'] and not v['certifiedAllowed']: reasons.append('未证')
        out.append(' / '.join(v[k] for k in ('machining','pins','installation'))+' · '+str(v['priceFen'])+' 分 · '+
                   ('合规（条件证明）' if v['certifiedAllowed'] else '、'.join(reasons))+' · '+
                   ' / '.join(str(v[k]) for k in ('radialMargin2','layerMargin','innerMargin','outerMargin')))
    return '\n'.join([*out,'SUPPLIED 与信任边界',*SUPPLIED,''])

def check_lean(source):
    lean_path=shutil.which(os.environ.get('LEAN','lean'))
    require(lean_path,'找不到 Lean 4.12.0，未核验')
    env={k:v for k,v in os.environ.items() if not k.startswith('LEAN_')}
    with tempfile.TemporaryDirectory(prefix='mechanica-check-') as td:
        def run(*args):
            return subprocess.run([lean_path,*args],cwd=td,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                                  timeout=120,text=True,encoding='utf-8')
        version=run('--version')
        require(version.returncode==0 and 'version '+VERSION+',' in version.stdout,'仅支持 Lean '+VERSION+' 实际版本 '+version.stdout)
        Path(td,'Certificate.lean').write_text(source,encoding='utf-8')
        result=run('-j1','-DwarningAsError=true','Certificate.lean')
        require(result.returncode==0,'Lean 内核核验失败\n'+result.stdout[:3500])
        require('Instance.reconstruction' in result.stdout and 'Mechanica.strict_closure' in result.stdout,'缺少 Lean 依赖审计')
        for dep in re.findall(r'depends on axioms:\s*\[([^\]]*)\]',result.stdout):
            require(set(re.split(r',\s*',dep))<={'propext','Quot.sound','Classical.choice'},'意外的证明依赖 '+dep)
        return version.stdout+result.stdout

def main():
    parser=argparse.ArgumentParser(description='从原始 JSON 生成或重验 Lean 4.12 证书')
    parser.add_argument('input',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--check',action='store_true',help='逐字比较重新生成的证书和声明，再用 Lean 复验')
    a=parser.parse_args()
    require(a.input.stat().st_size<=1000000,'单个输入须小于 1 MB')
    source,report=build(a.input.read_bytes())
    files={'Certificate.lean':source,'claims.json':json.dumps(report,ensure_ascii=False,indent=2)+'\n',
           'review.txt':describe(report)}
    if a.check:
        for name,value in files.items():
            require((a.output/name).read_bytes()==value.encode('utf8'),'原始输入与证书不符或内容被改动：'+name)
    else:
        require(not a.output.exists(),'目标必须为新目录')
    # Never execute supplied source. The tool checks only its own reconstruction.
    log=check_lean(source)
    if not a.check:
        a.output.mkdir()
        for name,value in {**files,'lean.log':log}.items():
            (a.output/name).write_text(value,encoding='utf8')
    print(json.dumps({'kernel':'checked','status':report['status'],'selected':report['selection'],
                      'count':len(report['rows']),'unknown':len(report['cheaperUnknownOrNoWinner'])}))
    return {'conditional':0,'excluded':4,'unresolved':5}[report['status']]

if __name__=='__main__':
    try: sys.exit(main())
    except Exception as e:
        print(json.dumps({'kernel':'not_accepted','error':str(e)},ensure_ascii=False),file=sys.stderr)
        sys.exit(2)
