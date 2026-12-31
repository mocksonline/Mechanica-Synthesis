# v0.8 平面四杆有界误差验算

基于 b404421，复用 v0.7 的机构定义和名义诊断。独立入口不生成 CAD，也不改变既有查看器或 STEP。

```sh
node src/planar-tolerance-cli.mjs examples/tolerance-pass.json proof
node src/planar-tolerance-cli.mjs examples/tolerance-interior.json counter
node src/planar-tolerance-cli.mjs examples/tolerance-fit.json fit
node src/planar-tolerance-cli.mjs examples/tolerance-unknown.json unknown
node --test tests/*.test.mjs
```

目标目录须为新目录。tolerances.json 保存原输入、极值证据、裕量和反例，review.txt 给出中文结论。退出 0 表示所列三类义务均已证明，4 表示至少一项存在反例，5 表示没有反例但尚有未决项，2 表示输入或调用错误。不能用 nominalStatus 替代总结果。

## 输入和量词

linkage 嵌入 v0.7 JSON。名义 AD 须沿正负 X 或 Y，安装后长度和方向可以独立变化。以 JSON 解析后的十进制数为准，证明输入精度限 0.000001 mm 或度。errors.AB、BC、CD、AD 为四个孔距的对称绝对误差上限。mountDeg 为地架安装角偏差，zeroDeg 为主动角零偏。每个参数在声明闭区间内独立变化，单个实例的误差沿整个运动保持不变。

fit.holeDiameter、pinDiameter 均为直径误差幅值，axisOffset 是孔轴相对径向偏心上限，requiredRadial 是扣除偏心后要求严格超过的间隙。layers.centerZ、thickness 是每层中心高度与板厚误差幅值，requiredGap 是板间严格余量。长度单位均为 mm。销孔局部装配与理想转动副的孔中心轨迹分开验算，不据此推导有游隙机构的实际轨迹。

## 全区间证据

令 g、a、b、c 依次为 AD、AB、BC、CD。相对角 t 为指令角加零偏再减名义基准角和安装角偏差。指令区间两端各扩张两项角误差之和。区间端点及其中所有 180° 整数倍包含 cos t 的全部极值。

1. d = |BD|，d² = (g−a)² + 2ga(1−cos t)。下界用 g 区间和 a 区间的最小距离平方，加 2g_min a_min (1−cos_max)。两项的极小值可以来自不同实例，因此这是安全外包。上界取 cos_min 时的四个长度角点，因为二次式对每个变量分别凸。
2. 令 V = max |b−c|，U = min(b+c)。若向外取整的距离界满足 V < d_min 且 d_max < U，两圆对全部组合严格相交。交点相对 BD 的高度下界是 sqrt((U²−d_max²)(d_min²−V²))/(2d_max)。两分支间距为高度两倍，正负分支都能连续保持。
3. 未通过上述充分条件时，只接受具体误差组合且用反向舍入证实 d > b+c、d < |b−c| 或严格证实边界相等的反例。候选来自角度极值、尺寸角点和部分中心点。不能确认则返回未决。区间依赖导致的负裕量不表示一定不可达。
4. 比较使用 BigInt，长度与角度倍率为一百万，余弦倍率为 10²⁷。角度先精确折叠到 0 至 90°，π 用其截断值及高一单位的值夹住。泰勒各项正幅值逐项向外取整，保留至 40 阶并用 42 阶项包住余项。平方根用整数上下取整。报告显示的小数不参与判定。数值网格仅用于独立回归。

## 局部配合及板件几何

v0.7 的 6 mm 孔与 5 mm 销，径向间隙下界为 (最小孔径−最大销径)/2−最大偏心。层中心名义高度为 0、6、12、18 mm，板厚 4 mm，板间最小间隙为 2−2×中心高度误差−厚度误差。只要该下界为正，六对平行板的 Z 投影均分离，与驱动位置无关。相邻板在共享铰点周围有重叠的环状端部，负层间距可构成穿透反例。未证明销与非配合杆、额外紧固件、变形、承载及真实加工装配安全。

## 示例结果

- pass 整周内外裕量下界 44.72、24.72 mm，分支高度至少 22.773453 mm，局部径向余隙 0.375 mm，板间余隙至少 1.75 mm。
- interior 名义行程通过。180° 时 AD=109.9、AB=27.95、BC=74.85、CD=62.95，BD=137.85 大于 BC+CD=137.80。两端仍可达。
- fit 名义闭环及带公差闭环均通过，局部配合径向间隙为 −0.025 mm，层间距为 −0.05 mm。
- unknown 内侧外包裕量 −0.317746 mm，未找到确认的反例，结论未决。
