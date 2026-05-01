import {
  DispenseRecord,
  DispenseCheckResult,
  BreakpointResult,
} from '../types/index.js';

/**
 * 执行线索链第四环：检测处方发药闭环情况
 *
 * 检测维度：
 * 1. 处方是否已发药（是否存在对应发药记录）
 * 2. 患者是否已取药（pickupStatus）
 * 3. 发药到取药延迟（dispenseDate → pickupDate 时间差）
 * 4. 发药闭环完成率
 *
 * @param prescriptionIds 需发药的处方ID列表
 * @param dispenses 全量发药记录
 * @param referenceDate 参考日期，默认为当天
 * @returns 结构化发药闭环检测结果
 */
export function checkDispense(
  prescriptionIds: string[],
  dispenses: DispenseRecord[],
  referenceDate?: Date,
): DispenseCheckResult {
  const refDate = referenceDate ?? new Date();
  const breakpoints: BreakpointResult[] = [];

  // 过滤出发药记录中匹配给定处方ID的部分
  const relevantDispenses = dispenses.filter((d) =>
    prescriptionIds.includes(d.prescriptionId),
  );

  const totalPrescriptions = prescriptionIds.length;

  // ---------- 边界：无处方需检测 ----------
  if (totalPrescriptions === 0) {
    return {
      stage: 'dispense',
      totalPrescriptions: 0,
      completedDispenseCount: 0,
      completionRate: 0,
      pendingPickupIds: [],
      avgDispenseDelayHours: null,
      breakpoints: [],
    };
  }

  // ---------- 1. 完整无发药记录 ----------
  if (relevantDispenses.length === 0) {
    breakpoints.push({
      stage: 'dispense',
      breakpointType: 'partial-dispense',
      severity: 'critical',
      description: `所有 ${totalPrescriptions} 条关联处方均无发药记录，处方闭环完全断裂，患者无法获得药品`,
      responsibleDepartment: '药剂科',
      suggestedAction:
        '立即核查药房是否收到处方信息；检查HIS发药接口是否正常；联系信息科排查系统对接问题',
    });

    return {
      stage: 'dispense',
      totalPrescriptions,
      completedDispenseCount: 0,
      completionRate: 0,
      pendingPickupIds: [...prescriptionIds],
      avgDispenseDelayHours: null,
      breakpoints,
    };
  }

  // ---------- 2. 状态分类统计 ----------
  const pickedUp = relevantDispenses.filter((d) => d.pickupStatus === 'picked-up');
  const notPicked = relevantDispenses.filter((d) => d.pickupStatus === 'not-picked');
  const pending = relevantDispenses.filter((d) => d.pickupStatus === 'pending');

  const completedDispenseCount = pickedUp.length;

  const completionRate =
    totalPrescriptions > 0
      ? parseFloat((completedDispenseCount / totalPrescriptions).toFixed(2))
      : 0;

  const pendingPickupIds = [
    ...notPicked.map((d) => d.prescriptionId),
    ...pending.map((d) => d.prescriptionId),
  ];

  // ---------- 3. 平均发药→取药延迟 ----------
  let avgDispenseDelayHours: number | null = null;
  if (pickedUp.length > 0) {
    const delays = pickedUp.map((d) => {
      if (d.pickupDate) {
        return (
          (new Date(d.pickupDate).getTime() - new Date(d.dispenseDate).getTime()) /
          (1000 * 60 * 60)
        );
      }
      return 0;
    });
    avgDispenseDelayHours = parseFloat(
      (delays.reduce((a, b) => a + b, 0) / delays.length).toFixed(1),
    );
  }

  // ---------- 4. 断点生成 ----------

  const notPickedRatio =
    totalPrescriptions > 0 ? pendingPickupIds.length / totalPrescriptions : 0;

  // 4a. 未取药比例过高
  if (notPickedRatio >= 0.8) {
    breakpoints.push({
      stage: 'dispense',
      breakpointType: 'not-picked-up',
      severity: 'critical',
      description: `发药闭环完成率仅 ${(completionRate * 100).toFixed(0)}%（${completedDispenseCount}/${totalPrescriptions}），${pendingPickupIds.length} 条处方未完成取药，大量患者未能获得药品`,
      responsibleDepartment: '药剂科',
      suggestedAction:
        '排查未取药原因：是否药品未到货、患者未接到通知、外配渠道不畅；启动电话通知患者取药流程',
    });
  } else if (notPickedRatio >= 0.3) {
    breakpoints.push({
      stage: 'dispense',
      breakpointType: 'not-picked-up',
      severity: 'major',
      description: `${completedDispenseCount}/${totalPrescriptions} 处方完成闭环，闭环率 ${(completionRate * 100).toFixed(0)}%，${pendingPickupIds.length} 条暂未取药需关注`,
      responsibleDepartment: '药房',
      suggestedAction:
        '核查未取药处方清单，按患者联系方式通知取药；评估是否需要延长发药窗口时间',
    });
  } else if (notPickedRatio > 0) {
    breakpoints.push({
      stage: 'dispense',
      breakpointType: 'not-picked-up',
      severity: 'minor',
      description: `${pendingPickupIds.length} 条处方尚未取药（共 ${totalPrescriptions} 条），闭环率 ${(completionRate * 100).toFixed(0)}%，建议关注`,
      responsibleDepartment: '药房',
      suggestedAction: '留意未取药处方，按需通知患者取药',
    });
  }

  // 4b. 发药到取药延迟
  const DELAY_MAJOR = 72; // 小时
  const DELAY_MINOR = 24; // 小时

  if (avgDispenseDelayHours !== null && avgDispenseDelayHours > DELAY_MAJOR) {
    breakpoints.push({
      stage: 'dispense',
      breakpointType: 'dispense-delayed',
      severity: 'major',
      description: `平均发药到取药延迟 ${avgDispenseDelayHours} 小时（阈值 ${DELAY_MAJOR}h），可能影响患者用药依从性`,
      responsibleDepartment: '药房',
      suggestedAction:
        '优化发药流程减少等待时间；对有特殊储存要求的药品优先处理',
    });
  } else if (
    avgDispenseDelayHours !== null &&
    avgDispenseDelayHours > DELAY_MINOR
  ) {
    breakpoints.push({
      stage: 'dispense',
      breakpointType: 'dispense-delayed',
      severity: 'minor',
      description: `平均发药到取药延迟 ${avgDispenseDelayHours} 小时（阈值 ${DELAY_MINOR}h），在可接受范围内但仍有优化空间`,
      responsibleDepartment: '药房',
      suggestedAction: '关注高峰时段发药窗口等待时间；优化取药通知流程',
    });
  }

  // 4c. 部分闭环（有发药记录但处方位未全覆盖）
  const dispensedCount = relevantDispenses.length;
  if (dispensedCount < totalPrescriptions && dispensedCount > 0) {
    breakpoints.push({
      stage: 'dispense',
      breakpointType: 'partial-dispense',
      severity: 'major',
      description: `${totalPrescriptions - dispensedCount}/${totalPrescriptions} 条处方有发药记录但患者未取药（部分闭环），闭环完成率 ${(completionRate * 100).toFixed(0)}%`,
      responsibleDepartment: '药剂科',
      suggestedAction:
        '逐一核查未闭环处方，联系患者确认取药意愿；若患者放弃取药，记录原因并反馈医务科',
    });
  }

  return {
    stage: 'dispense',
    totalPrescriptions,
    completedDispenseCount,
    completionRate,
    pendingPickupIds,
    avgDispenseDelayHours,
    breakpoints,
  };
}
