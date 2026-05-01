import {
  BreakpointResult,
  BreakpointType,
  ResponsibilityItem,
  ResponsibilityMap,
} from '../types/index.js';

// ============================================================
// 责任科室映射表（断点类型 → 默认责任科室）
//
// 该表作为规则引擎的知识库，标明每类断点的标准责任归属。
// 步骤检测器在生成断点时已使用该表填充 responsibleDepartment，
// 此处集中维护以便查阅和更新。
// ============================================================

/**
 * 断点类型到默认责任科室的映射。
 * 同一断点类型可能涉及多个科室（主责在前，协同在后）。
 */
export const BREAKPOINT_DEPARTMENT_MAP: Record<
  BreakpointType,
  { primary: string;协同?: string[]; description: string }
> = {
  // ---- 目录环节 ----
  'directory-missing': {
    primary: '医保办',
    协同: ['信息科'],
    description: '药品未在医保目录中，需确认是否为新进国谈药尚未录入',
  },
  'directory-expired': {
    primary: '医保办',
    协同: ['信息科'],
    description: '目录有效期已过，需核实是否续约或启动备案采购',
  },
  'not-dual-channel': {
    primary: '医保办',
    协同: ['信息科'],
    description: '药品未标注双通道标识，影响外配处方流转',
  },
  'catalog-version-mismatch': {
    primary: '信息科',
    description: '目录版本与最新版本不一致，需要同步更新',
  },

  // ---- 库存环节 ----
  'out-of-stock': {
    primary: '药剂科',
    description: '库存不足或缺失，需启动补货/采购流程',
  },
  'expiry-imminent': {
    primary: '药剂科',
    description: '效期临近或已过期，需下架或优先使用',
  },
  'in-transit-delayed': {
    primary: '药剂科',
    description: '在途采购延迟，需联系供应商跟进',
  },

  // ---- 处方环节 ----
  'no-prescription': {
    primary: '医务科',
    协同: ['信息科'],
    description: '系统中无处方记录，可能临床未使用或接口异常',
  },
  'prescription-declining': {
    primary: '医务科',
    description: '处方量下降，需了解临床用药偏好变化',
  },
  'prescription-only-external': {
    primary: '医保办',
    协同: ['医务科'],
    description: '外配比例过高，双通道落地效果待评估',
  },

  // ---- 发药环节 ----
  'dispense-delayed': {
    primary: '药房',
    description: '发药到取药延迟较长，需优化窗口流程',
  },
  'not-picked-up': {
    primary: '药房',
    协同: ['药剂科'],
    description: '患者未取药，需通知患者并核查原因',
  },
  'partial-dispense': {
    primary: '药剂科',
    协同: ['药房'],
    description: '部分处方未完成发药闭环，需逐条核查',
  },

  // ---- 复合断点 ----
  'chain-break': {
    primary: '信息科',
    协同: ['医保办', '医务科', '药剂科'],
    description: '多环节断裂的复合断点，需多科室协同处理',
  },
};

/**
 * 将断点列表按责任科室分组，生成责任矩阵。
 *
 * 分组逻辑：
 * - 以 BreakpointResult.responsibleDepartment 为分组键
 * - 同一科室的断点归为一组
 * - 建议动作去重后列出
 *
 * @param breakpoints 待分组的断点列表
 * @returns 责任矩阵（ResponsibilityMap）
 */
export function mapResponsibility(
  breakpoints: BreakpointResult[],
): ResponsibilityMap {
  const severityOrder: Record<string, number> = {
    critical: 0,
    major: 1,
    minor: 2,
    info: 3,
  };
  const groupMap = new Map<string, BreakpointResult[]>();

  for (const bp of breakpoints) {
    const dept = bp.responsibleDepartment;
    if (!groupMap.has(dept)) {
      groupMap.set(dept, []);
    }
    groupMap.get(dept)!.push(bp);
  }

  const items: ResponsibilityItem[] = [];

  for (const [department, deptBreakpoints] of groupMap) {
    // 去重建议动作
    const actionSet = new Set<string>();
    for (const bp of deptBreakpoints) {
      if (bp.suggestedAction) {
        actionSet.add(bp.suggestedAction);
      }
    }

    // 按严重性排序（critical → major → minor → info）
    const sortedBreakpoints = [...deptBreakpoints].sort(
      (a, b) => (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9),
    );

    items.push({
      department,
      breakpoints: sortedBreakpoints,
      suggestedActions: Array.from(actionSet),
    });
  }

  // 按科室断点的最高严重性排序（含 critical 的科室排前面）
  items.sort((a, b) => {
    const aMax = Math.min(
      ...a.breakpoints.map((bp) => severityOrder[bp.severity] ?? 9),
    );
    const bMax = Math.min(
      ...b.breakpoints.map((bp) => severityOrder[bp.severity] ?? 9),
    );
    return aMax - bMax;
  });

  return { items };
}

/**
 * 生成人类可读的责任矩阵文本。
 *
 * 适合终端展示或写入函件，格式如：
 *
 * ┌─ 责任科室矩阵 ──────────────────────┐
 * │ 医保办 (2个断点)                      │
 * │   • [严重] 药品未在目录中             │
 * │   • [一般] 未标注双通道              │
 * │   → 建议：核实编码；更新标识         │
 * ├─────────────────────────────────────┤
 * │ 药剂科 (1个断点)                      │
 * │   • ...                              │
 * └─────────────────────────────────────┘
 *
 * @param responsibilityMap 责任矩阵
 * @returns 格式化文本
 */
export function formatResponsibilityMatrix(
  responsibilityMap: ResponsibilityMap,
): string {
  if (responsibilityMap.items.length === 0) {
    return '（无断点，无需责任分配）';
  }

  const lines: string[] = [];
  const SEPARATOR = '─'.repeat(50);

  lines.push(`┌─ 责任科室矩阵 ${SEPARATOR}┐`);

  for (const item of responsibilityMap.items) {
    const bpCount = item.breakpoints.length;
    const severityLabel = getGroupSeverityLabel(item.breakpoints);

    lines.push(
      `│ ${item.department}（${bpCount} 个断点）${severityLabel ? `[${severityLabel}]` : ''}`,
    );

    for (const bp of item.breakpoints) {
      const tag = severityTag(bp.severity);
      lines.push(`│   ${tag} ${bp.description}`);
    }

    if (item.suggestedActions.length > 0) {
      lines.push(`│   → 建议：`);
      for (const action of item.suggestedActions) {
        lines.push(`│     · ${action}`);
      }
    }

    lines.push(`├${SEPARATOR}┤`);
  }

  lines.push(`└${SEPARATOR}┘`);
  return lines.join('\n');
}

/** 获取科室断点组的最高严重性标签 */
function getGroupSeverityLabel(
  breakpoints: BreakpointResult[],
): string {
  for (const bp of breakpoints) {
    if (bp.severity === 'critical') return '紧急';
    if (bp.severity === 'major') return '重要';
  }
  return '';
}

/** 根据严重性返回可视化标签 */
function severityTag(severity: string): string {
  switch (severity) {
    case 'critical':
      return '[严重]';
    case 'major':
      return '[一般]';
    case 'minor':
      return '[轻微]';
    case 'info':
      return '[提示]';
    default:
      return `[${severity}]`;
  }
}
