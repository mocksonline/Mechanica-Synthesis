# v0.4 通用实体适配与装配验收

主仓库 0d7c2e3 的 v0.3 模块可直接复用。增量仅涉及 src/cad-{assets,motion,cli}.mjs、viewer/cad.html、viewer/cad-viewer.js、examples/cad-*.json、tests/cad.test.mjs、tests/cad-browser.cjs 与本说明。无须改写原编译入口。依赖现有 Three.js、Replicad、OpenCascade 和 esbuild，Playwright 只用于测试。

## 运行

在仓库根目录执行以下命令，目标目录必须尚不存在，父目录须已存在。

```sh
node src/cad-cli.mjs examples/cad-stage.json out-cad
node src/serve.mjs out-cad
```

用浏览器打开服务打印的地址。浏览器不运行 CAD 内核。下载的 assembly.step 始终是名义姿态，拖动只改变屏幕预览。可点击驱动名称再直接拖动关联实体。近轴视角、驱动投影退化或多个映射解时请使用滑条。路径复核页可逐项选择已检查姿态及未决区间中点。红色表示抽检确认的实体穿透，橙色用于未决对或接触。装配放置、制造路线与扫掠证据在 plan.json，局部网格、名义矩阵、运动链和局部接口在 scene.json，离散实体检查在 report.json，中文摘要在 review.txt。页面需要本地 HTTP 服务。

CLI 返回 0 表示声明范围内通过，4 表示失败或未决，两者均生成复核文件。2 表示输入、计算或写入出错。失败样例的 STEP 仅供诊断，不可作为生产放行依据。

## 几何声明

沿用 mechanica.assembly/0.3，在模板或实例上加入 asset。所有模型共享局部中心 center 和全尺寸 size，单位 mm，坐标轴通过零件放置矩阵变化。asset 的显式字段不支持任意 CAD 表达式。

| kind | 尺寸与几何 | 接口 |
|---|---|---|
| box | 实心长方体。solidBox 无 asset 时按此生成 | top、bottom |
| cylinder | 本地 Z 向圆柱，size 为 [直径,直径,长度] | top、bottom、axis |
| plate | holes 数组含 u、v、diameter，从局部 +Z 面加工通孔，u、v 相对板中心。孔不得相交或越边 | top、bottom、hole0 等孔口 |
| tube | 矩形空心型材，本地 X 向贯通，size 为 [长度,外宽,外高]，wall 为等壁厚。未建圆角和牌号细节 | top、bottom、start、end |

asset.bind 把接口名映射到已声明的端口 ID，逐项核对原点和有向法向。接口为基准点，端面中心不一定有材料。圆柱、空心型材和带孔板必须标为 envelope。所有资产检查解析体积、内核包围盒和网格范围。临时姿态用求解器生成刚体变换，STEP 用名义姿态变换后的实体。浏览器按根到叶的顺序组合名义世界轴上的相对运动，逐抽检姿态与求解结果比对。共用驱动支持不同传动比和相反方向。

## 结论边界

- 路径包络沿用 v0.3 的有向盒和速度上界，只涵盖声明的分段线性驱动路径。只保留每对首个未决区间。保守外包相交不能证明真实实体接触或干涉。
- 实体抽检按名义姿态、已知失败、路点、未决中点和分段二分点安排，最多 40 个不同姿态，最多 32 个零件。省略抽检会留下未决状态。手工拖动不会增加抽检。无路径时仅复核名义姿态。
- 每对实体先计算 OpenCascade 距离，距离不超过 0.00001 mm 时求布尔交集。交集体积大于 0.000001 mm³ 为失败，否则为接触或近接未决。内核异常为未决。抽检通过不会清除包络未决。数值阈值不代表加工公差。
- 未验证任意曲面连续碰撞、真实供应商几何、螺纹、强度、材料变形、刀路或工艺等效性。教学滑台表达运动关系，省略实际支承与紧固结构。接口位置和制造路线按输入声明，未做工艺特征反推。

## 回归

```sh
node --test tests/cad.test.mjs
mkdir -p builds
for n in stage crash contact clearance; do
  node src/cad-cli.mjs examples/cad-$n.json builds/$n
done
PORT=18804 node src/serve.mjs builds
```

另一个终端运行 node tests/cad-browser.cjs。可通过 CHROMIUM 覆盖浏览器路径，CAD_URL 覆盖以斜杠结尾的测试地址。浏览器脚本依赖 Playwright，使用固定视口点取示例模型。

| 样例 | 实体抽检 | 路径包络 | 总结果 |
|---|---|---|---|
| stage | 17 个通过 | 通过 | 通过 |
| crash | 19 个中有路点间实体相交 | 未决 | 失败 |
| contact | 17 个，存在接触 | 未决 | 未决 |
| clearance | 10 个通过，圆轴位于型材孔腔 | 未决 | 未决 |

STEP 回读以同一 OpenCascade 实现核对总体积和世界边界，尚未在第三方 CAD 应用验证装配层级、颜色与名称。
