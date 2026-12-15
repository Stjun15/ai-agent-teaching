/**
 * 合作档位的单一真源
 *
 * 定价页展示的三档、学员账号里持久化的 `students.plan`、报告解锁门控，
 * 都从这一份定义取值——避免「页面写一套、后端判一套」的口径漂移。
 *
 * 纪律（与 `docs/商业价值*.md` 一致）：
 * - 价格是**建议价**（成本加成测算），不是标价、不是已实现收入；
 * - 能力项只写当前代码**真实具备**的：模型档位由部署方 env 配置、
 *   图片上传全档支持、报告解锁是本档位真正实现的差异；
 * - 未实现能力（在线支付、班级管理、多租户）统一标「规划中」，不冒充已交付。
 *
 * 本文件被 Server Component（定价页 / 报告 API）与 Client Component
 * （档位切换器）同时引用，因此只放纯数据与纯函数，不引入任何 node 依赖。
 */

/** 档位标识。与数据库 `students.plan` 的取值逐字一致。 */
export const PLAN_IDS = ["personal", "institution", "enterprise"] as const;

export type PlanId = (typeof PLAN_IDS)[number];

/**
 * 需要激活码开通的档位。
 *
 * 个人档免费，不进这张表；机构 / 企业档付款后由运营方发一次性激活码。
 * 发码脚本、兑换 API、定价页 UI 都从这里取，避免「页面可点、后端不认」。
 */
export const ACTIVATABLE_PLAN_IDS = ["institution", "enterprise"] as const;

export type ActivatablePlanId = (typeof ACTIVATABLE_PLAN_IDS)[number];

/** 判断是否是可用激活码开通的付费档位。 */
export function isActivatablePlanId(
  value: unknown,
): value is ActivatablePlanId {
  return (
    typeof value === "string" &&
    (ACTIVATABLE_PLAN_IDS as readonly string[]).includes(value)
  );
}

/** 默认档位：新注册学员、以及迁移时存量学员都归到个人档。 */
export const DEFAULT_PLAN: PlanId = "personal";

/** 判断任意字符串是否是合法档位（API 入参校验用）。 */
export function isPlanId(value: unknown): value is PlanId {
  return (
    typeof value === "string" && (PLAN_IDS as readonly string[]).includes(value)
  );
}

export interface PlanDefinition {
  id: PlanId;
  /** 展示名，与定价页卡片标题一致。 */
  title: string;
  price: string;
  unit: string;
  detail: string;
  /** 报告解锁范围：报告 API 与报告页据此决定展示哪些区块。 */
  reportScope: string;
  /**
   * 是否解锁「能力评估摘要」区块。
   * 个人档只有自己的成长数据；机构 / 企业档额外看到面向用人方的六维能力画像。
   * 数据仍来自该学员自己的真实掌握度，不编造横向排名或他人数据。
   */
  advancedReport: boolean;
  /** true = 不能自由点选，必须输入一次性激活码开通。 */
  requiresActivation: boolean;
}

/** 三档定义。顺序即定价页卡片与切换器的展示顺序。 */
export const PLANS: readonly PlanDefinition[] = [
  {
    id: "personal",
    title: "个人训练营",
    price: "¥199",
    unit: "建议价 / 人 / 期",
    detail: "面向自学者与小团队，一人一账号，完整走完 12 讲与通关证书。",
    reportScope: "个人学习报告",
    advancedReport: false,
    requiresActivation: false,
  },
  {
    id: "institution",
    title: "机构合作班",
    price: "¥2,999",
    unit: "建议价 / 班 / 期",
    detail:
      "面向培训机构，一个班一台实例，课程与点评随班交付。约合 ¥100 / 人（按 30 人计）。",
    reportScope: "个人学习报告 + 能力画像",
    advancedReport: true,
    requiresActivation: true,
  },
  {
    id: "enterprise",
    title: "企业内训 / 能力评估",
    price: "按项目报价",
    unit: "建议价 / 项目",
    detail:
      "面向企业用人方，用能力报告与可核验证书作为客观依据；范围与人数商议后报价。",
    reportScope: "个人报告 + 能力画像 + 评估摘要",
    advancedReport: true,
    requiresActivation: true,
  },
];

const BY_ID = new Map<PlanId, PlanDefinition>(
  PLANS.map((plan) => [plan.id, plan]),
);

/** 按 id 取档位定义；非法 id 回退默认档，绝不返回 undefined。 */
export function getPlan(id: unknown): PlanDefinition {
  return (isPlanId(id) ? BY_ID.get(id) : undefined) ?? BY_ID.get(DEFAULT_PLAN)!;
}

/**
 * 报告权益：由档位决定、报告 API 下发给前端的最小信息集。
 * 前端不自己算档位能力，只读这里下发的结果，保证前后端同一口径。
 */
export interface PlanEntitlements {
  plan: PlanId;
  planTitle: string;
  reportScope: string;
  advancedReport: boolean;
}

export function entitlementsFor(id: unknown): PlanEntitlements {
  const plan = getPlan(id);
  return {
    plan: plan.id,
    planTitle: plan.title,
    reportScope: plan.reportScope,
    advancedReport: plan.advancedReport,
  };
}

/** 功能对比矩阵的行定义，定价页与验收共用同一份文案。 */
export interface FeatureRow {
  name: string;
  note: string;
  cells: readonly [string, string, string];
  done: boolean;
}

export const FEATURE_ROWS: readonly FeatureRow[] = [
  {
    name: "模型档位",
    note: "部署时经环境变量选高 / 低级模型（非学员自助切换）",
    cells: ["标准档", "可选更高档", "可选更高档"],
    done: true,
  },
  {
    name: "上传图片点评",
    note: "代码截图、报错、作品图交给视觉模型点评；PNG/JPG/WebP/GIF，单张 ≤2MB",
    cells: ["支持", "支持", "支持"],
    done: true,
  },
  {
    name: "学习报告解锁",
    note: "按账号档位决定报告开放范围；个人档看成长数据，机构 / 企业档额外解锁能力画像",
    cells: ["个人报告", "个人 + 能力画像", "个人 + 评估摘要"],
    done: true,
  },
  {
    name: "开通方式",
    note: "付款后由运营方发放一次性激活码；在线支付尚未接入，不宣称已实现",
    cells: ["免费使用", "激活码开通", "激活码开通"],
    done: true,
  },
];
