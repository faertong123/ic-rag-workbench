export type DomainId =
  | "physics"
  | "process"
  | "packaging"
  | "opto"
  | "circuits";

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
  { id: "process", label: "CMOS 工艺", color: "#38bdf8", doc: "02_CMOS集成电路制造工艺流程.md" },
  { id: "packaging", label: "封装测试", color: "#34d399", doc: "03_集成电路封装与测试技术.md" },
  { id: "opto", label: "光电 × CIS", color: "#c084fc", doc: "04_半导体光电器件与CMOS图像传感器.md" },
  { id: "circuits", label: "导论与电路", color: "#fbbf24", doc: "05_集成电路导论与数字模拟电路基础.md" },
];

export const GRAPH_NODES: GraphNode[] = [
  // Physics cluster (left-top)
  {
    id: "si",
    label: "本征硅 (Si)",
    domain: "physics",
    x: 110,
    y: 120,
    summary: "室温 300K 下禁带宽度约 1.12 eV，热激发产生的自由电子与空穴浓度相等。",
    specs: ["Eg ≈ 1.12 eV", "Ge ≈ 0.67 eV", "4 价共价键"],
    question: "室温下本征硅的禁带宽度是多少？与锗相比有什么差异？",
  },
  {
    id: "doping",
    label: "N/P 型掺杂",
    domain: "physics",
    x: 215,
    y: 78,
    summary: "掺五价元素 (P/As/Sb) 形成 N 型电子型半导体；掺三价元素 (B/Ga/In) 形成 P 型空穴型半导体。",
    specs: ["五价 → N 型多子电子", "三价 → P 型多子空穴"],
    question: "N 型半导体和 P 型半导体分别掺入几价元素？多子和少子各是什么？",
  },
  {
    id: "pn",
    label: "PN 结",
    domain: "physics",
    x: 230,
    y: 175,
    summary: "扩散形成耗尽层与内建电场，具有单向导电性；硅管正向导通压降约 0.7 V。",
    specs: ["耗尽层 / 内建电场", "正偏导通 ≈ 0.7 V"],
    question: "PN 结是如何形成耗尽层和内建电场的？正偏和反偏有何区别？",
  },
  {
    id: "mosfet",
    label: "MOSFET",
    domain: "physics",
    x: 345,
    y: 150,
    summary: "栅源电压 Vgs 超过阈值 Vth 后在衬底表面形成导电反型层，直流输入阻抗极高。",
    specs: ["G / S / D / B 四端", "高 k 栅介质 HfO₂"],
    question: "简述 NMOS 的导通原理与阈值电压 Vth 的作用。",
  },
  {
    id: "cmos_inv",
    label: "CMOS 反相器",
    domain: "physics",
    x: 365,
    y: 255,
    summary: "PMOS 与 NMOS 互补串联，任意稳态总有一管截止，电源到地无直流通路，静态功耗极低。",
    specs: ["极低静态功耗", "上拉 PMOS / 下拉 NMOS"],
    question: "为什么 CMOS 互补反相器具有极低的静态功耗？",
  },

  // Process cluster (center-top / mid)
  {
    id: "litho",
    label: "光刻工艺",
    domain: "process",
    x: 525,
    y: 85,
    summary: "标准五步：涂胶 → 前烘 → 曝光 → 显影 → 坚膜；DUV 浸没式 193 nm，EUV 13.5 nm。",
    specs: ["DUV 193 nm", "EUV 13.5 nm", "五步标准流程"],
    question: "标准光刻工艺的五个步骤顺序是什么？DUV 和 EUV 波长分别是多少？",
  },
  {
    id: "etch",
    label: "干法刻蚀 RIE",
    domain: "process",
    x: 655,
    y: 85,
    summary: "等离子体化学反应 + 离子轰击实现高度各向异性、陡直侧壁，克服湿法刻蚀横向钻蚀。",
    specs: ["各向异性", "陡直侧壁", "高保真度"],
    question: "干法刻蚀（RIE）和湿法刻蚀在各向异性方面有什么区别？",
  },
  {
    id: "implant",
    label: "离子注入",
    domain: "process",
    x: 530,
    y: 195,
    summary: "将掺杂离子加速注入硅片精确控制浓度与结深，但会引入晶格损伤。",
    specs: ["精准掺杂", "需退火修复"],
    question: "离子注入工艺为什么会引入晶格损伤？如何解决？",
  },
  {
    id: "rta",
    label: "快速热退火 RTA",
    domain: "process",
    x: 660,
    y: 195,
    summary: "短时高温修复硅晶格损伤并电激活掺杂杂质，同时抑制杂质过度热扩散。",
    specs: ["修复晶格", "电激活", "抑扩散"],
    question: "离子注入之后为什么必须进行快速热退火（RTA）？",
  },
  {
    id: "cvd",
    label: "薄膜沉积",
    domain: "process",
    x: 535,
    y: 295,
    summary: "包含热氧化、CVD（化学气相沉积）和 PVD（物理气相沉积），构建绝缘与金属薄膜。",
    specs: ["CVD / PVD", "热氧化 SiO₂"],
    question: "CMOS 制造流程中薄膜沉积有哪些主要方式？",
  },
  {
    id: "cmp",
    label: "CMP 平坦化",
    domain: "process",
    x: 665,
    y: 295,
    summary: "化学机械抛光在 BEOL 大马士革铜互连中去除多余铜层，实现晶圆表面全局平坦化。",
    specs: ["全局平坦化", "大马士革铜互连"],
    question: "CMP 化学机械抛光在铜互连中起什么作用？",
  },

  // Packaging & Testing cluster (right)
  {
    id: "cp",
    label: "CP 晶圆测试",
    domain: "packaging",
    x: 840,
    y: 105,
    summary: "切割封装前用探针台与探针卡接触裸芯片焊盘，生成 Wafer Map 提前剔除坏片。",
    specs: ["封装前", "探针卡 / Wafer Map"],
    question: "CP 晶圆测试在什么阶段进行？使用什么核心设备？",
  },
  {
    id: "flipchip",
    label: "倒装焊 Flip Chip",
    domain: "packaging",
    x: 860,
    y: 215,
    summary: "芯片有源面朝下通过微凸点直连基板，互连路径短、寄生参数低、I/O 密度高且散热更优。",
    specs: ["微凸点 Bump", "低寄生电感", "面阵列 I/O"],
    question: "相比引线键合，倒装焊（Flip Chip）有哪些主要优势？",
  },
  {
    id: "advpkg",
    label: "2.5D/3D 先进封装",
    domain: "packaging",
    x: 915,
    y: 315,
    summary: "借助 TSV 硅通孔、硅中介层与系统级封装 (SiP) 提升异构集成密度与带宽。",
    specs: ["TSV 硅通孔", "硅中介层", "SiP"],
    question: "先进封装中的硅通孔（TSV）和硅中介层有什么作用？",
  },
  {
    id: "ft",
    label: "FT 成品测试",
    domain: "packaging",
    x: 825,
    y: 395,
    summary: "封装完成后通过 ATE 与分选机多温全测功能与参数，并按性能分档（Binning）。",
    specs: ["封装后", "ATE + 分选机", "Binning 分档"],
    question: "FT 成品测试和 CP 晶圆测试有什么区别？",
  },

  // Optoelectronics & CIS cluster (left-bottom)
  {
    id: "pd",
    label: "光电二极管",
    domain: "opto",
    x: 130,
    y: 345,
    summary: "利用内光电效应将入射光子转换为光电流，是 CMOS 图像传感器与光通信接收的核心。",
    specs: ["内光电效应", "暗电流 / 响应度"],
    question: "光电二极管是如何将光信号转换为电信号的？",
  },
  {
    id: "cis",
    label: "CMOS 图像传感器",
    domain: "opto",
    x: 245,
    y: 425,
    summary: "将光电二极管阵列与读出电路集成在单颗 CMOS 芯片上，低功耗高集成度。",
    specs: ["CIS 阵列", "低功耗", "量子效率 QE"],
    question: "CMOS 图像传感器（CIS）的核心结构和关键指标有哪些？",
  },
  {
    id: "cds",
    label: "相关双采样 CDS",
    domain: "opto",
    x: 120,
    y: 475,
    summary: "分别采样复位电平与光信号电平做差，消除复位噪声 (kTC 噪声) 与固定模式噪声 (FPN)。",
    specs: ["消除 kTC 噪声", "消除 FPN"],
    question: "相关双采样（CDS）是如何消除 CIS 复位噪声和固定模式噪声的？",
  },
  {
    id: "bsi",
    label: "背照式 BSI",
    domain: "opto",
    x: 340,
    y: 495,
    summary: "光线从硅片背面直入光电二极管，避开金属互连遮挡，显著提升量子效率与弱光信噪比。",
    specs: ["避开金属遮挡", "高 QE", "强弱光信噪比"],
    question: "背照式（BSI）工艺相比前照式（FSI）解决了什么问题？",
  },

  // Circuits & Intro cluster (center-bottom)
  {
    id: "moore",
    label: "摩尔定律",
    domain: "circuits",
    x: 505,
    y: 425,
    summary: "描述集成电路上可容纳晶体管数量随工艺微缩指数级增长的行业经验规律。",
    specs: ["工艺微缩", "晶体管密度"],
    question: "集成电路导论中提到的摩尔定律核心内容是什么？",
  },
  {
    id: "digital",
    label: "数字逻辑电路",
    domain: "circuits",
    x: 615,
    y: 425,
    summary: "由逻辑门组成组合逻辑与触发器/寄存器/计数器构成时序逻辑，处理离散 0/1 信号。",
    specs: ["组合逻辑", "时序逻辑", "触发器 / 寄存器"],
    question: "数字电路中的组合逻辑和时序逻辑有什么区别？",
  },
  {
    id: "analog",
    label: "模拟与混合信号",
    domain: "circuits",
    x: 540,
    y: 515,
    summary: "运放处理连续模拟信号，ADC/DAC 完成模拟世界与数字系统之间的桥梁转换。",
    specs: ["运算放大器", "ADC / DAC"],
    question: "模拟电路与混合信号电路中 ADC 和 DAC 的作用是什么？",
  },
  {
    id: "eda",
    label: "EDA 与流片",
    domain: "circuits",
    x: 700,
    y: 505,
    summary: "从 RTL 经逻辑综合生成门级网表、布局布线、静态时序分析与物理验证后交付晶圆代工流片。",
    specs: ["逻辑综合", "布局布线", "静态时序分析"],
    question: "数字芯片设计从逻辑综合到流片需要经过哪些主要流程？",
  },
];

