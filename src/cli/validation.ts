import { DrugEntry, InventoryRecord, PrescriptionRecord, DispenseRecord } from '../types/index.js';

// ============================================================
// 药品编码验证
// ============================================================

/** 药品编码格式：GTY + 3位类别 + 3位序号，共9位大写字母数字 */
const DRUG_CODE_PATTERN = /^GTY\d{6}$/;

export interface DrugCodeValidationResult {
  valid: boolean;
  error?: string;
  suggestion?: string;
}

/**
 * 验证药品编码格式
 * 规则：9位，GTY开头+6位数字（3位类别+3位序号）
 * 如 GTY001001（肿瘤-帕博利珠单抗）
 */
export function validateDrugCode(code: string): DrugCodeValidationResult {
  if (!code || typeof code !== 'string' || !code.trim()) {
    return {
      valid: false,
      error: '药品编码不能为空',
      suggestion: '请输入9位药品编码，格式：GTY + 3位类别 + 3位序号，例如 GTY001001',
    };
  }

  const trimmed = code.trim();

  if (trimmed.length !== 9) {
    return {
      valid: false,
      error: `药品编码长度不正确（期望9位，实际${trimmed.length}位）`,
      suggestion: trimmed.length > 9
        ? '药品编码长度超过9位，请检查是否包含了多余字符'
        : '药品编码长度不足9位，格式：GTY + 3位类别 + 3位序号（例如 GTY001001）',
    };
  }

  if (!DRUG_CODE_PATTERN.test(trimmed)) {
    if (!trimmed.startsWith('GTY')) {
      return {
        valid: false,
        error: '药品编码必须以 GTY 开头',
        suggestion: '国谈药统一编码以 GTY 开头，例如 GTY001001',
      };
    }
    const rest = trimmed.slice(3);
    if (!/^\d+$/.test(rest)) {
      const nonDigit = rest.match(/[^\d]/);
      return {
        valid: false,
        error: `药品编码包含非法字符"${nonDigit?.[0] || '?'}"（仅允许数字）`,
        suggestion: 'GTY 后的6位必须是数字，例如 GTY001001',
      };
    }
    return {
      valid: false,
      error: '药品编码格式不正确',
      suggestion: '格式要求：GTY + 3位类别 + 3位序号，例如 GTY001001',
    };
  }

  return { valid: true };
}

// ============================================================
// 场景ID验证
// ============================================================

/** 支持的预设场景列表 */
export const VALID_SCENARIOS = [
  'mixed',
  'all-active',
  'all-empty',
  'all-in-hospital',
  'directory-missing',
  'out-of-stock',
  'no-prescription',
  'not-picked-up',
  'chain-break',
] as const;

export type ScenarioId = typeof VALID_SCENARIOS[number];

export interface ScenarioValidationResult {
  valid: boolean;
  error?: string;
  suggestion?: string;
}

/**
 * 验证场景ID是否合法
 */
export function validateScenario(scenario: string): ScenarioValidationResult {
  if (!scenario || typeof scenario !== 'string') {
    return {
      valid: false,
      error: '场景ID不能为空',
      suggestion: `可选场景：${VALID_SCENARIOS.join('、')}`,
    };
  }

  const trimmed = scenario.trim().toLowerCase();

  if (!(VALID_SCENARIOS as readonly string[]).includes(trimmed)) {
    return {
      valid: false,
      error: `未知场景ID"${scenario}"`,
      suggestion: `可选场景：${VALID_SCENARIOS.join('、')}（默认 mixed）`,
    };
  }

  return { valid: true };
}

// ============================================================
// 输出格式验证
// ============================================================

export const VALID_OUTPUT_FORMATS = ['md', 'json', 'txt'] as const;
export type OutputFormat = typeof VALID_OUTPUT_FORMATS[number];

export interface OutputFormatValidationResult {
  valid: boolean;
  normalizedFormat?: OutputFormat;
  error?: string;
  suggestion?: string;
}

/**
 * 验证输出格式参数
 * 支持不区分大小写的匹配（如 JSON → json）
 */
export function validateOutputFormat(format: string): OutputFormatValidationResult {
  if (!format || typeof format !== 'string') {
    return {
      valid: false,
      error: '输出格式不能为空',
      suggestion: `可选格式：${VALID_OUTPUT_FORMATS.join('、')}（默认 txt）`,
    };
  }

  const lower = format.trim().toLowerCase();

  if (!(VALID_OUTPUT_FORMATS as readonly string[]).includes(lower)) {
    const fuzzy = (VALID_OUTPUT_FORMATS as readonly string[]).find(
      (f) => f.startsWith(lower) || lower.startsWith(f),
    );
    return {
      valid: false,
      error: `不支持的输出格式"${format}"`,
      suggestion: fuzzy
        ? `您是否想要"${fuzzy}"？可选格式：${VALID_OUTPUT_FORMATS.join('、')}（默认 txt）`
        : `可选格式：${VALID_OUTPUT_FORMATS.join('、')}（默认 txt）`,
    };
  }

  return { valid: true, normalizedFormat: lower as OutputFormat };
}

// ============================================================
// 数据完整性验证
// ============================================================

export interface DataValidationResult {
  valid: boolean;
  warnings: string[];
  errors: string[];
}

/**
 * 验证数据源完整性
 * 检查目录、库存、处方、发药数据是否为空或存在异常
 */
