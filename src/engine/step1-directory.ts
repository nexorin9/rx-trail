import {
  DrugEntry,
  DirectoryCheckResult,
  BreakpointResult,
} from '../types/index.js';

/**
 * 执行线索链第一环：检测药品在医保目录中的状态
 *
 * 检测维度：
 * 1. 药品是否在目录中（drugCode 匹配）
 * 2. 目录是否在有效期内（expiryDate vs 当前日期）
 * 3. 是否标注双通道（dualChannel）
 * 4. 目录版本是否最新（catalogVersion vs 目录最新版本）
 *
 * @param drugCode 药品医保编码
 * @param directory 医保目录列表（由 generateDirectory() 生成）
 * @param referenceDate 参考日期，默认为当天（用于判断有效期）
 * @returns 结构化目录检测结果
 */
export function checkDirectory(
  drugCode: string,
  directory: DrugEntry[],
  referenceDate?: Date,
): DirectoryCheckResult {
  const refDate = referenceDate ?? new Date();
  const drug = directory.find((d) => d.drugCode === drugCode);
  const breakpoints: BreakpointResult[] = [];

  // ---------- 1. 药品是否在目录中 ----------
  if (!drug) {
    breakpoints.push({
      stage: 'directory',
      breakpointType: 'directory-missing',
      severity: 'critical',
      description: `药品编码 ${drugCode} 未在医保目录中查询到记录，可能为目录外药品或编码录入错误`,
      responsibleDepartment: '医保办',
      suggestedAction:
        '核实药品编码是否正确，确认该药品是否为新进国谈药尚未录入目录，联系医保办更新目录',
    });

    return {
      stage: 'directory',
      drugCode,
      drugName: '未知',
      inDirectory: false,
      dualChannel: false,
      catalogVersion: 'N/A',
      validCatalog: false,
      breakpoints,
    };
  }

  // ---------- 2. 目录有效期检测 ----------
  const isExpired =
    drug.expiryDate !== null && new Date(drug.expiryDate) < refDate;

  if (isExpired) {
    breakpoints.push({
      stage: 'directory',
      breakpointType: 'directory-expired',
      severity: 'critical',
      description: `药品「${drug.drugName}」目录有效期已于 ${drug.expiryDate} 截止，已不可按国谈药报销`,
      responsibleDepartment: '医保办',
      suggestedAction: `核实该药品是否已续约新版医保目录；若已续约请更新目录版本；未续约则须启动备案采购流程`,
    });
  }

  // ---------- 3. 目录版本检测 ----------
  // 获取目录中最新的版本号
  const latestVersion = directory.reduce<string>((latest, d) => {
    return d.catalogVersion > latest ? d.catalogVersion : latest;
  }, '');

  const isLatestVersion = drug.catalogVersion === latestVersion;

  if (!isLatestVersion && !isExpired) {
    breakpoints.push({
      stage: 'directory',
      breakpointType: 'catalog-version-mismatch',
      severity: 'major',
      description: `药品「${drug.drugName}」目录版本为 ${drug.catalogVersion}，而最新目录版本为 ${latestVersion}，可能需要更新`,
      responsibleDepartment: '信息科',
      suggestedAction: `检查目录版本是否一致；若为旧版未更新，联系信息科同步最新目录`,
    });
  }

  // ---------- 4. 双通道标识检测 ----------
  if (!drug.dualChannel && !isExpired) {
    breakpoints.push({
      stage: 'directory',
      breakpointType: 'not-dual-channel',
      severity: 'major',
      description: `药品「${drug.drugName}」未标注双通道，患者无法在定点零售药店购药报销，可能影响外配处方流转`,
      responsibleDepartment: '医保办',
      suggestedAction:
        '核实该药品是否具备双通道资质；若具备请联系信息科在HIS目录中更新双通道标识',
    });
  }

  return {
    stage: 'directory',
    drugCode: drug.drugCode,
    drugName: drug.drugName,
    inDirectory: true,
    dualChannel: drug.dualChannel,
    catalogVersion: drug.catalogVersion,
    validCatalog: !isExpired && isLatestVersion,
    breakpoints,
  };
}