export const GRAPH_EDGES: GraphEdge[] = [
  { from: "si", to: "doping", label: "杂质调控" },
  { from: "doping", to: "pn", label: "P/N 结合" },
  { from: "si", to: "pn", label: "基底材料" },
  { from: "pn", to: "mosfet", label: "源漏结" },
  { from: "doping", to: "implant", label: "工艺实现" },
  { from: "mosfet", to: "cmos_inv", label: "互补串联" },
  { from: "cmos_inv", to: "digital", label: "基本门单元" },
  { from: "litho", to: "etch", label: "图形转移" },
  { from: "etch", to: "implant", label: "窗口掺杂" },
  { from: "implant", to: "rta", label: "退火激活" },
  { from: "rta", to: "mosfet", label: "形成源漏" },
  { from: "cvd", to: "cmp", label: "铜互连抛光" },
  { from: "cmp", to: "litho", label: "平坦化重刻" },
  { from: "litho", to: "moore", label: "微缩驱动" },
  { from: "cmp", to: "cp", label: "前道完工" },
  { from: "cp", to: "flipchip", label: "挑出良片" },
  { from: "flipchip", to: "advpkg", label: "高密互连" },
  { from: "flipchip", to: "ft", label: "封装后测试" },
  { from: "advpkg", to: "ft", label: "系统验证" },
  { from: "pn", to: "pd", label: "内光电效应" },
  { from: "pd", to: "cis", label: "像素阵列" },
  { from: "cmos_inv", to: "cis", label: "读出电路" },
  { from: "cis", to: "cds", label: "降噪读出" },
  { from: "cis", to: "bsi", label: "量子效率提升" },
  { from: "bsi", to: "cvd", label: "背面减薄工艺" },
  { from: "moore", to: "digital", label: "高集成计算" },
  { from: "digital", to: "eda", label: "综合与验证" },
  { from: "analog", to: "cds", label: "信号调理" },
  { from: "analog", to: "eda", label: "混合信号仿真" },
  { from: "eda", to: "litho", label: "掩膜版流片" },
  { from: "eda", to: "cp", label: "测试向量" },
];
