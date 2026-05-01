import { createInterface, Interface } from 'readline';
import chalk from 'chalk';
import type { ChainStepResult } from '../engine/chain-runner.js';

// ============================================================
// TUI 步骤状态机定义
// ============================================================

export type TUIStep =
  | 'pending'
  | 'step1'
  | 'step2'
  | 'step3'
  | 'step4'
  | 'summary'
  | 'done';

/** 步骤执行顺序 */
const STEP_ORDER: TUIStep[] = [
  'pending',
  'step1',
  'step2',
  'step3',
  'step4',
  'summary',
  'done',
];

/** 各步骤的中文标题 */
export const STEP_LABELS: Record<TUIStep, string> = {
  pending: '准备就绪',
  step1: '线索卡 #1 — 目录状态',
  step2: '线索卡 #2 — 库存状态',
  step3: '线索卡 #3 — 处方链路',
  step4: '线索卡 #4 — 发药闭环',
  summary: '断点全景汇总',
  done: '检测完成',
};

export type TUIEngineAction = 'continue' | 'back' | 'exit' | 'toggle-llm';

export interface TUIEngineOptions {
  skipLLM?: boolean;
  noColor?: boolean;
  /** 可注入的 readline Interface（用于测试或自定义 I/O） */
  rl?: Interface;
}

// ============================================================
// TUIEngine - 分步交互引擎
// ============================================================

export class TUIEngine {
  private currentStep: TUIStep = 'pending';
  private history: TUIStep[] = ['pending'];
  private stepResults: ChainStepResult[] = [];
  private skipLLM: boolean;
  protected rl: Interface;

  /** 步骤渲染回调（由 step1-view~step4-view 注册） */
  private onStepRender: ((step: TUIStep, result?: ChainStepResult) => void) | null = null;
  /** 汇总屏渲染回调（由 summary-view 注册） */
  private onSummaryRender: (() => void) | null = null;

  constructor(options: TUIEngineOptions = {}) {
    this.skipLLM = options.skipLLM ?? false;
    this.rl =
      options.rl ??
      createInterface({
        input: process.stdin,
        output: process.stdout,
      });
  }

  // ----------------------------------------------------------
  // 回调注册
  // ----------------------------------------------------------

  /** 注册各步骤的渲染回调 */
  onStep(
    callback: (step: TUIStep, result?: ChainStepResult) => void,
  ): void {
    this.onStepRender = callback;
  }

  /** 注册汇总屏的渲染回调 */
  onSummary(callback: () => void): void {
    this.onSummaryRender = callback;
  }

  // ----------------------------------------------------------
  // 数据注入
  // ----------------------------------------------------------

  /** 注入 ChainRunner 的逐步检测结果 */
  setStepResults(results: ChainStepResult[]): void {
    this.stepResults = results;
  }

  // ----------------------------------------------------------
  // 状态查询
  // ----------------------------------------------------------

  getCurrentStep(): TUIStep {
    return this.currentStep;
  }

  getHistory(): TUIStep[] {
    return [...this.history];
  }

  isLLMSkipped(): boolean {
    return this.skipLLM;
  }

  // ----------------------------------------------------------
  // 状态机 - 前进
  // ----------------------------------------------------------

  /** 计算下一步 */
  private getNextStep(): TUIStep | null {
    const idx = STEP_ORDER.indexOf(this.currentStep);
    if (idx < 0 || idx >= STEP_ORDER.length - 1) return null;
    return STEP_ORDER[idx + 1];
  }

  /** 前进到下一步（同步状态迁移 + 渲染） */
  advanceToNext(): boolean {
    const next = this.getNextStep();
    if (!next) return false;

    this.currentStep = next;
    this.history.push(next);
    this.renderTransition(next);

    if (next !== 'done' && next !== 'summary') {
      const stepIndex = STEP_ORDER.indexOf(next) - 1;
      this.onStepRender?.(next, this.stepResults[stepIndex]);
    } else if (next === 'summary') {
      this.onSummaryRender?.();
    }

    return true;
  }

  // ----------------------------------------------------------
  // 状态机 - 回退
  // ----------------------------------------------------------

  /** 获取可回溯的上一个合理步骤（跳过 pending 和 done） */
  private getPreviousStep(): TUIStep | null {
    if (this.history.length < 2) return null;
    for (let i = this.history.length - 2; i >= 0; i--) {
      const prev = this.history[i];
      if (prev !== 'pending' && prev !== 'done') return prev;
    }
    return null;
  }

