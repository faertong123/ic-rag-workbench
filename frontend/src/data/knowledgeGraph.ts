export type DomainId =
  | "physics"
  | "process"
  | "packaging"
  | "opto"
  | "circuits"
  | "advanced_dev"
  | "verilog"
  | "analog_ic"
  | "backend_eda"
  | "memory";

export interface DomainMeta {
  id: DomainId;
  label: string;
  color: string;
  doc: string;
}

export interface GraphNode {
  id: string;
  label: string;
  short?: string;
  domain: DomainId;
  x: number;
  y: number;
  summary: string;
  specs: string[];
  question: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  label: string;
}

export const GRAPH_DOMAINS: DomainMeta[] = [
  { id: "physics", label: "半导体物理", color: "#f97316", doc: "01_半导体物理与PN结基础.md" },
  { id: "advanced_dev", label: "先进器件", color: "#fb923c", doc: "06_MOSFET进阶与先进FinFET_GAA器件.md" },
  { id: "process", label: "CMOS 工艺", color: "#38bdf8", doc: "02_CMOS集成电路制造工艺流程.md" },
  { id: "packaging", label: "封装测试", color: "#34d399", doc: "03_集成电路封装与测试技术.md" },
  { id: "opto", label: "光电 × CIS", color: "#c084fc", doc: "04_半导体光电器件与CMOS图像传感器.md" },
  { id: "circuits", label: "导论与电路", color: "#fbbf24", doc: "05_集成电路导论与数字模拟电路基础.md" },
  { id: "verilog", label: "Verilog HDL", color: "#22d3ee", doc: "07_Verilog_HDL与数字系统设计.md" },
  { id: "analog_ic", label: "模拟 IC", color: "#f472b6", doc: "08_模拟集成电路与运算放大器基础.md" },
  { id: "backend_eda", label: "后端 EDA", color: "#a78bfa", doc: "09_数字IC后端EDA与RTL到GDSII流程.md" },
  { id: "memory", label: "存储器架构", color: "#4ade80", doc: "10_半导体存储器SRAM_DRAM与Flash架构.md" },
];

