/**
 * LLM桥接 — 断点翻译业务语义
 *
 * 将规则引擎的断点检测结果通过 LLM 翻译为业务人员可读的说明，
 * 包含业务含义、原因假设和建议动作。
 * 当 LLM 不可用时降级为基于技术描述的结构化文案。
 */

import { BreakpointResult } from '../types/index.js';
import { LLMService, BreakpointContext } from './bridge.js';

// ============================================================
// 类型定义
// ============================================================

/** 翻译后的断点业务语义 */
export interface TranslatedBreakpoint {
  /** 业务说明（1-2句话） */
  businessDescription: string;
  /** 可能原因列表（2-3条） */
  possibleReasons: string[];
  /** 建议动作列表 */
  suggestedActions: string[];
  /** 是否来自 LLM */
  fromLLM: boolean;
  /** LLM 原始响应（仅 fromLLM=true 时有） */
  raw?: string;
}

// ============================================================
// 环节名称映射
// ============================================================

/** 将检测环节的英文标识映射为中文名称 */
export function getStepName(stage: string): string {
  const map: Record<string, string> = {
    directory: '目录状态',
    inventory: '库存状态',
    prescription: '处方状态',
    dispense: '发药状态',
  };
  return map[stage] ?? stage;
}

// ============================================================
// 严重性中文映射
// ============================================================

function severityLabel(severity: string): string {
  const map: Record<string, string> = {
    critical: '严重',
    major: '重要',
    minor: '一般',
    info: '提示',
  };
  return map[severity] ?? severity;
}

// ============================================================
// LLM 响应解析
// ============================================================

/**
 * 解析 LLM 返回的结构化文本为 TranslatedBreakpoint。
 * 期望格式：
 *   **业务说明：**
 *   ...
 *   **可能原因（2-3种）：**
 *   1. ...
 *   2. ...
 *   3. ...
 *   **建议动作：**
 *   ...
 */
export function parseLLMResponse(content: string): TranslatedBreakpoint {
  const lines = content.split('\n');
  const result: TranslatedBreakpoint = {
    businessDescription: '',
    possibleReasons: [],
    suggestedActions: [],
    fromLLM: true,
    raw: content,
  };

  let currentSection: 'description' | 'reasons' | 'actions' | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    const isDescHeader = /^\*\*业务说明(\*\*)?[:：]/.test(line);
    const isReasonHeader = /^\*\*可能原因/.test(line);
    const isActionHeader = /^\*\*建议动作(\*\*)?[:：]/.test(line);

    if (isDescHeader) {
      currentSection = 'description';
      // 去除头部标记和尾部 **（处理 `**说明：**内容` 格式）
      const rest = line
        .replace(/^\*\*业务说明(\*\*)?[:：]/, '')
        .replace(/^\s*\*{1,2}\s*/, '');
      if (rest) result.businessDescription = rest;
    } else if (isReasonHeader) {
      currentSection = 'reasons';
    } else if (isActionHeader) {
      currentSection = 'actions';
      const rest = line
        .replace(/^\*\*建议动作(\*\*)?[:：]/, '')
        .replace(/^\s*\*{1,2}\s*/, '');
      if (rest) {
        result.suggestedActions.push(rest.replace(/^\d+[.、]\s*/, ''));
      }
    } else if (currentSection === 'description') {
      if (line) {
        result.businessDescription += (result.businessDescription ? '\n' : '') + line;
      }
    } else if (currentSection === 'reasons') {
      const reasonMatch = line.match(/^\d+[.、]\s*(.+)/);
      if (reasonMatch) {
        result.possibleReasons.push(reasonMatch[1]);
      }
    } else if (currentSection === 'actions') {
      if (line) {
        const action = line.replace(/^\d+[.、]\s*/, '');
        if (action) result.suggestedActions.push(action);
      }
    }
  }

  result.businessDescription = result.businessDescription.trim();
  result.possibleReasons = result.possibleReasons.filter((r) => r);
  result.suggestedActions = result.suggestedActions.filter((a) => a);

  return result;
}

// ============================================================
// 降级翻译（无 LLM 时使用）
// ============================================================

