# v0.6 模块组合实验

增量基于 f51124c。使用主仓库已有依赖和原有几何、计价、查看器接口，无须覆盖旧文件。

```sh
node src/compose-cli.mjs examples/height-modules.json height-out
node src/serve.mjs height-out/cad
node src/compose-cli.mjs examples/height-unmet.json unmet-out
node src/compose-cli.mjs examples/stop-function.json stop-out
node --test tests/*.test.mjs
```

目标目录须不存在。0 表示通过所列验收，4 表示没有可行组合，2 表示图结构、输入或运行错误。composition.json 含端口绑定、规则输出、逐项承诺、排除证据与路线成本。composition.txt 是中文摘要。仅通过的方案交付 cad 子目录及名义 STEP。

## 如何组合

原生输入为 mechanica.modules/0.6，单位 mm、度、元。datum.origin 是导轨长度中点对应的安装基准，axis 指定正 X、Y 或 Z 方向。节点用 from 引用上游的 节点ID:端口ID，不依赖输入顺序。每个物理输出只供一个模块占用，可另作验收目标。可在 mount 和 surface 之间插入任意数量的 extend，受 12 个节点、64 个候选的上限约束。

| 能力 | 输入与输出 | 可替换实现或参数 |
|---|---|---|
| translate | root:datum → carriage | 单轨或双轨，range 给出行程 |
| mount | carriage → seat | 外购或单面钻孔，按轨距生成孔位 |
| extend | seat → seat | length 为 12 至 120 的矩形管 |
| surface | seat → work | width、depth，可选 yaw；局部 +X 为工作面法向 |
| indicate | work → signal | 非承力标识，外购或获准的 FDM |

module-library.mjs 封装模块，复用 v0.5 的导向、跨接与功能面实体生成函数。compose.mjs 负责类型匹配、拓扑排序、下游宽度反传、模块局部标识隔离、实体端口重绑定、承诺核验和确定性排序。旧版挡块输入只在 adaptStop 中转换成图。新承托面直接使用同一模块库，未按产品名分派。扩展模块必须声明输入类型、输出名与类型、参数白名单和 emit。局部引用 @0、@1 指向上游端口提供的实体引用。只接受可信代码注册的模块，不执行输入中的脚本。

## 核验与限制

work 的目标必须包含 normal、travel、yaw、width、depth、error、angularError、clearance。可增加 datumRange，表示零偏转下沿指定世界轴所需覆盖的工作面中心坐标区间。区间按覆盖、宽深与法向按一致、误差按上限、剩余间隙按下限核验。未知承诺、无法兑现的输出、缺端口及环路均拒绝。workspace 是世界三轴最大外廓尺寸预算，不是绝对禁入区域。按平移端点、转轴整圆与示例误差余量保守计算。当前求解范围为单输入串联模块、一个平移驱动和可选一个转轴，不含闭环逆解。

高度示例的 96 mm 工作面淘汰单轨。CNC 未获许可，223.20 元的自制托板组合被排除，选择 230.30 元的双轨外购托板组合。实际求解得到工作面中心从 [-90,0,124] 到 [-90,0,269]，10 个姿态完成实体抽检。反例要求覆盖 120 至 275 mm，未交付 STEP。三个挡块基准保持原有结构分支和估价，原不可行输入仍未建模。

型号、价目、容差预算与预留间隔均沿用示例假设。名义运动学端点和实体抽检不等于生产认证。未验证承载、锁止、防坠、连接细节或严格公差区间。报告中的 assumed 表示误差预算假设，kinematics 表示求解模型复核。仅示例估价，不能按图直接制造。

浏览器复现时将 height-modules、stop-function、stop-precision、stop-fixed、stop-infeasible 五个同名输入各编译至 runs 下的同名目录。运行 PORT=18806 node src/serve.mjs runs 后，在另一终端执行 node tests/modules-browser.cjs。CHROMIUM 和 MODULE_URL 可指定浏览器与服务地址。
