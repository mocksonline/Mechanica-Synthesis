# v0.11 有界公差与有限选项的 Lean 核验

基于 3bd2877。只需把 formal/ 和 tests/lean-certificates.py 加入仓库，保留原始 examples/。不修改既有解释器，不需要 mathlib、Lake 项目、Node 或 CAD 依赖。要求 Python 3.10+ 和官方 Lean 4.12.0，命令 lean 须在 PATH，或把 LEAN 指向该版本可执行文件。核验器不联网、不自动安装工具链。

## 实际入口

在仓库根目录执行以下命令，生成时输出目录须不存在。

```sh
python3 formal/certify.py examples/route-standard.json route-proof
python3 formal/certify.py --check examples/route-standard.json route-proof
lean -j1 -DwarningAsError=true route-proof/Certificate.lean
python3 tests/lean-certificates.py
```

第三条只适合自行生成且信任的文件。对于外部证书只用第二条，核验器从独立可信原始输入重新生成源码并逐字比较，绝不执行提交的 Lean 文本。重新编译不依赖旧日志。lean.log 是观察记录，不参与判定。SHA-256 绑定原始输入字节，不能代替可信来源或数字签名。替换原始输入后重新生成得到另一道题，程序不能识别原始数据提供方是否诚实。

- 0 表示证书核已检查且在所列前提下满足要求。
- 4 表示核验通过，但存在局部反例、条件反例或已证集合为空且无未决项。
- 5 表示核验通过，但存在未证项影响可行性或最低价判断，不能放行。
- 2 表示输入无效、证书不符、工具链不可用或 Lean 检查失败。不把失败降级为成功。

## 核验的命题

1. 长度为百万分之一毫米的整数，角度为百万分之一度，价格为整数分。任意正整数 k 可同时细分所有长度，实际尺寸可取任意共同有理网格。radial_bound 给出孔径减销径再减双倍偏心的严格下界。plate_bound 使用两个独立中心偏移和实际厚度，证明名义中心距至少 6 mm 的各板对满足严格间隙。局部失败定理给出最坏端点的反向不等式。
2. 记 g=AD，a=AB，b=BC，c=CD，d=BD。SUPPLIED 为 g−a≤d、a−g≤d、d≤g+a。distance_bounds 推出 max(g下−a上,a下−g上)≤d≤g上+a上，strict_closure 再推出 b−c<d、c−b<d、d<b+c。它覆盖任意满足上述关系的距离。角误差不改变此保守界。全方向界偏宽时保留未证。若允许零安装偏差和 180° 主动角，另以 d=g上+a上 为条件检查同向伸直反例。
3. Lean 从原始三组选项的编码用 List.bind 构造完整组合，独立重算价格、工艺白名单、加工面、预算、误差余量和准入条件。reconstruction 核对整个有序表，complete 对任意三个组成员证明其组合在表内。optimum 量化全部原始成员，safe 证明所选项对应合规组合且满足 Robust，no_certified 则证明该准入条件下集合为空。unresolved_audit 单查更低价未排除项。相同价格按输入 ID 字典序择一，定理仅保证最低价，不要求唯一。未调用或导入 JS eligible、proved 或候选列表。
4. 单个公差实例使用零价、全许可的单行编码，共用同一检查器。未决时仍单独核验孔销和板层。claims.json 中 radialMargin2 是径向余量的两倍。ruledOut 包含政策排除、局部不等式失败或有 180° 条件反例的项。

## 信任边界

Python 负责读取无重复字段的原始 JSON、识别 v0.8/v0.9 子集、长度单位和结构编码，及生成中文报告。Lean 证明从编码后的数值开始。仅支持地架朝 +X、显式 samples 和标准杆件名、六位小数、最多 64 组组合。几何约束、误差独立性、工艺数据与价格真实性由使用者提供，见 claims.json 的 SUPPLIED。没有形式化连续实数几何、三角函数外包、圆交点、分支连续性或实体碰撞。没有断言全局物理最优。未对原始 JSON 解析器、报告文字、Lean 编译器和内核本身作形式验证。

## 主仓库集成入口

也可用 `npm run formal -- INPUT.json NEW_OUTPUT`、`npm run formal -- --check INPUT.json OUTPUT` 和 `npm run test:formal`。Lean 工具链未常驻服务器，需在具备 Lean 4.12.0 的计算机运行；既有 Node 入口不受影响。
