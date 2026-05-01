/**
 * LLM桥接 — 责任科室推断与建议文案
 *
 * 将规则引擎的断点检测结果转化为责任科室说明与可操作建议文案，
 * 供直接粘贴到工单或函件中使用。
 * 当 LLM 不可用时降级为基于断点类型的规则模板。
 */

import { BreakpointResult } from '../types/index.js';
import { LLMService } from './bridge.js';
import { getStepName } from './breakpoint-translator.js';

// ============================================================
// 类型定义
// ============================================================

/** 责任科室说明与建议文案 */
export interface ResponsibilityNote {
  /** 责任说明（为什么该科室负责） */
  responsibilityExplanation: string;
  /** 具体建议动作列表（含时间估计） */
  suggestedActions: string[];
  /** 是否来自 LLM */
  fromLLM: boolean;
  /** LLM 原始响应（仅 fromLLM=true 时有） */
  rawNote?: string;
}

// ============================================================
// LLM Prompt 模板
// ============================================================

const RESPONSIBILITY_SYSTEM_PROMPT = `你是一位医院管理咨询顾问，负责将国谈药管理中的断点问题转化为责任科室说明和可执行建议文案。

## 你的角色
- 你面对的是医院医保办、信息科、药剂科、医务科等科室的同事
- 他们需要清晰地知道"这个断点为什么归我管"以及"我具体该做什么"
- 你的文案应当可以直接粘贴到工单、函件或通知中

## 输出要求
- 用中文回答，语气正式、专业、可操作
- 每段输出包含：
  1. **责任说明**：用 1-2 句话说明为什么该科室对这个问题负有责任
  2. **具体建议（按优先级）**：列出 2-3 条具体建议动作，每条包含谁做什么、预计耗时
- 不要添加模糊的套话（如"加强管理""予以关注"）
- 建议动作应当具体到：什么系统、什么操作、什么角色、多少时间

## 输出格式
**责任说明：**
[1-2句话]

**具体建议（按优先级）：**
1. [动作一，含角色和预计耗时]
2. [动作二，含角色和预计耗时]
3. [动作三，含角色和预计耗时]`;

function buildResponsibilityUserPrompt(
  breakpoint: BreakpointResult,
  drugName: string,
  drugCode: string,
): string {
  return `请分析以下国谈药断点的责任归属，生成责任说明和建议文案：

## 断点信息
- 药品名称：${drugName}
- 药品编码：${drugCode}
- 检测环节：${getStepName(breakpoint.stage)}
- 断点类型：${breakpoint.breakpointType}
- 严重性：${breakpoint.severity === 'critical' ? '严重' : breakpoint.severity === 'major' ? '重要' : breakpoint.severity === 'minor' ? '一般' : '提示'}

## 技术检测结果
${breakpoint.description}

## 系统预设责任科室
${breakpoint.responsibleDepartment}

## 系统预设建议动作
${breakpoint.suggestedAction}

请输出格式化的责任说明和建议文案。`;
}

// ============================================================
// LLM 响应解析
// ============================================================

/**
 * 解析 LLM 返回的 structured 文本为 ResponsibilityNote。
 *   **责任说明：**
 *   ...
 *   **具体建议（按优先级）：**
 *   1. ...
 *   2. ...
 *   3. ...
 */
export function parseLLMNoteResponse(content: string): ResponsibilityNote {
  const result: ResponsibilityNote = {
    responsibilityExplanation: '',
    suggestedActions: [],
    fromLLM: true,
    rawNote: content,
  };

  const lines = content.split('\n');
  let currentSection: 'explanation' | 'actions' | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const isExplanationHeader = /^\*\*责任说明(\*\*)?[:：]/.test(line);
    const isActionsHeader = /^\*\*具体建议/.test(line);

    if (isExplanationHeader) {
      currentSection = 'explanation';
      const rest = line.replace(/^\*\*责任说明(\*\*)?[:：]/, '').trim();
      if (rest) {
        result.responsibilityExplanation =
          rest.replace(/^\*{1,2}\s*/, '');
      }
    } else if (isActionsHeader) {
      currentSection = 'actions';
    } else if (currentSection === 'explanation') {
      if (line) {
        result.responsibilityExplanation +=
          (result.responsibilityExplanation ? '\n' : '') + line;
      }
    } else if (currentSection === 'actions') {
      const actionMatch = line.match(/^\d+[.、]\s*(.+)/);
      if (actionMatch) {
        result.suggestedActions.push(actionMatch[1]);
      } else if (line && !line.startsWith('**') && !line.startsWith('```')) {
        // 非编号行也可能属于建议描述（如续行）
        const trimmed = line.replace(/^-\s*/, '');
        if (trimmed && result.suggestedActions.length > 0) {
          result.suggestedActions[result.suggestedActions.length - 1] +=
            ' ' + trimmed;
        }
      }
    }
  }

  result.responsibilityExplanation = result.responsibilityExplanation.trim();
  result.suggestedActions = result.suggestedActions.filter((a) => a);

  return result;
}

