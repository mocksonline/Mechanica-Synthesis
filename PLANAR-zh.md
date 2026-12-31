# v0.7 平面四转动副闭环

基于 8c0da10。只新增 src/planar*.mjs、examples/planar-*.json、tests/planar* 和本说明。沿用已有 Replicad、OpenCascade、Three.js、esbuild 及查看器。打包时只为闭环入口替换运动矩阵计算和检查标签。

## 复现

```sh
mkdir -p runs
node src/planar-cli.mjs examples/planar-rocker.json runs/rocker
node src/planar-cli.mjs examples/planar-platform.json runs/platform
node src/planar-cli.mjs examples/planar-negative.json runs/negative
node src/planar-cli.mjs examples/planar-unreachable.json runs/unreachable
node --test tests/*.test.mjs
PORT=18807 node src/serve.mjs runs
```

第四条编译预期退出 4。每个输出子目录必须是新目录。另一个终端运行 node tests/planar-browser.cjs，浏览器打开服务地址下的 /rocker/、/negative/ 或 /platform/。可用 CHROMIUM、PLANAR_URL 指定测试浏览器和服务根地址。

## 约束与结论

- A、D 为固定坐标，B、C 为活动铰点。关节均绕 Z 轴。AB、BC、CD 给出孔距，AD 可选，仅与固定坐标交叉核对。长度 mm。唯一输入是 AB 相对世界 +X 的逆时针角，单位度。名义角必须位于递增的至多一圈区间内。
- B、C 共四个平面坐标。三个活动杆长约束独立时剩一个自由度，指定 AB 角后剩零个。BC、DC 为被动杆的绝对角。明确指定 positive 或 negative，分别选择向量 BD 与 BC 叉积的正负号。两个离散装配根不计作自由度。
- 设地架长度 g、方向 φ，曲柄长 a。BD 距离平方为 g² + a² − 2ga cos(θ−φ)。端点和区间内 φ+kπ 包含全部极值。全区间 BD 必须严格介于 |BC−CD| 和 BC+CD 之间，并留出最大杆长的 1e-8 数值裕量。相切、同心或过近拒绝。严格条件保证两圆交点分离，固定符号根连续。主动角和 AB 长给定 B，BC 与 CD 的约束梯度在 C 处不平行，因此该范围内主动角局部确定其余坐标。
- 每个实际角度重新求两圆交点，连续展开被动角，并复算三条杆长和两端闭合残差。查看器和 CAD 共用解，不插值离散网格。示例杆件孔距至少 14 mm。四块带孔板分层，销轴与孔径分别 5 和 6 mm，示意间隙未校核制造配合。
- 缺驱动或缺杆长、额外固定、冗余杆长、矛盾地架长度、越界、机构奇异、不可达均有独立诊断。失败写 report.json 和 review.txt，不交付 STEP。实体只检查 2 至 33 个等距姿态及去重后的名义角。角度区间可闭合不代表连续无干涉。未验证承载、间隙动力学、疲劳、销轴保持或实际工艺。
- 实测整周正分支 13 姿态、负分支 7 姿态、平行四边形 9 姿态。反例两端可达，180° 时中心距 138 mm，超过 133 mm，抽检数设为 2 仍会被解析检查拒绝。平台 STEP 通过同内核回读体积核对，未做第三方 CAD 验证。
