# v0.11 Lean 核验记录

独立快照 3bd2877。官方 Lean 4.12.0，Linux x86_64，commit dc2533473114。只导入 Std。运行 python3 tests/lean-certificates.py checked，测试进程退出 0。套件逐次调用实际 CLI，Lean 检查时把警告当作错误。

| 原始输入 | 内核结果 | 工程结论 |
|---|---|---|
| route-standard | 完整重建 12 项，证明最低价与入选项边界 | precise / normal / jig，12000 分 |
| route-tight | 完整重建 12 项，证明最低价与入选项边界 | precise / sorted / jig，12950 分 |
| route-infeasible | 12 项中符合本证书条件与政策的集合为空 | 无入选项 |
| tolerance-pass | 二倍径向、板层、条件三角界通过 | 条件证明成立 |
| tolerance-fit | 最坏径向和板层余量均不满足严格要求 | 拒绝 |
| tolerance-interior | 180° 在行程内，共线前提下 138.15 ≥ 137.80 mm | 条件反例 |
| tolerance-unknown | 局部两项已证，保守闭环条件不足 | 未证，退出 5 |

对照例将标准行程缩至 30°–120°。有两项更便宜但无法用 180° 反例排除，已证集合最低价仍为 12000 分，核验器返回 5，不断言全局最优。

负例分两层。重验程序拒绝原始价格、误差、选项、政策、候选表、入选结果、证书源码等不一致。另将错误价格、错误命题、缺失组合和更贵的合规项作为错误证书直接提交 Lean，四项均未通过。重复编号、非法字符和负误差在生成前被拒绝。

依赖审计见每个 checked 子目录中的 lean.log。组合表重建不依赖公理，其他定理的依赖限于 Lean 标准基础 propext、Quot.sound 和 Classical.choice 的子集。无自定义公理，无跳过证明或原生判定。Lean 核验针对编码后整数和共同有理细分。SUPPLIED 与尚未形式化内容见 formal/README-zh.md 和每个 claims.json。没有重跑原 CAD 或 JS 全仓回归。

主线程独立复核：用主仓库七份原始 JSON 逐字重建证书、声明和中文报告，检查 SHA-256、实际 Lean 日志及基础公理审计，全部一致。原工具链已由独立任务清理；本次复核不是第二次 Lean 内核运行。

主仓库 Node 回归：86/86 通过；未安装 Lean 的入口实测退出 2，不产生证书。