// ============================================================
// 降级模板（无 LLM 时使用）
// ============================================================

/**
 * 在没有 LLM 时，使用规则模板生成责任说明和建议文案。
 */
export function buildFallbackResponsibilityNote(
  breakpoint: BreakpointResult,
  drugName: string,
): ResponsibilityNote {
  const bpType = breakpoint.breakpointType;
  const explanation = fallbackExplanation(bpType);
  const actions = fallbackActions(bpType, drugName);

  return {
    responsibilityExplanation: explanation,
    suggestedActions: actions,
    fromLLM: false,
  };
}

function fallbackExplanation(bpType: string): string {
  switch (bpType) {
    case 'directory-missing':
      return '医保办是国谈药目录维护的主管科室，负责药品医保编码的申请、录入与更新。药品在目录中未收录，需由医保办确认该药品是否已通过药事会审议并完成目录录入流程。';
    case 'directory-expired':
      return '医保办负责跟踪国谈药目录的有效期管理，确保医院使用的药品目录始终处于有效状态。目录到期未续期属于医保办的目录维护职责范围。';
    case 'not-dual-channel':
      return '医保办负责双通道药品的申请和标识维护，确保国谈药在院内外同等享受医保待遇。双通道标识缺失属于医保办的目录信息维护范畴。';
    case 'catalog-version-mismatch':
      return '信息科负责HIS系统药品目录数据库的维护和版本更新，确保医院目录与医保平台保持一致。目录版本不匹配属于信息科的系统同步职责。';
    case 'out-of-stock':
      return '药剂科负责全院药品的采购计划制定、库存管理和供应保障。库存不足属于药剂科的日常库存管理范畴，需由药剂科启动补货流程。';
    case 'expiry-imminent':
      return '药剂科负责药品的效期管理和库存周转，确保药品在有效期内完成使用或调拨。效期管理是药剂科库存管理的核心职责之一。';
    case 'in-transit-delayed':
      return '药剂科负责采购订单的跟踪和供应商管理。在途延迟属于采购执行环节的问题，需由药剂科联系供应商确认配送状态并评估替代方案。';
    case 'no-prescription':
      return '医务科负责临床用药行为的监督和管理，包括处方权限、用药规范等。无处方记录可能涉及临床用药习惯或药品可及性问题，需由医务科协调评估。';
    case 'prescription-declining':
      return '医务科负责监测全院药品使用趋势，评估临床用药合理性。处方量下降需要从临床角度分析原因，属于医务科的药品使用监测职责。';
    case 'prescription-only-external':
      return '医保办负责双通道政策的落地执行，确保国谈药在院内外渠道畅通。外配比例过高说明院内配备或报销流程存在障碍，需医保办牵头评估。';
    case 'dispense-delayed':
      return '药房负责处方的审核、调配和发药全流程管理。发药延迟属于药房的操作效率问题，需由药房优化窗口流程和调配机制。';
    case 'not-picked-up':
      return '药房负责发药后的取药跟踪和患者通知。患者未在规定时间内取药，需由药房主动联系患者并确认原因，必要时启动药品回收入库流程。';
    case 'partial-dispense':
      return '药剂科负责全院药品的闭环管理，确保从处方到发药的完整链路。部分发药未闭环涉及多环节协同，需由药剂科牵头逐条核查断裂原因。';
    case 'chain-break':
      return '信息科负责全院信息系统的数据打通和接口集成。多环节断裂说明目录-库存-处方-发药各系统间数据未完全贯通，需信息科牵头评估集成方案。';
    default:
      return `${bpType}类型的断点需由相关科室联合排查。`;
  }
}

