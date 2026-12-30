# 通用机械装配意图编译器 v0.3 实验分支

用一个带回转指针的直线滑台演示装配关系、驱动传播、干涉检查和工艺选择。示例中的长方体是教学模型，MGN12 只用来校验目录接口，外形和报价都未经供应商确认。

## 运行与集成

在本目录下使用 Node 22 和现有 Three.js 依赖。输出文件必须是新文件。

```sh
node src/assembly-cli.mjs examples/index-stage.json result.json
node src/assembly-cli.mjs examples/index-stage-collision.json collision.json
node --test tests/assembly.test.mjs
```

退出码 0 表示所声明范围内通过，4 表示检查失败或有未决区间，2 表示输入无效、结构约束错误或写入失败。后者把诊断写到标准错误。输出计划含名义变换、世界坐标端口、驱动、检查残差、运动证据、各工艺组合成本与拒绝原因。制造分支的 selected 只表示工艺筛选结果，整体放行要看顶层 status。

集成时只新增 src/assembly.mjs、src/sweep.mjs、src/routes.mjs、src/assembly-cli.mjs、两个 examples/index-stage*.json、tests/assembly.test.mjs 和本说明。src/catalog.mjs、src/manufacturing.mjs、src/additive.mjs 以及 catalog 目录为当前主仓库只读快照，无须覆盖。另可直接导入 compileAssembly(doc, catalog) 或 assembly(doc, {types, components})。原有书籍夹具入口保持独立。

## 输入契约

- schema 为 mechanica.assembly/0.3。长度单位 mm，角度单位度。parameters 支持数值、$名称和三项前缀表达式，如 ["+",10,"$gap"]。依赖按需解析，未知引用、循环、除零报错。表达式不执行脚本。
- templates 通过 extends 单继承，parts 通过 template 实例化。普通属性整项替换，ports 按 id 合并同名字段。component 可引用已有目录记录，目录端口须在实例或模板声明本地坐标系。两端均为目录端口时调用 CatalogTypes.compatible 验证接口种类和公称参数，普通端口按 kind 一致连接。目录字段不会自动生成真实几何。
- 每个零件用 size 和可选 center 描述局部盒。solidBox 表示模型精确采用实心长方体，envelope 表示声明的保守外包盒。后者必须由调用方确保包住实际几何。ground 是世界基准坐标系，空对象表示单位变换。
- 每个端口的 origin 是局部原点，axis 定义局部 Z 轴及装配面法向，x 确定绕轴方向，二者必须正交。role 可标记 functional_face。放置矩阵按 Three.js 列主序输出，作用于零件局部坐标。使用世界端口原点和法向可复核功能面。
- joints 从已定位的 from 向待定位的 to 传播，端点写作 零件ID:端口ID。fixed 完全定位，prismatic 沿端口 Z 轴平移，revolute 绕该轴旋转。先按父端口 Z 轴施加 offset 毫米与 clockDeg 度，opposed 为真时绕端口 X 翻转 180°，再施加关节运动，最后乘子端口局部变换的逆矩阵。不同关节可以共享一个 driver 并设置非零 ratio，包括反向传动。驱动范围由 range 给出，value 是名义值。轴单位不匹配、未被使用的驱动、越界值均报错。
- 求解按关节 ID 进行确定性拓扑传播。无基准的分支、无驱动的自由副报 UNDERCONSTRAINED。第二条定位关系与已求姿态相符时报 OVERCONSTRAINED，不符时报 CONSTRAINT_CONFLICT。冗余关系应改写成 checks。仅支持有向装配树和多个固定基准，不做闭环逆解、自动自由度消元或实体配合面识别。
- checks 只验算，不移动零件。position 检查端口点重合，distance 检查三维点距，parallel 检查轴线平行，coaxial 检查平行度和第二原点到第一轴线的垂距，plane 检查平行度和沿第一法向的有符号间距。平行允许反向。target 是距离目标，tolerance 与 angleToleranceDeg 为对称容差，未注时取 freeTolerance.mm 和 freeTolerance.deg，均未给时为零，仅保留 1e-9 数值裕度。公差用于残差验算，不模拟装配变形或制造分布。

## 运动证据与保证边界

独立检查名义姿态，即使 path 未给出或不包含名义姿态。path 是包含所有驱动值的路点数组，段内每个参数线性插值，角度按数值展开。结果的 segment 从 0 开始，t 为段内归一化时间。

对每个零件对，在区间中点测试两个有向盒的面法线和边叉积轴。固定其中投影间隙最大的世界方向。无变动上游旋转的平移速度可直接取相对速度在该方向的投影。其他平移按行程绝对值计，转动按弧度变化量乘下游最大半径计。半径上界累加子端口偏移、下游行程上界、局部盒中心偏移和半对角线。由三角不等式，这些项之和乘区间半宽给出中点到任一时刻的最大相对投影变化。

若中点间隙大于该界再加 1e-7 mm，即可排除该对在该区间相交。否则二分。只有两个 solidBox 在同一采样姿态通过分离轴测试确认正穿透才记录 hits。projectionOverlap 为最小投影重叠量，不是体积。仅接触、包络互穿或预算耗尽均保留 unresolved，不能视为通过。每对保留首个未决区间或确认碰撞证据。默认最大深度 10、采样 513 次，硬上限 18 和 4097 次。功能约束仅检查采样点。该算法使用双精度与数值裕度，未采用严格向外舍入，不能替代任意曲面实体连续碰撞证明、载荷分析或生产认证。

## 工艺优化与样例

每个零件 options 声明可互换、几何等效的工艺路线。purchased、profile、cut、cnc、fdm 的基础 cost 由调用方填写，包含材料、采购和锯切等费用。加工特征与打印增量另计。cnc 必须给出加工特征。沿用已有加工规则计算有向加工面、侧钻孔数和装夹批次，只有相同加工方式、材料类别、面向与显式夹具组才能分摊装夹费。打印采用已有材料和工时模型，默认关闭，缺失 loadRole 按主承力处理。允许 FDM 也不会自动允许打印主承力件。

最多枚举 4096 组组合，按总价、侧孔数、装夹批次、稳定 ID 排序。拒绝成本超限、工艺不满足或材料不可用的组合。主例有 8 种组合，示例价格 85.62 元，选择采购导轨、单面加工滑块、打印非承力指针和切割挡块。工艺等效性由输入声明，未从刀路或强度分析验证。

失败例仅把挡块中心移至 [-47,0,12]。三个路点均无碰撞，首段 t=0.625 时滑台与挡块相交。测试还覆盖旋转扫掠、包络误判防护、前缀表达式、装配树诊断、反向共享驱动、未注公差、工艺限制及实际命令退出码。
