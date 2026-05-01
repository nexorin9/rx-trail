// === 国谈药目录条目 ===
export interface DrugEntry {
  /** 药品医保编码（国谈药统一编码） */
  drugCode: string;
  /** 药品通用名称 */
  drugName: string;
  /** 规格（如 "10mg/粒"） */
  specification: string;
  /** 剂型（如 "注射剂"、"胶囊"、"片剂"等） */
  dosageForm: string;
  /** 是否标注双通道 */
  dualChannel: boolean;
  /** 目录版本号（如 "2025-01"） */
  catalogVersion: string;
  /** 医保类别（如 "乙类"、"丙类"、"国谈药"） */
  medicalInsuranceCategory: string;
  /** 目录生效日期 */
  effectiveDate: string;
  /** 目录失效日期（null 表示长期有效） */
  expiryDate: string | null;
}

// === 药房库存台账 ===
export interface InventoryRecord {
  /** 药品编码 */
  drugCode: string;
  /** 药品名称 */
  drugName: string;
  /** 当前库存量（最小包装单位） */
  stockQuantity: number;
  /** 批次号 */
  batchNumber: string;
  /** 有效期（YYYY-MM-DD） */
  expirationDate: string;
  /** 采购入库日期 */
  purchaseDate: string;
  /** 在途采购数量（尚未入库） */
  inTransitQuantity: number;
  /** 预计到货日期（在途时有效） */
  expectedArrivalDate: string | null;
  /** 库存状态（正常在库 / 缺货 / 在途未到） */
  stockStatus: 'normal' | 'out-of-stock' | 'in-transit';
}

// === 处方明细 ===
export interface PrescriptionRecord {
  /** 处方编号 */
  prescriptionId: string;
  /** 药品编码 */
  drugCode: string;
  /** 患者ID */
  patientId: string;
  /** 开方科室 */
  department: string;
  /** 开方医生 */
  doctor: string;
  /** 开方日期时间 */
  prescriptionDate: string;
  /** 处方类型（院内 / 外配） */
  prescriptionType: 'in-hospital' | 'external';
  /** 处方数量 */
  quantity: number;
  /** 处方状态 */
  status: 'active' | 'dispensed' | 'cancelled' | 'expired';
}

// === 发药记录 ===
export interface DispenseRecord {
  /** 关联处方编号 */
  prescriptionId: string;
  /** 发药日期时间 */
  dispenseDate: string;
  /** 发药药房 */
  pharmacy: string;
  /** 发药人 */
  dispenser: string;
  /** 取药状态 */
  pickupStatus: 'picked-up' | 'pending' | 'not-picked';
  /** 取药日期时间（null 表示未取药） */
  pickupDate: string | null;
}

// === 断点检测结果 ===
export type BreakpointType =
  | 'directory-missing'      // 目录中不存在
  | 'directory-expired'      // 目录已过期
  | 'not-dual-channel'       // 未标注双通道
  | 'catalog-version-mismatch' // 目录版本不匹配
  | 'out-of-stock'           // 库存不足
  | 'expiry-imminent'        // 有效期临近
  | 'in-transit-delayed'     // 在途延迟
  | 'no-prescription'        // 无处方记录
  | 'prescription-declining' // 处方量下降
  | 'prescription-only-external' // 仅外配
  | 'dispense-delayed'       // 发药延迟
  | 'not-picked-up'          // 未取药
  | 'partial-dispense'       // 部分发药
  | 'chain-break';           // 复合断点

export type Severity = 'critical' | 'major' | 'minor' | 'info';

export interface BreakpointResult {
  /** 断点所在环节 */
  stage: 'directory' | 'inventory' | 'prescription' | 'dispense';
  /** 断点类型 */
  breakpointType: BreakpointType;
  /** 严重性 */
  severity: Severity;
  /** 断点描述 */
  description: string;
  /** 责任科室 */
  responsibleDepartment: string;
  /** 建议动作 */
  suggestedAction: string;
}

// === 各步骤检测结果 ===
export interface DirectoryCheckResult {
  stage: 'directory';
  drugCode: string;
  drugName: string;
  /** 是否在目录中 */
  inDirectory: boolean;
  /** 是否标注双通道 */
  dualChannel: boolean;
  /** 目录版本 */
  catalogVersion: string;
  /** 目录是否有效 */
  validCatalog: boolean;
  /** 发现的断点列表 */
  breakpoints: BreakpointResult[];
}

export interface InventoryCheckResult {
  stage: 'inventory';
  drugCode: string;
  /** 可用库存量 */
  availableStock: number;
  /** 库存状态 */
  stockStatus: 'normal' | 'out-of-stock' | 'in-transit';
  /** 效期状态 */
  expiryStatus: 'normal' | 'imminent' | 'expired';
  /** 预计补货时间（天） */
  estimatedRestockDays: number | null;
  /** 发现的断点列表 */
  breakpoints: BreakpointResult[];
}

export interface PrescriptionCheckResult {
  stage: 'prescription';
  drugCode: string;
  /** 近30天处方量 */
  monthlyPrescriptionCount: number;
  /** 开方科室列表 */
  prescribingDepartments: string[];
  /** 是否存在外配处方 */
  hasExternalPrescription: boolean;
  /** 处方量趋势（up / down / stable / none） */
  trend: 'up' | 'down' | 'stable' | 'none';
  /** 发现的断点列表 */
  breakpoints: BreakpointResult[];
}

export interface DispenseCheckResult {
  stage: 'dispense';
  /** 需发药处方数 */
  totalPrescriptions: number;
  /** 已完全闭环处方数 */
  completedDispenseCount: number;
  /** 闭环完成率 */
  completionRate: number;
  /** 未取药处方ID列表 */
  pendingPickupIds: string[];
  /** 平均发药延迟（小时） */
  avgDispenseDelayHours: number | null;
  /** 发现的断点列表 */
  breakpoints: BreakpointResult[];
}

// === 链式串联 ===
export type ChainStep =
  | DirectoryCheckResult
  | InventoryCheckResult
  | PrescriptionCheckResult
  | DispenseCheckResult;

export interface ChainResult {
  drugCode: string;
  /** 各步骤检测结果 */
  steps: ChainStep[];
  /** 所有断点汇总 */
  allBreakpoints: BreakpointResult[];
  /** 严重性分布统计 */
  severityCounts: Record<Severity, number>;
  /** 执行耗时（毫秒） */
  durationMs: number;
}

// === 断点汇总 ===
export interface BreakpointSummary {
  totalBreakpoints: number;
  bySeverity: Record<Severity, number>;
  byDepartment: Record<string, number>;
  byStage: Record<string, number>;
  priorityBreakpoints: BreakpointResult[];
  recommendedActions: string[];
}

// === 责任科室映射 ===
export interface ResponsibilityItem {
  department: string;
  breakpoints: BreakpointResult[];
  suggestedActions: string[];
}

export interface ResponsibilityMap {
  items: ResponsibilityItem[];
}
