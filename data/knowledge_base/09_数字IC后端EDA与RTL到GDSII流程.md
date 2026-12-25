# 数字 IC 后端 EDA 与 RTL-to-GDSII 全流程

## 1. 从 RTL 到 GDSII 物理版图的完整链条

现代超大规模数字集成电路（ASIC/SoC）依赖成熟的 **EDA（电子设计自动化）** 工具链，将硬件描述代码逐步转化为可交付晶圆代工厂（Foundry）制造光掩膜版的 **GDSII** 几何图形文件：

1. **逻辑综合（Logic Synthesis）**：将 RTL Verilog 代码结合目标工艺库（Standard Cell Library）与时序约束（SDC），翻译为最优的门级网表（Gate-level Netlist）。
2. **形式等价性验证（LEC / Equivalence Checking）**：数学证明综合后的门级网表与原始 RTL 功能 100% 一致。
3. **布局规划（Floorplan）与电源网络（Power Grid）**：确定芯片 Die 面积、宏单元（SRAM/PLL/IO）位置以及多层 VDD/GND 电源网格，防止局部 IR Drop 压降过大。
4. **布局（Placement）**：将数百万甚至上亿个标准单元合理摆放在芯片核心区，优化线长、拥塞度与时序路径。
5. **时钟树综合（CTS, Clock Tree Synthesis）**：插入缓冲器构建平衡的时钟分发树，将所有触发器之间的**时钟偏斜（Clock Skew）**压缩到极小值。
6. **布线（Routing）**：在 10–15 层金属互连层中完成全部信号线的物理连线，兼顾串扰（Crosstalk）与电迁移（EM）。

## 2. 静态时序分析（STA）与建立/保持约束

在芯片流片前，必须通过**静态时序分析（STA, Static Timing Analysis）**覆盖所有工艺角（PVT Corners：Process / Voltage / Temperature）检查两条核心不等式（约定时钟偏斜 $T_{skew} = T_{clk,capture} - T_{clk,launch}$）：

- **建立时间（Setup Time）约束**（检查数据是否**跑得太慢**）：
  $$T_{clk} + T_{skew} \ge T_{c2q} + T_{comb,max} + T_{setup}$$
  违例修复思路：降低主频、拆分组合逻辑插入流水线寄存器、替换为高速低阈值（LVT）单元或增大驱动强度。
- **保持时间（Hold Time）约束**（检查数据是否**跑得太快**）：
  $$T_{c2q} + T_{comb,min} \ge T_{hold} + T_{skew}$$
  保持时间违例**与时钟频率 $T_{clk}$ 无关**，无法靠降频解决！标准修复思路是在过短路径中插入 Delay Buffer 延时单元。

## 3. 物理验证（Sign-off）：DRC、LVS 与寄生参数提取

流片（Tape-out）前的最后一道“安检门”称为 **Physical Verification / Sign-off**：

- **DRC（Design Rule Check，设计规则检查）**：核查版图几何图形是否满足晶圆厂规定的最小线宽、最小间距、孔包围密度及天线效应（Antenna Effect）等可制造性约束。
- **LVS（Layout Versus Schematic，版图与原理图一致性检查）**：从 GDSII 版图中重新提取器件与连接关系网表，与逻辑网表逐节点比对，确保没有短路、开路或器件尺寸错误。
- **PEX（寄生参数提取）**：提取实际金属走线带来的寄生电阻 $R$ 与寄生电容 $C$（生成 SPEF 文件），反馈回 STA 做最精确的后仿签核。