function fallbackActions(bpType: string, drugName: string): string[] {
  switch (bpType) {
    case 'directory-missing':
      return [
        `医保办在HIS药品目录系统中检索"${drugName}"的医保编码是否已录入，如未录入则填写《医保目录新增申请表》，预计耗时1个工作日`,
        `信息科根据医保办确认的编码在HIS系统中新增${drugName}的目录条目，包括医保类别、支付标准等字段，预计耗时2个工作日`,
        `如该药品未通过药事会审议，医保办提请召开临时药事会或启动备案采购通道，预计耗时1-2周`,
      ];
    case 'directory-expired':
      return [
        `医保办核查${drugName}的国家医保目录有效期状态，确认是否需要续约或已有新批次覆盖，预计耗时半天`,
        `信息科在HIS目录系统中更新${drugName}的有效期和目录版本号，确保与最新医保目录一致，预计耗时1个工作日`,
        `如该药品已调出国家目录，医保办组织评估是否通过备案采购等方式维持供应`,
      ];
    case 'not-dual-channel':
      return [
        `医保办确认${drugName}是否已通过双通道审批，如已获批则提供双通道批文编号给信息科，预计耗时半天`,
        `信息科在HIS药品目录中将${drugName}的双通道标识更新为"是"，同步更新外配处方接口配置，预计耗时1个工作日`,
        `如未申请双通道，医保办启动双通道药品申报流程，准备相关材料提交医保局审批`,
      ];
    case 'catalog-version-mismatch':
      return [
        `信息科从医保平台下载最新版药品目录数据库，与HIS系统当前版本进行比对，确认差异清单，预计耗时半天`,
        `信息科在非业务高峰期将${drugName}的目录版本更新为最新，确保结算接口版本号一致，预计耗时1个工作日`,
        `医保办协助确认更新后的目录版本与医保支付政策是否对齐，避免结算差错`,
      ];
    case 'out-of-stock':
      return [
        `药剂科立即启动${drugName}的应急采购流程，联系现有供应商确认库存和配送周期，预计耗时2-3个工作日到货`,
        `药剂科评估是否启用临时采购或备案采购通道，如供应商无法满足则报医保办协调替代方案`,
        `信息科在HIS系统中将${drugName}标记为"临时缺货"，并在处方开立时提示医生可替代药品信息`,
      ];
    case 'expiry-imminent':
      return [
        `药剂科下发近效期药品预警通知至各药房和临床科室，要求在效期截止前优先使用${drugName}，预计处理周期1周`,
        `药剂科评估近效期批次数量，如无法在效期内用完则启动退换货流程或向集团内其他医院调拨`,
        `采购科在下次采购${drugName}时缩短单次采购量，提高采购频次，避免再次出现近效期积压`,
      ];
    case 'in-transit-delayed':
      return [
        `药剂科联系供应商确认${drugName}的延迟原因和最新预计到货时间，要求提供书面说明，预计耗时半天`,
        `如延迟超过1周，药剂科评估启用替代供应商或启动应急采购通道`,
        `药房根据现有库存量和日均消耗量，制定限量配给方案，优先保障急重症患者用药需求`,
      ];
    case 'no-prescription':
      return [
        `医务科调取${drugName}过去6个月的HIS处方记录，确认是否确实无处方或存在接口数据缺失，预计耗时1个工作日`,
        `如确认无处方，医务科组织相关临床科室主任了解${drugName}的临床使用障碍（如疗效认知、替代品、供应问题等）`,
        `信息科检查HIS处方接口是否正常传输${drugName}的处方数据，排除数据采集中断的可能性`,
      ];
    case 'prescription-declining':
      return [
        `医务科分析${drugName}处方量下降的时间节点和关联科室，了解是否与临床指南更新、替代药品进院等有关，预计耗时1-2个工作日`,
        `如发现替代药品进入目录导致处方转移，医务科组织药学评估，确认${drugName}是否仍具临床不可替代性`,
        `药剂科提供${drugName}的供应稳定性数据，排除因供货问题导致医生主动规避开方的情况`,
      ];
    case 'prescription-only-external':
      return [
        `医保办评估${drugName}的双通道落地情况，确认外配比例偏高是由院内缺货、流程复杂还是患者偏好导致，预计耗时1-2个工作日`,
        `如因院内未配备，医保办协调药剂科评估将${drugName}纳入医院常备目录的可行性`,
        `信息科检查外配处方系统的对接是否顺畅，确保患者外配处方信息能实时传回医院存档`,
      ];
    case 'dispense-delayed':
      return [
        `药房优化${drugName}的处方审核流程，对国谈药处方设置优先审核标识，缩短从开方到发药的时间，预计优化周期1周`,
        `信息科在HIS处方系统中为${drugName}添加"快速发药"标记，减少药房窗口等待时间`,
        `药房统计延迟发药的具体环节（审核/调配/复核），针对瓶颈环节进行流程改进`,
      ];
    case 'not-picked-up':
      return [
        `药房通过电话或短信通知未取药患者，确认是否因忘记、费用问题或不良反应等原因未取药，预计1个工作日内完成通知`,
        `对超72小时仍未取药的处方，药房启动药品回收入库流程，避免药品长时间滞留窗口导致过期`,
        `药剂科分析未取药的原因分布，如集中于费用问题则报医保办评估是否需调整支付方式或启动救助通道`,
      ];
    case 'partial-dispense':
      return [
        `药剂科逐条核查${drugName}的断裂处方，确认断裂发生在哪个具体环节（未审方/未调配/未发药/未取药），预计耗时1个工作日`,
        `信息科导出${drugName}的全链路日志（处方→审核→调配→发药→取药），协助定位断裂节点的系统原因`,
        `药剂科根据断裂原因制定整改措施：如为库存不足则启动采购，如为流程断裂则修订SOP`,
      ];
    case 'chain-break':
      return [
        `信息科牵头组织医保办、药剂科、医务科召开${drugName}的断点协调会，确认各环节的断裂原因和责任归属，预计耗时1周内完成`,
        `信息科评估HIS、药库、处方、发药各系统间的数据接口完整性，识别数据孤岛位置，出具接口改造方案`,
        `医保办建立${drugName}的月度监测制度，由各环节责任人每月填报状态，信息科提供数据支持`,
      ];
    default:
      return [
        `相关科室排查${bpType}类型断点的具体原因并制定整改措施`,
      ];
  }
}

