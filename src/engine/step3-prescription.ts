import {
  PrescriptionRecord,
  PrescriptionCheckResult,
  BreakpointResult,
} from '../types/index.js';

/**
 * 执行线索链第三环：检测药品的处方开具情况
 *
 * 检测维度：
 * 1. 是否有近期处方（drugCode 匹配的处方记录）
 * 2. 开方科室分布（哪些科室开具了该药品）
 * 3. 是否存在外配处方（prescriptionType === 'external'）
 * 4. 处方量趋势（近期 vs 历史对比）
 *
 * @param drugCode 药品编码
 * @param prescriptions 处方记录列表
 * @param referenceDate 参考日期，默认为当天
 * @returns 结构化处方检测结果
 */
export function checkPrescription(
  drugCode: string,
  prescriptions: PrescriptionRecord[],
  referenceDate?: Date,
): PrescriptionCheckResult {
  const refDate = referenceDate ?? new Date();
  const refDateMs = refDate.getTime();
  const drugPrescriptions = prescriptions.filter(
    (p) => p.drugCode === drugCode,
  );
  const breakpoints: BreakpointResult[] = [];

  // ---------- 1. 是否有处方记录 ----------
  if (drugPrescriptions.length === 0) {
    breakpoints.push({
      stage: 'prescription',
      breakpointType: 'no-prescription',
      severity: 'critical',
      description: `药品编码 ${drugCode} 在系统中无任何处方记录，临床可能从未使用或信息系统未接入处方数据`,
      responsibleDepartment: '医务科',
      suggestedAction:
        '核实该药品是否在临床使用中；若已使用但无记录，请检查HIS处方接口是否对接；若确实未使用，评估是否有必要纳入医院用药目录',
    });

    return {
      stage: 'prescription',
      drugCode,
      monthlyPrescriptionCount: 0,
      prescribingDepartments: [],
      hasExternalPrescription: false,
      trend: 'none',
      breakpoints,
    };
  }

  // ---------- 2. 计算时间窗口 ----------
  const withinDays = (dateStr: string, days: number): boolean => {
    const d = new Date(dateStr).getTime();
    const diffDays = (refDateMs - d) / (1000 * 60 * 60 * 24);
    return diffDays >= 0 && diffDays <= days;
  };

  // 近30天处方
  const recentPrescriptions = drugPrescriptions.filter((p) =>
    withinDays(p.prescriptionDate, 30),
  );
  // 30-60天前的处方（用于趋势对比）
  const priorPrescriptions = drugPrescriptions.filter((p) => {
    const d = new Date(p.prescriptionDate).getTime();
    const diffDays = (refDateMs - d) / (1000 * 60 * 60 * 24);
    return diffDays > 30 && diffDays <= 60;
  });

  // ---------- 3. 统计基础指标 ----------
  const monthlyCount = recentPrescriptions.length;
  const departments = [
    ...new Set(drugPrescriptions.map((p) => p.department)),
  ];
  const externalPrescriptions = drugPrescriptions.filter(
    (p) => p.prescriptionType === 'external',
  );
  const hasExternal = externalPrescriptions.length > 0;

  // ---------- 4. 处方量趋势 ----------
  const priorCount = priorPrescriptions.length;
  let trend: 'up' | 'down' | 'stable' | 'none';

  if (monthlyCount === 0 && priorCount === 0) {
    trend = 'stable'; // 两个周期均无处方，稳定零处方
  } else if (monthlyCount === 0 && priorCount > 0) {
    trend = 'down';
  } else if (priorCount === 0) {
    trend = 'up';
  } else {
    const ratio = monthlyCount / priorCount;
    if (ratio < 0.5) {
      trend = 'down';
    } else if (ratio > 1.5) {
      trend = 'up';
    } else {
      trend = 'stable';
    }
  }

  // ---------- 5. 断点生成 ----------

  // 5a. 近期无处方但历史有 —— 处方量下降断点
  if (monthlyCount === 0 && drugPrescriptions.length > 0) {
    breakpoints.push({
      stage: 'prescription',
      breakpointType: 'prescription-declining',
      severity: 'major',
      description: `药品近30天无任何处方记录（历史共有 ${drugPrescriptions.length} 条处方），可能临床已停用或处方转向其他替代药品`,
      responsibleDepartment: '医务科',
      suggestedAction:
        '核实临床是否仍在用该药品；若已停用，评估是否需从医院用药目录中剔除；若仍在使用，检查HIS处方录入接口是否异常',
    });
  } else if (trend === 'down' && monthlyCount > 0) {
    breakpoints.push({
      stage: 'prescription',
      breakpointType: 'prescription-declining',
      severity: 'minor',
      description: `药品处方量呈下降趋势（近30天 ${monthlyCount} 条 vs 前30天 ${priorCount} 条），需关注是否因替代药品或临床路径变更导致`,
      responsibleDepartment: '医务科',
      suggestedAction:
        '了解临床科室用药偏好变化；评估是否需要加强该药品的临床推广或教学',
    });
  }

  // 5b. 仅外配处方
  if (monthlyCount > 0 && hasExternal) {
    const externalRatio = externalPrescriptions.length / drugPrescriptions.length;
    if (externalRatio > 0.8) {
      breakpoints.push({
        stage: 'prescription',
        breakpointType: 'prescription-only-external',
        severity: 'major',
        description: `药品处方中外配比例高达 ${(externalRatio * 100).toFixed(0)}%，院内实际使用率低，双通道落地效果待评估`,
        responsibleDepartment: '医保办',
        suggestedAction:
          '评估药品双通道落地情况；若院内具备用药条件，建议引导患者优先使用院内药品；若院内不具备条件，确保外配渠道畅通',
      });
    }
  }

  // 5c. 开方科室过于单一（信息级观察）
  if (monthlyCount > 0 && departments.length === 1 && drugPrescriptions.length >= 10) {
    breakpoints.push({
      stage: 'prescription',
      breakpointType: 'prescription-only-external',
      severity: 'info',
      description: `药品仅由「${departments[0]}」一个科室开方，可关注是否其他科室有潜在使用需求`,
      responsibleDepartment: '医务科',
      suggestedAction:
        '了解药品适应症是否跨科室；若有跨科室适应症，建议向相关科室进行用药宣教',
    });
  }

  return {
    stage: 'prescription',
    drugCode,
    monthlyPrescriptionCount: monthlyCount,
    prescribingDepartments: departments,
    hasExternalPrescription: hasExternal,
    trend,
    breakpoints,
  };
}
