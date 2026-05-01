import {
  ChainResult,
  BreakpointSummary,
  BreakpointResult,
  Severity,
} from '../types/index.js';

/**
 * 严重性排序权重（数字越小越优先）
 */
const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  major: 1,
  minor: 2,
  info: 3,
};

/**
 * 将所有检测环节的断点汇总并按严重性分级分析。
 *
 * 分析内容：
 * 1. 断点总数与严重性分布
 * 2. 按责任科室归类统计
 * 3. 按检测环节统计断点分布
 * 4. 按严重性排序的优先处理清单
 * 5. 全量建议动作清单（去重）
 *
 * @param chainResult 链式串联的完整检测结果
 * @returns 结构化断点汇总报告
 */
export function analyzeBreakpoints(chainResult: ChainResult): BreakpointSummary {
  const allBreakpoints = chainResult.allBreakpoints;
  const totalBreakpoints = allBreakpoints.length;

  // ---------- 严重性分布统计 ----------
  const bySeverity: Record<Severity, number> = {
    critical: 0,
    major: 0,
    minor: 0,
    info: 0,
  };
  for (const bp of allBreakpoints) {
    bySeverity[bp.severity]++;
  }

  // ---------- 按责任科室归类 ----------
  const byDepartment: Record<string, number> = {};
  for (const bp of allBreakpoints) {
    const dept = bp.responsibleDepartment;
    byDepartment[dept] = (byDepartment[dept] ?? 0) + 1;
  }

  // ---------- 按检测环节统计 ----------
  const byStage: Record<string, number> = {};
  for (const bp of allBreakpoints) {
    const stage = bp.stage;
    byStage[stage] = (byStage[stage] ?? 0) + 1;
  }

  // ---------- 按严重性排序的优先级断点 ----------
  const priorityBreakpoints = [...allBreakpoints].sort((a, b) => {
    const severityDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (severityDiff !== 0) return severityDiff;
    // 同严重性下保持原始顺序
    return allBreakpoints.indexOf(a) - allBreakpoints.indexOf(b);
  });

  // ---------- 去重的建议动作 ----------
  const actionSet = new Set<string>();
  for (const bp of allBreakpoints) {
    if (bp.suggestedAction) {
      actionSet.add(bp.suggestedAction);
    }
  }
  const recommendedActions = Array.from(actionSet);

  return {
    totalBreakpoints,
    bySeverity,
    byDepartment,
    byStage,
    priorityBreakpoints,
    recommendedActions,
  };
}