// ============================================================
// 主函数
// ============================================================

/**
 * 根据断点检测结果生成责任科室说明与建议文案。
 *
 * @param breakpoint - 规则引擎检测到的断点
 * @param drugName - 药品名称
 * @param drugCode - 药品编码
 * @param llm - 可选的 LLMService 实例，传递时优先使用 LLM 生成
 * @param signal - 可选的 AbortSignal
 * @returns 责任说明与建议文案
 */
export async function writeResponsibilityNote(
  breakpoint: BreakpointResult,
  drugName: string,
  drugCode?: string,
  llm?: LLMService,
  signal?: AbortSignal,
): Promise<ResponsibilityNote> {
  // 若有 LLM 实例且可用，优先使用 LLM 生成
  if (llm) {
    try {
      const code = drugCode ?? '';
      const userPrompt = buildResponsibilityUserPrompt(breakpoint, drugName, code);
      const result = await llm.call(RESPONSIBILITY_SYSTEM_PROMPT, userPrompt, signal);
      return parseLLMNoteResponse(result.content);
    } catch {
      // LLM 调用失败，降级到规则模板
      return buildFallbackResponsibilityNote(breakpoint, drugName);
    }
  }

  // 无 LLM 时直接降级
  return buildFallbackResponsibilityNote(breakpoint, drugName);
}

/**
 * 为多个断点批量生成责任说明与建议文案。
 *
 * @param breakpoints - 断点列表
 * @param drugName - 药品名称
 * @param drugCode - 药品编码（可选）
 * @param llm - 可选的 LLMService 实例
 * @param signal - 可选的 AbortSignal
 * @returns 每个断点对应的责任说明列表
 */
export async function writeBatchResponsibilityNotes(
  breakpoints: BreakpointResult[],
  drugName: string,
  drugCode?: string,
  llm?: LLMService,
  signal?: AbortSignal,
): Promise<ResponsibilityNote[]> {
  return Promise.all(
    breakpoints.map((bp) =>
      writeResponsibilityNote(bp, drugName, drugCode, llm, signal),
    ),
  );
}
