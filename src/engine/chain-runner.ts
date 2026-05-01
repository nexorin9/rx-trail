import {
  DrugEntry,
  InventoryRecord,
  PrescriptionRecord,
  DispenseRecord,
  DirectoryCheckResult,
  InventoryCheckResult,
  PrescriptionCheckResult,
  DispenseCheckResult,
  ChainStep,
  ChainResult,
  Severity,
} from '../types/index.js';
import { checkDirectory } from './step1-directory.js';
import { checkInventory } from './step2-inventory.js';
import { checkPrescription } from './step3-prescription.js';
import { checkDispense } from './step4-dispense.js';

export interface ChainContext {
  drugCode: string;
  directory: DrugEntry[];
  inventory: InventoryRecord[];
  prescriptions: PrescriptionRecord[];
  dispenses: DispenseRecord[];
  referenceDate?: Date;
}

export interface ChainStepResult {
  stepIndex: number;
  stepName: string;
  result: ChainStep;
  hasCriticalBreakpoint: boolean;
}

/**
 * ChainRunner — 线索链串联引擎
 *
 * 按 目录→库存→处方→发药 四步依次执行检测，每步以上一步结果为上下文。
 * 若某步检测到严重断点（critical），记录标志供调用方决定是否继续。
 */
export class ChainRunner {
  private context: ChainContext;
  private stepResults: ChainStepResult[] = [];

  constructor(context: ChainContext) {
    this.context = context;
  }

  /** 执行完整线索链，返回汇总结果 */
  run(): ChainResult {
    const startTime = Date.now();
    this.stepResults = [];

    // Step 1: 目录状态
    const dirResult = checkDirectory(
      this.context.drugCode,
      this.context.directory,
      this.context.referenceDate,
    );
    this.stepResults.push({
      stepIndex: 1,
      stepName: '目录状态',
      result: dirResult,
      hasCriticalBreakpoint: this.hasCritical(dirResult.breakpoints),
    });

    // Step 2: 库存匹配
    const invResult = checkInventory(
      this.context.drugCode,
      this.context.inventory,
      this.context.referenceDate,
    );
    this.stepResults.push({
      stepIndex: 2,
      stepName: '库存状态',
      result: invResult,
      hasCriticalBreakpoint: this.hasCritical(invResult.breakpoints),
    });

    // Step 3: 处方链路
    const prescResult = checkPrescription(
      this.context.drugCode,
      this.context.prescriptions,
      this.context.referenceDate,
    );
    this.stepResults.push({
      stepIndex: 3,
      stepName: '处方状态',
      result: prescResult,
      hasCriticalBreakpoint: this.hasCritical(prescResult.breakpoints),
    });

    // Step 4: 发药闭环 — 需要 Step 3 上下文中的处方 ID 列表
    // 从原始处方记录中筛选出该药品的处方ID，传给发药检测
    const drugPrescriptionIds = this.context.prescriptions
      .filter((p) => p.drugCode === this.context.drugCode)
      .map((p) => p.prescriptionId);

    const dispResult = checkDispense(
      drugPrescriptionIds,
      this.context.dispenses,
      this.context.referenceDate,
    );
    this.stepResults.push({
      stepIndex: 4,
      stepName: '发药闭环',
      result: dispResult,
      hasCriticalBreakpoint: this.hasCritical(dispResult.breakpoints),
    });

    // 汇总所有断点
    const allBreakpoints = this.stepResults.flatMap(
      (sr) => sr.result.breakpoints,
    );

    // 严重性分布统计
    const severityCounts: Record<Severity, number> = {
      critical: 0,
      major: 0,
      minor: 0,
      info: 0,
    };
    for (const bp of allBreakpoints) {
      severityCounts[bp.severity]++;
    }

    const durationMs = Date.now() - startTime;

    return {
      drugCode: this.context.drugCode,
      steps: this.stepResults.map((sr) => sr.result),
      allBreakpoints,
      severityCounts,
      durationMs,
    };
  }

  /** 获取各步骤结果（用于交互式场景中的逐步骤呈现） */
  getStepResults(): ChainStepResult[] {
    return [...this.stepResults];
  }

  /** 检查某步是否有严重断点 */
  private hasCritical(breakpoints: { severity: Severity }[]): boolean {
    return breakpoints.some((bp) => bp.severity === 'critical');
  }
}
