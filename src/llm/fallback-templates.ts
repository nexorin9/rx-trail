/**
 * LLM降级方案 — 规则模板兜底
 *
 * 当 LLM 不可用时，使用规则模板生成文案，确保核心功能不受影响。
 * FallbackTranslator 类封装了统一的降级入口：
 *   - 自动检测 API key 状态，LLM 不可用时自动切换降级
 *   - 提供 translateBreakpoint / writeResponsibilityNote 等核心降级方法
 *   - 降级文案质量略低于 LLM 但信息完整，确保业务流程不中断
 */

import { BreakpointResult } from '../types/index.js';
import { buildFallbackTranslation, TranslatedBreakpoint } from './breakpoint-translator.js';
import { buildFallbackResponsibilityNote, ResponsibilityNote } from './responsibility-writer.js';
import { LLMService } from './bridge.js';

// ============================================================
// FallbackTranslator 类
// ============================================================

/**
 * 规则模板降级翻译器。
 *
 * 提供统一的降级入口，当 LLM 不可用时自动使用规则模板生成文案，
 * 确保核心功能不受影响。
 *
 * 使用方式：
 * ```ts
 * const translator = new FallbackTranslator();
 * const desc = translator.translateBreakpoint(bp, drugName);
 * const note = translator.writeResponsibilityNote(bp, drugName);
 * ```
 */
export class FallbackTranslator {
  private readonly forceFallback: boolean;

  /**
   * @param options.forceFallback - 强制使用降级模板（即使 LLM 可用也跳过 LLM）
   */
  constructor(options?: { forceFallback?: boolean }) {
    this.forceFallback = options?.forceFallback ?? false;
  }

  /**
   * 检测 LLM 在当前环境下是否可用。
   *
   * 检测逻辑：
   * 1. 若 forceFallback 为 true，返回 false
   * 2. 否则代理到 LLMService.isAvailable()，检查环境变量
   */
  isAvailable(): boolean {
    if (this.forceFallback) return false;
    return LLMService.isAvailable();
  }

  /**
   * 将规则引擎的技术检测结果翻译为业务人员可读的语义说明。
   *
   * 使用规则模板生成包含业务含义、原因假设、建议动作的结构化文案。
   * 降级文案不依赖外部 API，确保在任何环境下都能完整输出。
   *
   * @param breakpoint - 规则引擎检测到的断点
   * @param drugName - 药品名称
   * @returns 翻译后的结构化业务语义
   */
  translateBreakpoint(
    breakpoint: BreakpointResult,
    drugName: string,
  ): TranslatedBreakpoint {
    return buildFallbackTranslation(breakpoint, drugName);
  }

  /**
   * 根据断点类型生成责任科室说明与具体建议文案。
   *
   * 使用规则模板生成「为什么该科室负责」的说明以及可操作的建议动作，
   * 可直接粘贴到工单或函件中。
   *
   * @param breakpoint - 规则引擎检测到的断点
   * @param drugName - 药品名称
   * @returns 责任说明与建议文案
   */
  writeResponsibilityNote(
    breakpoint: BreakpointResult,
    drugName: string,
  ): ResponsibilityNote {
    return buildFallbackResponsibilityNote(breakpoint, drugName);
  }

  /**
   * 为多个断点批量生成责任说明与建议文案。
   *
   * @param breakpoints - 断点列表
   * @param drugName - 药品名称
   * @returns 每个断点对应的责任说明列表
   */
  writeBatchResponsibilityNotes(
    breakpoints: BreakpointResult[],
    drugName: string,
  ): ResponsibilityNote[] {
    return breakpoints.map((bp) => this.writeResponsibilityNote(bp, drugName));
  }

  /**
   * 获取降级方式的描述文本。
   */
  getFallbackMode(): string {
    if (this.forceFallback) {
      return '已强制启用规则模板降级（--no-llm）';
    }
    if (!LLMService.isAvailable()) {
      return '未检测到 API key，自动启用规则模板降级';
    }
    return 'LLM 可用（规则模板作为兜底）';
  }
}