/**
 * 在没有 LLM 时，使用技术描述和断点类型生成结构化的业务语义说明。
 */
export function buildFallbackTranslation(
  breakpoint: BreakpointResult,
  drugName: string,
): TranslatedBreakpoint {
  const bpType = breakpoint.breakpointType;
  const stage = breakpoint.stage;

  // 基于断点类型生成默认的业务说明
  const businessDescription = fallbackBusinessDescription(bpType, stage, drugName);
  const possibleReasons = fallbackReasons(bpType, stage);
  const suggestedActions = [breakpoint.suggestedAction];

  return {
    businessDescription,
    possibleReasons,
    suggestedActions,
    fromLLM: false,
  };
}

function fallbackBusinessDescription(
  bpType: string,
  stage: string,
  drugName: string,
): string {
  const stageName = getStepName(stage);

  switch (bpType) {
    case 'directory-missing':
      return `${drugName}在国谈药目录中未收录，当前${stageName}检测显示该药品编码在医保目录中无匹配记录，意味着医院无法通过医保结算该药品的费用。`;

    case 'directory-expired':
      return `${drugName}的国谈药目录有效期已过，该药品在目录中的备案已经失效，需要及时更新目录信息。`;

    case 'not-dual-channel':
      return `${drugName}未标注为双通道药品，患者在定点零售药店购买该药品后无法享受与院内同等的医保报销待遇。`;

    case 'catalog-version-mismatch':
      return `${drugName}的目录版本与当前生效版本不一致，可能存在目录更新滞后的情况，影响结算准确性。`;

    case 'out-of-stock':
      return `${drugName}当前药库库存不足或为零，无法满足临床处方需求，可能导致患者治疗中断或被迫外购。`;

    case 'expiry-imminent':
      return `${drugName}部分批次即将过有效期，需要在效期截止前完成使用或调拨，避免造成药品报损。`;

    case 'in-transit-delayed':
      return `${drugName}的在途采购批次未按预计时间到货，可能影响后续库存补给，导致临床用药短缺。`;

    case 'no-prescription':
      return `${drugName}近期无处方记录，临床医生未对该药品进行处方开具，可能是临床使用习惯或药品可及性问题。`;

    case 'prescription-declining':
      return `${drugName}的处方量近期呈现下降趋势，需要关注是否存在替代药品、临床指南变更或供应问题。`;

    case 'prescription-only-external':
      return `${drugName}的处方全部为外配处方，患者需到院外药店购药，用药依从性和可追溯性较差。`;

    case 'dispense-delayed':
      return `${drugName}的发药环节存在延迟，从处方开具到发药完成的时间超过预期，影响患者用药及时性。`;

    case 'not-picked-up':
      return `${drugName}已发药但患者未在规定时间内取药，可能导致药品过期、浪费以及患者治疗中断。`;

    case 'partial-dispense':
      return `${drugName}的发药闭环不完整，部分处方未完成发药或未取药，需要排查各环节的断裂原因。`;

    case 'chain-break':
      return `${drugName}在「目录-库存-处方-发药」链条中存在多处断裂，需要跨科室协同解决。`;

    default:
      return `${drugName}在${stageName}环节检测到异常（${bpType}），需要进一步排查。`;
  }
}

