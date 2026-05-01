import {
  InventoryRecord,
  InventoryCheckResult,
  BreakpointResult,
} from '../types/index.js';

/**
 * 执行线索链第二环：检测药品在药库中的库存状态
 *
 * 检测维度：
 * 1. 库存记录是否存在（drugCode 匹配）
 * 2. 库存量是否充足（stockQuantity > 0）
 * 3. 有效期是否临近或已过期（expirationDate vs 参考日期）
 * 4. 在途采购是否延迟（expectedArrivalDate vs 参考日期）
 *
 * @param drugCode 药品编码
 * @param inventory 库存台账列表
 * @param referenceDate 参考日期，默认为当天
 * @returns 结构化库存检测结果
 */
export function checkInventory(
  drugCode: string,
  inventory: InventoryRecord[],
  referenceDate?: Date,
): InventoryCheckResult {
  const refDate = referenceDate ?? new Date();
  const record = inventory.find((r) => r.drugCode === drugCode);
  const breakpoints: BreakpointResult[] = [];

  // ---------- 1. 库存记录是否存在 ----------
  if (!record) {
    breakpoints.push({
      stage: 'inventory',
      breakpointType: 'out-of-stock',
      severity: 'critical',
      description: `药品编码 ${drugCode} 未在药房库存台账中找到任何记录，可能从未采购或库存数据缺失`,
      responsibleDepartment: '药剂科',
      suggestedAction:
        '核实该药品是否为本院常备药品；若目录中有但药库无记录，请启动首轮采购流程',
    });

    return {
      stage: 'inventory',
      drugCode,
      availableStock: 0,
      stockStatus: 'out-of-stock',
      expiryStatus: 'normal',
      estimatedRestockDays: null,
      breakpoints,
    };
  }

  // ---------- 2. 库存量检测 ----------
  const isOutOfStock =
    record.stockStatus === 'out-of-stock' || record.stockQuantity <= 0;

  if (isOutOfStock) {
    breakpoints.push({
      stage: 'inventory',
      breakpointType: 'out-of-stock',
      severity: 'critical',
      description: `药品「${record.drugName}」库存量为 ${record.stockQuantity}，已缺货，可能影响临床用药`,
      responsibleDepartment: '药剂科',
      suggestedAction:
        record.inTransitQuantity > 0
          ? `该药品已有 ${record.inTransitQuantity} 单位在途采购中，预计 ${record.expectedArrivalDate ?? '近期'} 到货，请跟进入库并及时更新库存台账`
          : '请立即启动采购流程，联系供应商紧急供货，并评估是否需要临时备案采购',
    });
  }

  // ---------- 3. 效期检测 ----------
  const expiryDate = new Date(record.expirationDate);
  const daysUntilExpiry = Math.ceil(
    (expiryDate.getTime() - refDate.getTime()) / (1000 * 60 * 60 * 24),
  );

  if (daysUntilExpiry < 0) {
    // 已过期
    breakpoints.push({
      stage: 'inventory',
      breakpointType: 'expiry-imminent',
      severity: 'critical',
      description: `药品「${record.drugName}」有效期已于 ${record.expirationDate} 过期，剩余 ${-daysUntilExpiry} 天，不可使用`,
      responsibleDepartment: '药剂科',
      suggestedAction:
        '立即下架并启动过期药品报废流程；更换同品规有效期内批次；评估是否需要重新采购',
    });
  } else if (daysUntilExpiry <= 90) {
    // 90天内到期
    breakpoints.push({
      stage: 'inventory',
      breakpointType: 'expiry-imminent',
      severity: 'major',
      description: `药品「${record.drugName}」有效期至 ${record.expirationDate}，仅剩 ${daysUntilExpiry} 天，需关注近效期管理`,
      responsibleDepartment: '药剂科',
      suggestedAction:
        '优先使用近效期批次，控制单次采购量避免浪费；通知临床科室优先消耗该批次',
    });
  }

  // ---------- 4. 在途延迟检测 ----------
  if (
    record.stockStatus === 'in-transit' &&
    record.expectedArrivalDate !== null
  ) {
    const arrivalDate = new Date(record.expectedArrivalDate);
    if (arrivalDate < refDate) {
      breakpoints.push({
        stage: 'inventory',
        breakpointType: 'in-transit-delayed',
        severity: 'major',
        description: `药品「${record.drugName}」预计到货日期 ${record.expectedArrivalDate} 已过，在途 ${record.inTransitQuantity} 单位尚未入库`,
        responsibleDepartment: '药剂科',
        suggestedAction:
          '联系供应商确认延迟原因及最新到货时间；评估是否需要临时从其他医院调拨或启动替代药品方案',
      });
    } else {
      // 在途未延迟，只需要 info 级别的观察
      const daysUntilArrival = Math.ceil(
        (arrivalDate.getTime() - refDate.getTime()) / (1000 * 60 * 60 * 24),
      );
      breakpoints.push({
        stage: 'inventory',
        breakpointType: 'in-transit-delayed',
        severity: 'info',
        description: `药品「${record.drugName}」在途 ${record.inTransitQuantity} 单位，预计 ${daysUntilArrival} 天后（${record.expectedArrivalDate}）到货，需关注入库进度`,
        responsibleDepartment: '药剂科',
        suggestedAction: '在预计到货日期跟进入库，确认到货数量与在途量一致',
      });
    }
  }

  // ---------- 5. 库存量过低预警（非缺货但低于安全阈值） ----------
  if (
    !isOutOfStock &&
    record.stockStatus === 'normal' &&
    record.stockQuantity > 0 &&
    record.stockQuantity < 30 &&
    !breakpoints.some((bp) => bp.breakpointType === 'out-of-stock')
  ) {
    breakpoints.push({
      stage: 'inventory',
      breakpointType: 'out-of-stock',
      severity: 'minor',
      description: `药品「${record.drugName}」库存仅剩 ${record.stockQuantity} 单位，低于建议安全库存（30 单位），需关注补货`,
      responsibleDepartment: '药剂科',
      suggestedAction:
        '评估是否需要启动补货流程；建议设置自动提醒阈值以防临床断供',
    });
  }

  // ---------- 计算过期状态 ----------
  let expiryStatus: 'normal' | 'imminent' | 'expired';
  if (daysUntilExpiry < 0) {
    expiryStatus = 'expired';
  } else if (daysUntilExpiry <= 90) {
    expiryStatus = 'imminent';
  } else {
    expiryStatus = 'normal';
  }

  // ---------- 计算预计补货天数 ----------
  let estimatedRestockDays: number | null = null;
  if (record.stockStatus === 'in-transit' && record.expectedArrivalDate) {
    const arrival = new Date(record.expectedArrivalDate);
    const diff = Math.ceil(
      (arrival.getTime() - refDate.getTime()) / (1000 * 60 * 60 * 24),
    );
    estimatedRestockDays = Math.max(0, diff);
  }

  return {
    stage: 'inventory',
    drugCode: record.drugCode,
    availableStock: record.stockQuantity,
    stockStatus: record.stockStatus,
    expiryStatus,
    estimatedRestockDays,
    breakpoints,
  };
}