export const GRAPH_NODES: GraphNode[] = [
  // 01 Physics
  { id: "si", label: "本征硅 (Si)", domain: "physics", x: 90, y: 90, summary: "室温 300K 禁带宽度约 1.12 eV，热激发产生等浓度电子空穴。", specs: ["Eg ≈ 1.12 eV", "Ge ≈ 0.67 eV"], question: "室温下本征硅的禁带宽度是多少？" },
  { id: "doping", label: "N/P 型掺杂", domain: "physics", x: 225, y: 65, summary: "五价元素形成 N 型多子电子，三价元素形成 P 型多子空穴。", specs: ["五价 → N", "三价 → P"], question: "N 型半导体和 P 型半导体分别掺入几价元素？" },
  { id: "pn", label: "PN 结", domain: "physics", x: 185, y: 165, summary: "扩散形成耗尽层与内建电场，硅管正偏导通压降约 0.7 V。", specs: ["耗尽层", "内建电场"], question: "PN 结是如何形成耗尽层和内建电场的？" },
  { id: "mosfet", label: "MOSFET", domain: "physics", x: 325, y: 150, summary: "Vgs > Vth 形成导电反型层，直流输入阻抗极高。", specs: ["G/S/D/B", "三工作区"], question: "简述 NMOS 的导通原理与阈值电压 Vth 的作用。" },
  { id: "cmos_inv", label: "CMOS 反相器", domain: "physics", x: 335, y: 245, summary: "PMOS/NMOS 互补串联，任意稳态总有一管截止，静态功耗极低。", specs: ["极低静态功耗", "互补开关"], question: "为什么 CMOS 互补反相器具有极低的静态功耗？" },

  // 06 Advanced Devices
  { id: "sce", label: "短沟道效应", domain: "advanced_dev", x: 470, y: 65, summary: "特征尺寸微缩引发 Vth 滚降、DIBL 漏致势垒降低与亚阈值摆幅退化。", specs: ["DIBL", "SS > 60mV/dec"], question: "什么是短沟道效应中的 DIBL？" },
  { id: "hkmg", label: "HKMG 栅栈", domain: "advanced_dev", x: 465, y: 155, summary: "高 k 介质 HfO2 配合金属栅增加物理厚度并压制量子隧穿漏电。", specs: ["HfO2", "45nm 引入"], question: "HKMG 技术解决了超薄二氧化硅的什么问题？" },
  { id: "finfet", label: "FinFET", domain: "advanced_dev", x: 465, y: 245, summary: "栅极三面包围竖直硅鳍，大幅压制短沟道漏电效应。", specs: ["3D 三面环栅", "16/14nm"], question: "FinFET 相比平面栅有哪些优势？" },
  { id: "gaa", label: "GAA 纳米片", domain: "advanced_dev", x: 590, y: 195, summary: "栅极 360° 全包围水平堆叠硅纳米片，配合背面供电突破 2 nm。", specs: ["360° 环绕", "2nm"], question: "GAA 纳米片结构为什么能在 2 nm 节点取代 FinFET？" },
  { id: "bspdn", label: "背面供电 BSPDN", domain: "advanced_dev", x: 590, y: 95, summary: "将粗大电源轨迁移至晶圆背面，缓解正面信号拥塞与 IR Drop。", specs: ["低 IR Drop", "高布线密度"], question: "背面供电网络 BSPDN 的核心价值是什么？" },

  // 02 CMOS Process
  { id: "litho", label: "光刻工艺", domain: "process", x: 745, y: 65, summary: "五步流程：涂胶→前烘→曝光→显影→坚膜；DUV 193nm / EUV 13.5nm。", specs: ["DUV 193nm", "EUV 13.5nm"], question: "标准光刻工艺的五个步骤是什么？" },
  { id: "etch", label: "干法刻蚀 RIE", domain: "process", x: 880, y: 65, summary: "等离子体离子轰击实现各向异性陡直侧壁。", specs: ["各向异性", "陡直侧壁"], question: "干法刻蚀和湿法刻蚀在各向异性方面有什么区别？" },
  { id: "implant", label: "离子注入", domain: "process", x: 745, y: 155, summary: "精确控制掺杂剂量与结深，但会产生晶格损伤。", specs: ["精准掺杂", "晶格损伤"], question: "离子注入为什么会引入晶格损伤？" },
  { id: "rta", label: "快速热退火 RTA", domain: "process", x: 880, y: 155, summary: "短时高温修复晶格损伤、激活杂质并抑制横向热扩散。", specs: ["激活 > 90%", "抑扩散"], question: "离子注入后为什么必须进行快速热退火 RTA？" },
  { id: "cvd", label: "薄膜沉积", domain: "process", x: 745, y: 245, summary: "热氧化、CVD 与 PVD 构建绝缘及金属互连薄膜。", specs: ["CVD / PVD", "热氧化"], question: "CMOS 制造中薄膜沉积有哪些主要方式？" },
  { id: "cmp", label: "CMP 平坦化", domain: "process", x: 880, y: 245, summary: "大马士革铜互连中去除多余铜层实现全局平坦化。", specs: ["全局平坦化", "铜互连"], question: "CMP 在铜互连中起什么作用？" },

  // 03 Packaging & Test
  { id: "cp", label: "CP 晶圆测试", domain: "packaging", x: 1030, y: 80, summary: "封装前用探针台和探针卡测裸片生成 Wafer Map。", specs: ["封装前", "Wafer Map"], question: "CP 晶圆测试在什么阶段进行？" },
  { id: "flipchip", label: "倒装焊 Flip Chip", domain: "packaging", x: 1150, y: 145, summary: "微凸点直接互连基板，路径短寄生参数低、散热优。", specs: ["微凸点", "低寄生"], question: "相比引线键合，倒装焊有什么优势？" },
  { id: "tsv", label: "TSV 硅通孔", domain: "packaging", x: 1030, y: 210, summary: "贯穿硅片实现 2.5D/3D 垂直高密度短距互连。", specs: ["3D 堆叠", "硅中介层"], question: "先进封装中硅通孔 TSV 的作用是什么？" },
  { id: "ft", label: "FT 成品测试", domain: "packaging", x: 1150, y: 265, summary: "封装后用 ATE + 分选机多温全测并分档 Binning。", specs: ["封装后", "ATE/Handler"], question: "FT 成品测试和 CP 测试有什么区别？" },

  // 04 Opto & CIS
  { id: "pd", label: "光电二极管", domain: "opto", x: 90, y: 315, summary: "基于内光电效应将入射光子转为光电流。", specs: ["内光电效应", "响应度"], question: "光电二极管是如何将光信号转换为电信号的？" },
  { id: "cis", label: "CIS 图像传感器", domain: "opto", x: 205, y: 380, summary: "集成光电二极管阵列与 CMOS 读出电路。", specs: ["低功耗", "高集成"], question: "CIS 的核心结构和指标有哪些？" },
  { id: "cds", label: "相关双采样 CDS", domain: "opto", x: 90, y: 465, summary: "采样复位电平与信号电平做差消除 kTC 复位噪声与 FPN。", specs: ["消 kTC", "消 FPN"], question: "相关双采样 CDS 解决了什么噪声问题？" },
  { id: "bsi", label: "背照式 BSI", domain: "opto", x: 225, y: 485, summary: "背面入光避开金属走线遮挡，显著提升量子效率 QE。", specs: ["高 QE", "弱光信噪比"], question: "背照式 BSI 相比前照式有什么优势？" },

  // 05 Intro & Circuits
  { id: "moore", label: "摩尔定律", domain: "circuits", x: 365, y: 355, summary: "晶体管密度随工艺微缩指数级提升的经验规律。", specs: ["微缩红利", "密度翻倍"], question: "摩尔定律的核心内容是什么？" },
  { id: "digital", label: "数字逻辑电路", domain: "circuits", x: 475, y: 355, summary: "组合逻辑门 + 触发器/寄存器构成的时序逻辑。", specs: ["组合/时序", "0/1 离散"], question: "组合逻辑和时序逻辑有什么区别？" },
  { id: "adc", label: "ADC / DAC", domain: "circuits", x: 365, y: 455, summary: "连接模拟连续信号与数字系统的混合信号桥梁。", specs: ["采样量化", "混合信号"], question: "ADC 和 DAC 分别完成什么转换？" },

  // 07 Verilog HDL
  { id: "rtl", label: "可综合 RTL", domain: "verilog", x: 595, y: 345, summary: "assign 与 always 描述硬件并发结构，避免意外生成 Latch。", specs: ["wire/reg", "防 Latch"], question: "Verilog 中 always @(*) 漏写分支会综合出什么？" },
  { id: "nb_assign", label: "阻塞 vs 非阻塞", domain: "verilog", x: 715, y: 345, summary: "组合逻辑用 =，时序逻辑用 <= 以保证并行采样避免竞争冒险。", specs: ["组合 =", "时序 <="], question: "Verilog 阻塞赋值和非阻塞赋值有什么区别？" },
  { id: "fsm", label: "FSM 状态机", domain: "verilog", x: 655, y: 430, summary: "Moore 输出仅依赖现态，Mealy 同时依赖输入，推荐三段式写法。", specs: ["Moore/Mealy", "三段式"], question: "Moore 和 Mealy 状态机有什么区别？" },
  { id: "cdc", label: "跨时钟域 CDC", domain: "verilog", x: 785, y: 430, summary: "单比特打两拍 2-FF 同步，多比特用格雷码 + 异步 FIFO 防亚稳态。", specs: ["2-FF", "格雷码/FIFO"], question: "单比特和多比特 CDC 分别如何防止亚稳态？" },

  // 08 Analog IC
  { id: "opamp", label: "运算放大器", domain: "analog_ic", x: 90, y: 585, summary: "深度负反馈下满足虚短 (V+≈V-) 与虚断 (I≈0) 黄金法则。", specs: ["虚短/虚断", "GBW / PM"], question: "理想运放的虚短和虚断法则是什么？" },
  { id: "pm", label: "相位裕度 PM", domain: "analog_ic", x: 225, y: 585, summary: "保障负反馈环路稳定的关键指标，工程通常要求 PM ≥ 60°。", specs: ["PM ≥ 60°", "防振铃"], question: "运放设计中相位裕度为什么通常要求 ≥ 60°？" },
  { id: "cmirror", label: "电流镜", domain: "analog_ic", x: 140, y: 685, summary: "按宽长比 W/L 复制基准电流，Cascode 结构提高输出阻抗。", specs: ["W/L 匹配", "Cascode"], question: "电流镜和 Cascode 结构的作用是什么？" },
  { id: "bandgap", label: "带隙基准", domain: "analog_ic", x: 280, y: 685, summary: "CTAT (-2mV/K) 与 PTAT 加权求和产生 ~1.25V 零温漂基准。", specs: ["~1.25 V", "CTAT+PTAT"], question: "带隙基准源如何得到零温度系数电压？" },

  // 09 Backend EDA
  { id: "synth", label: "逻辑综合", domain: "backend_eda", x: 465, y: 555, summary: "将 RTL 结合工艺库与 SDC 约束转化为门级网表。", specs: ["SDC 约束", "Netlist"], question: "数字芯片逻辑综合的输入和输出是什么？" },
  { id: "cts", label: "时钟树综合 CTS", domain: "backend_eda", x: 605, y: 555, summary: "平衡时钟分发缓冲树以最小化 Clock Skew。", specs: ["低 Skew", "Buffer 树"], question: "时钟树综合 CTS 的核心目标是什么？" },
  { id: "sta", label: "静态时序 STA", domain: "backend_eda", x: 525, y: 655, summary: "校验 Setup (降频/流水线修) 与 Hold (加 Delay Buffer 修)。", specs: ["Setup/Hold", "PVT 角"], question: "STA 中 Setup 和 Hold 违例分别怎么修复？" },
  { id: "drc", label: "DRC 规则检查", domain: "backend_eda", x: 675, y: 655, summary: "核查最小线宽、间距、孔包围与天线效应等可制造约束。", specs: ["线宽/间距", "Sign-off"], question: "DRC 设计规则检查包含哪些核心规则？" },
  { id: "lvs", label: "LVS 一致性", domain: "backend_eda", x: 805, y: 655, summary: "对比提取出的版图网表与原理图网表是否完全一致。", specs: ["防短路/开路", "PEX"], question: "DRC、LVS 和 PEX 分别检查什么？" },

  // 10 Memory
  { id: "sram", label: "6T SRAM", domain: "memory", x: 960, y: 395, summary: "交叉反相器双稳态锁存，无需刷新，纳秒级片上 Cache。", specs: ["6T", "RSNM"], question: "6T SRAM 为什么无需刷新且速度最快？" },
  { id: "dram", label: "1T1C DRAM", domain: "memory", x: 1090, y: 395, summary: "单管一电容面积小密度高，需每 64ms 刷新，破坏性读出。", specs: ["64ms 刷新", "灵敏放大器"], question: "DRAM 为什么需要定期刷新且存在破坏性读出？" },
  { id: "hbm", label: "HBM 高带宽内存", domain: "memory", x: 1125, y: 505, summary: "TSV 垂直堆叠 DRAM 裸片并通过硅中介层紧耦合 GPU/AI 芯片。", specs: ["TSV 堆叠", "AI 算力"], question: "HBM 高带宽内存如何突破存储带宽墙？" },
  { id: "nor_flash", label: "NOR Flash", domain: "memory", x: 965, y: 535, summary: "支持随机字节访问与片上执行 XIP，适合固件存储。", specs: ["随机读", "XIP"], question: "NOR Flash 和 NAND Flash 有什么区别？" },
  { id: "nand_flash", label: "3D NAND Flash", domain: "memory", x: 1045, y: 655, summary: "FN 隧穿编程擦除，200+ 层垂直堆叠支撑超高密度 SSD。", specs: ["FN 隧穿", "200+ 层"], question: "为什么现代 NAND Flash 转向 3D 堆叠架构？" },
];