function fallbackReasons(bpType: string, stage: string): string[] {
  switch (bpType) {
    case 'directory-missing':
      return [
        '医院药事管理委员会尚未审议该药品的引进申请',
        '医保目录更新滞后，最新批次药品未及时维护到系统',
        '该药品可能已从国家医保目录中调出',
      ];

    case 'directory-expired':
      return [
        '信息科未及时更新医保目录数据库',
        '药品在目录中的备案周期已到，未办理续期',
        '医保政策调整导致该药品目录权限变更',
      ];

    case 'not-dual-channel':
      return [
        '该药品双通道申请尚未通过医保局审批',
        '医院信息系统未正确维护双通道标识字段',
        '药品规格不符合双通道目录要求',
      ];

    case 'catalog-version-mismatch':
      return [
        'HIS系统中的目录版本未同步至最新',
        '医保平台已更新但医院端未及时下载',
        '目录版本号录入错误',
      ];

    case 'out-of-stock':
      return [
        '采购计划未覆盖临床实际需求，备货量不足',
        '供应商生产或配送环节出现问题',
        '突发性需求增长超出预期用量',
      ];

    case 'expiry-imminent':
      return [
        '药品周转率低，近效期批次未能优先消耗',
        '采购计划与实际消耗不匹配，单次采购量过大',
        '临床用药方案发生变化，用量下降',
      ];

    case 'in-transit-delayed':
      return [
        '供应商物流延迟或产能不足',
        '采购流程审批环节耗时过长',
        '极端天气或政策因素影响配送',
      ];

    case 'no-prescription':
      return [
        '临床医生对该药品的适应症了解不足',
        '存在疗效或价格更具优势的替代药品',
        '该药品在医院未完成入院流程（如药事会未审议）',
      ];

    case 'prescription-declining':
      return [
        '新的临床指南或共识更新，推荐级别发生变化',
        '同类竞争药品进入目录或降价',
        '药品供应不稳定导致医生主动规避使用',
      ];

    case 'prescription-only-external':
      return [
        '药品未进入医院常备目录，需患者外购',
        '院内无该药品的配备条件（如特殊储存要求）',
        '双通道政策落实不到位，患者选择外配',
      ];

    case 'dispense-delayed':
      return [
        '药房处方审核流程复杂，处理速度慢',
        '药品需临时调配，从药库到发药窗口需要时间',
        '处方信息不完整需要退回补充',
      ];

    case 'not-picked-up':
      return [
        '患者已出院但尚未办理结账取药手续',
        '药品价格较高，患者选择院外比价后购买',
        '患者未收到取药通知或对药品有疑问',
      ];

    case 'partial-dispense':
      return [
        '部分处方药品在发药时库存已耗尽',
        '多科室开方，部分科室的发药流程未闭环',
        '信息系统未完整记录所有发药操作',
      ];

    case 'chain-break':
      return [
        '目录、库存、处方、发药各环节分属不同部门管理，协同不足',
        '各系统间数据未完全打通，信息孤岛效应',
        '缺乏统一的国谈药管理流程和责任人制度',
      ];

    default:
      return ['具体原因需结合业务场景进一步排查', '建议联系相关科室确认异常情况'];
  }
}

// ============================================================
// 主翻译函数
// ============================================================

/**
 * 将断点技术检测结果翻译为业务人员可读的说明。
 *
 * @param breakpoint - 规则引擎检测到的断点
 * @param drugName - 药品名称（用于生成业务说明中的上下文）
 * @param drugCode - 药品编码（可选，用于 LLM prompt 上下文）
 * @param llm - 可选的 LLMService 实例，传递时优先使用 LLM 翻译
 * @param signal - 可选的 AbortSignal（用于取消 LLM 调用）
 * @returns 翻译后的业务语义结构化对象
 */
export async function translateBreakpoint(
  breakpoint: BreakpointResult,
  drugName: string,
  drugCode?: string,
  llm?: LLMService,
  signal?: AbortSignal,
): Promise<TranslatedBreakpoint> {
  // 若有 LLM 实例且可用，优先使用 LLM 翻译
  if (llm) {
    try {
      const ctx = buildBreakpointContext(breakpoint, drugName, drugCode);
      const result = await llm.translate(ctx, signal);
      return parseLLMResponse(result.content);
    } catch {
      // LLM 调用失败，降级到规则模板
      return buildFallbackTranslation(breakpoint, drugName);
    }
  }

  // 无 LLM 时直接降级
  return buildFallbackTranslation(breakpoint, drugName);
}

// ============================================================
// 辅助函数
// ============================================================

function buildBreakpointContext(
  breakpoint: BreakpointResult,
  drugName: string,
  drugCode?: string,
): BreakpointContext {
  return {
    drugCode: drugCode ?? '',
    drugName,
    stepName: getStepName(breakpoint.stage),
    breakpointType: breakpoint.breakpointType,
    severity: breakpoint.severity,
    technicalDescription: breakpoint.description,
    responsibleDepartment: breakpoint.responsibleDepartment,
    suggestedAction: breakpoint.suggestedAction,
  };
}