  /** 当前步骤是否可以回退 */
  canGoBack(): boolean {
    const prev = this.getPreviousStep();
    return prev !== null && prev !== this.currentStep;
  }

  /** 回退到上一步（同步状态回退 + 渲染） */
  goBack(): boolean {
    const prev = this.getPreviousStep();
    if (!prev) return false;

    // 从历史中回溯到上一步
    while (
      this.history.length > 0 &&
      this.history[this.history.length - 1] !== prev
    ) {
      this.history.pop();
    }
    this.currentStep = prev;

    console.log(chalk.yellow(`\n  ← 已回到上一步: ${STEP_LABELS[prev]}\n`));

    if (prev !== 'pending' && prev !== 'done') {
      if (prev === 'summary') {
        this.onSummaryRender?.();
      } else {
        const stepIndex = STEP_ORDER.indexOf(prev) - 1;
        this.onStepRender?.(prev, this.stepResults[stepIndex]);
      }
    }

    return true;
  }

  // ----------------------------------------------------------
  // 渲染
  // ----------------------------------------------------------

  /** 渲染步骤间过渡（分隔线 + 步骤标题） */
  renderTransition(toStep: TUIStep): void {
    const SEP = '─'.repeat(56);
    console.log('');
    console.log(chalk.cyan(SEP));
    console.log(chalk.bold.cyan(`  ▶ ${STEP_LABELS[toStep]}`));
    console.log(chalk.cyan(SEP));
    if (toStep === 'done') {
      console.log(chalk.green('\n  ✓ 全部分析已完成！\n'));
    }
  }

  /** 渲染步骤底部的按键提示 */
  renderStepHint(): void {
    if (this.currentStep === 'done' || this.currentStep === 'pending') return;

    const hints: string[] = [];
    hints.push('回车继续');
    if (this.canGoBack()) hints.push('B 回退');
    hints.push('Q 退出');
    if (!this.skipLLM) hints.push('L 切换LLM辅助');

    console.log('');
    console.log(chalk.gray('  ── ' + hints.join(' | ')));
  }

  // ----------------------------------------------------------
  // 输入处理
  // ----------------------------------------------------------

  /** 等待用户输入一行 */
  async waitForLine(): Promise<string> {
    return new Promise<string>((resolve) => {
      this.rl.once('line', (line: string) => {
        resolve(line.trim().toLowerCase());
      });
    });
  }

  /** 解析用户输入行，返回动作类型 */
  async processInput(line: string): Promise<TUIEngineAction> {
    const input = line.trim().toLowerCase();
    if (input === 'q' || input === 'quit' || input === 'exit') {
      return 'exit';
    }
    if (input === 'b' || input === 'back') {
      return this.canGoBack() ? 'back' : 'continue';
    }
    if (input === 'l' || input === 'llm') {
      this.skipLLM = !this.skipLLM;
      const status = this.skipLLM ? '关闭' : '开启';
      console.log(chalk.yellow(`  LLM辅助已${status}`));
      return 'toggle-llm';
    }
    return 'continue';
  }

  // ----------------------------------------------------------
  // 交互循环
  // ----------------------------------------------------------

  /** 启动交互引擎（显示欢迎信息，等待 Enter 后开始） */
  async start(): Promise<void> {
    this.renderTransition('pending');
    console.log(chalk.gray('  按 Enter 开始排查...'));
    await this.waitForLine();
    this.advanceToNext();
  }

  /** 在每一步后等待用户操作，返回下一步动作 */
  async waitForAction(): Promise<'continue' | 'back' | 'exit'> {
    while (true) {
      const line = await this.waitForLine();
      const result = await this.processInput(line);
      switch (result) {
        case 'exit':
          console.log(chalk.gray('\n  检测已退出。\n'));
          this.cleanup();
          return 'exit';
        case 'back':
          await this.goBack();
          continue; // 回退后继续等待输入
        case 'continue':
          return 'continue';
        case 'toggle-llm':
          this.renderStepHint();
          continue; // 切换 LLM 后继续等待输入
      }
    }
  }

  // ----------------------------------------------------------
  // 资源清理
  // ----------------------------------------------------------

  /** 关闭 readline 接口 */
  cleanup(): void {
    this.rl.close();
  }
}