export const GRAPH_EDGES: GraphEdge[] = [
  { from: "si", to: "doping", label: "杂质调控" },
  { from: "doping", to: "pn", label: "P/N 结" },
  { from: "si", to: "pn", label: "衬底" },
  { from: "pn", to: "mosfet", label: "源漏结" },
  { from: "mosfet", to: "cmos_inv", label: "互补串联" },
  { from: "mosfet", to: "sce", label: "微缩引发" },
  { from: "sce", to: "hkmg", label: "隧穿对策" },
  { from: "hkmg", to: "finfet", label: "3D 升级" },
  { from: "finfet", to: "gaa", label: "全环绕演进" },
  { from: "gaa", to: "bspdn", label: "背面供电" },
  { from: "doping", to: "implant", label: "工艺实现" },
  { from: "litho", to: "etch", label: "图形转移" },
  { from: "etch", to: "implant", label: "窗口开孔" },
  { from: "implant", to: "rta", label: "退火激活" },
  { from: "rta", to: "mosfet", label: "形成源漏" },
  { from: "cvd", to: "cmp", label: "铜互连抛光" },
  { from: "cmp", to: "litho", label: "平坦化重刻" },
  { from: "gaa", to: "litho", label: "EUV 驱动" },
  { from: "cmp", to: "cp", label: "前道完工" },
  { from: "cp", to: "flipchip", label: "筛选良片" },
  { from: "flipchip", to: "tsv", label: "高密互连" },
  { from: "flipchip", to: "ft", label: "封装后测" },
  { from: "tsv", to: "hbm", label: "垂直堆叠" },
  { from: "tsv", to: "ft", label: "系统测试" },
  { from: "pn", to: "pd", label: "内光电效应" },
  { from: "pd", to: "cis", label: "像素阵列" },
  { from: "cmos_inv", to: "cis", label: "读出电路" },
  { from: "cis", to: "cds", label: "降噪读出" },
  { from: "cis", to: "bsi", label: "QE 提升" },
  { from: "cmos_inv", to: "digital", label: "标准门" },
  { from: "moore", to: "sce", label: "尺寸微缩" },
  { from: "moore", to: "digital", label: "高集成" },
  { from: "digital", to: "rtl", label: "硬件建模" },
  { from: "rtl", to: "nb_assign", label: "赋值规范" },
  { from: "nb_assign", to: "fsm", label: "三段式" },
  { from: "fsm", to: "cdc", label: "多时钟交互" },
  { from: "rtl", to: "synth", label: "综合输入" },
  { from: "synth", to: "cts", label: "物理实现" },
  { from: "cts", to: "sta", label: "时序分析" },
  { from: "sta", to: "drc", label: "规则签核" },
  { from: "drc", to: "lvs", label: "一致性验证" },
  { from: "lvs", to: "litho", label: "GDSII 流片" },
  { from: "adc", to: "cds", label: "像素量化" },
  { from: "opamp", to: "adc", label: "信号调理" },
  { from: "opamp", to: "pm", label: "环路稳定" },
  { from: "cmirror", to: "opamp", label: "偏置电流" },
  { from: "cmirror", to: "bandgap", label: "加权求和" },
  { from: "pn", to: "bandgap", label: "VBE 负温漂" },
  { from: "cmos_inv", to: "sram", label: "双稳态锁存" },
  { from: "sram", to: "dram", label: "存储层级" },
  { from: "dram", to: "hbm", label: "高带宽" },
  { from: "mosfet", to: "nor_flash", label: "浮栅器件" },
  { from: "nor_flash", to: "nand_flash", label: "高密演进" },
];
