import { ChainResult, BreakpointSummary, BreakpointResult } from '../types/index.js';

// ============================================================
// JSON 输出模式 — 将检测结果序列化为结构化 JSON
// ============================================================

/** 导出的 JSON 结构顶层 */
export interface JsonOutput {
  drugCode: string;
  detectedAt: string;
  durationMs: number;
  steps: JsonStep[];
  summary: JsonSummary;
}

/** 单步检测的 JSON 表示 */
export interface JsonStep {
  stepName: string;
  stage: string;
  status: '正常' | '异常' | '严重';
  breakpoints: JsonBreakpoint[];
}

/** 断点的 JSON 表示 */
export interface JsonBreakpoint {
  breakpointType: string;
  severity: string;
  description: string;
  responsibleDepartment: string;
  suggestedAction: string;
}

/** 汇总信息的 JSON 表示 */
export interface JsonSummary {
  total: number;
  bySeverity: Record<string, number>;
  byDepartment: Record<string, number>;
}

/** 阶段中文名映射 */
const STAGE_NAMES: Record<string, string> = {
  directory: '目录状态',
  inventory: '库存状态',
  prescription: '处方状态',
  dispense: '发药闭环',
};

/**
 * 根据断点列表推导步骤状态
 */
function deriveStatus(breakpoints: BreakpointResult[]): '正常' | '异常' | '严重' {
  if (breakpoints.some((bp) => bp.severity === 'critical')) {
    return '严重';
  }
  if (breakpoints.length > 0) {
    return '异常';
  }
  return '正常';
}

/**
 * 将 ChainResult 序列化为 JSON 输出格式
 * @param chainResult 检测链结果
 * @param summary 断点汇总
 * @param pretty 是否格式化缩进（默认 false）
 * @returns JSON 字符串
 */
export function formatAsJson(
  chainResult: ChainResult,
  summary: BreakpointSummary,
  pretty: boolean = false,
): string {
  const output: JsonOutput = {
    drugCode: chainResult.drugCode,
    detectedAt: new Date().toISOString(),
    durationMs: chainResult.durationMs,
    steps: chainResult.steps.map((step) => {
      const stage = step.stage;
      return {
        stepName: STAGE_NAMES[stage] || stage,
        stage,
        status: deriveStatus(step.breakpoints),
        breakpoints: step.breakpoints.map((bp) => ({
          breakpointType: bp.breakpointType,
          severity: bp.severity,
          description: bp.description,
          responsibleDepartment: bp.responsibleDepartment,
          suggestedAction: bp.suggestedAction,
        })),
      };
    }),
    summary: {
      total: summary.totalBreakpoints,
      bySeverity: summary.bySeverity,
      byDepartment: summary.byDepartment,
    },
  };

  return pretty ? JSON.stringify(output, null, 2) : JSON.stringify(output);
}

/**
 * 将 JSON 输出反序列化为对象（主要用于测试验证）
 */
export function parseJsonOutput(json: string): JsonOutput {
  return JSON.parse(json) as JsonOutput;
}