export function validateDataSources(
  directory: DrugEntry[],
  inventory: InventoryRecord[],
  prescriptions: PrescriptionRecord[],
  dispenses: DispenseRecord[],
): DataValidationResult {
  const warnings: string[] = [];
  const errors: string[] = [];

  // 目录检查
  if (!directory || directory.length === 0) {
    errors.push('药品目录为空，无法进行检测');
  } else {
    const invalidEntries = directory.filter(
      (d) => !d.drugCode || !d.drugName || !d.catalogVersion,
    );
    if (invalidEntries.length > 0) {
      warnings.push(
        `${invalidEntries.length} 条目录记录数据不完整（缺少药品编码、名称或目录版本）`,
      );
    }
    const duplicateCodes = findDuplicates(directory.map((d) => d.drugCode));
    if (duplicateCodes.length > 0) {
      warnings.push(`目录中发现重复药品编码：${duplicateCodes.join('、')}`);
    }
  }

  // 库存检查
  if (!inventory || inventory.length === 0) {
    warnings.push('库存台账为空（可能无任何药品库存数据）');
  } else {
    const negativeStock = inventory.filter((r) => r.stockQuantity < 0);
    if (negativeStock.length > 0) {
      errors.push(
        `${negativeStock.length} 条库存记录的库存量为负数（药品：${negativeStock.map((r) => r.drugCode).join('、')}）`,
      );
    }
    const nullBatch = inventory.filter((r) => !r.batchNumber);
    if (nullBatch.length > 0) {
      warnings.push(`${nullBatch.length} 条库存记录缺少批次号`);
    }
  }

  // 处方检查
  if (!prescriptions || prescriptions.length === 0) {
    warnings.push('处方数据为空（可能无任何处方记录）');
  } else {
    const futurePrescriptions = prescriptions.filter(
      (p) => p.prescriptionDate && p.prescriptionDate > new Date().toISOString().slice(0, 10),
    );
    if (futurePrescriptions.length > 0) {
      warnings.push(
        `${futurePrescriptions.length} 条处方日期为未来时间（数据可能来自时间设置不正确的测试环境）`,
      );
    }
    const orphanPrescriptions = prescriptions.filter((p) => !p.prescriptionId || !p.drugCode);
    if (orphanPrescriptions.length > 0) {
      warnings.push(`${orphanPrescriptions.length} 条处方缺少处方编号或药品编码`);
    }
  }

  // 发药检查
  if (!dispenses || dispenses.length === 0) {
    warnings.push('发药记录为空（可能无任何发药数据）');
  } else {
    const missingPickup = dispenses.filter(
      (d) => d.pickupStatus === 'picked-up' && !d.pickupDate,
    );
    if (missingPickup.length > 0) {
      warnings.push(
        `${missingPickup.length} 条发药记录标记为"已取药"但缺少取药时间`,
      );
    }
    const staleDispense = dispenses.filter(
      (d) =>
        d.pickupStatus === 'pending' &&
        d.dispenseDate &&
        d.dispenseDate < new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    );
    if (staleDispense.length > 0) {
      warnings.push(
        `${staleDispense.length} 条发药记录状态为"待取药"已超过7天`,
      );
    }
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
  };
}

// ============================================================
// 场景一致性检查
// ============================================================

export interface ScenarioConsistencyResult {
  consistent: boolean;
  mismatches: string[];
}

/**
 * 检查实际数据是否与预设场景预期一致
 * 例如 out-of-stock 场景下应有缺货的库存记录
 */
export function checkScenarioConsistency(
  scenario: string,
  directory: DrugEntry[],
  inventory: InventoryRecord[],
): ScenarioConsistencyResult {
  const mismatches: string[] = [];

  switch (scenario) {
    case 'directory-missing': {
      // 目录缺失场景：应有一个药品不在目录中
      // 但本场景的模拟数据被注入在发药层面，目录层面先不做断言
      break;
    }
    case 'out-of-stock': {
      const outOfStock = inventory.filter((r) => r.stockStatus === 'out-of-stock');
      if (outOfStock.length === 0) {
        mismatches.push('场景"out-of-stock"预期存在缺货记录，但所有库存状态均为正常');
      }
      break;
    }
    case 'all-empty':
    case 'no-prescription': {
      // 处方为空场景：应在调用方验证
      break;
    }
    default:
      break;
  }

  return {
    consistent: mismatches.length === 0,
    mismatches,
  };
}

// ============================================================
// 通用辅助函数
// ============================================================

/**
 * 从目录中获取可用药品编码列表文本
 */
export function formatAvailableDrugCodes(directory: DrugEntry[]): string {
  if (!directory || directory.length === 0) {
    return '（无可用药品编码）';
  }
  return directory.map((d) => `${d.drugCode} (${d.drugName})`).join('\n  ');
}

/**
 * 检测数组中重复项
 */
function findDuplicates(arr: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const item of arr) {
    if (seen.has(item)) {
      duplicates.add(item);
    }
    seen.add(item);
  }
  return [...duplicates];
}

/**
 * 格式化验证警告和错误为可读文本
 */
export function formatValidationResult(result: DataValidationResult): string {
  const parts: string[] = [];
  if (result.errors.length > 0) {
    parts.push('【数据错误】');
    for (const err of result.errors) {
      parts.push(`  ✗ ${err}`);
    }
  }
  if (result.warnings.length > 0) {
    parts.push('【数据警告】');
    for (const warn of result.warnings) {
      parts.push(`  △ ${warn}`);
    }
  }
  return parts.join('\n');
}
