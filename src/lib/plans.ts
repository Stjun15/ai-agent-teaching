/**
 * 合作档位的单一真源
 *
 * 定价页展示的三档、学员账号里持久化的 `students.plan`、报告解锁门控，
 * 都从这一份定义取值——避免「页面写一套、后端判一套」的口径漂移。
 *
 * 纪律（与 `docs/商业价值*.md` 一致）：
 * - 个人档免费；机构 / 企业档价格是**建议价**（成本加成测算），不是标价、不是已实现收入；
 * - 能力项只写当前代码**真实具备**的：模型档位接入阿里云百炼、上游可随时替换、
 *   图片上传仅机构 / 企业档支持、报告解锁是本档位真正实现的差异；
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

/** 付费档位的高低顺序：用于多次兑换时保留更高的已开通权益。 */
const ACTIVATABLE_PLAN_RANK: Record<ActivatablePlanId, number> = {
  institution: 1,
  enterprise: 2,
};

/** 把库里的 `activated_plan` 收敛为合法付费档；空值 / 脏值一律 null。 */
export function normalizeActivatedPlan(
  value: unknown,
): ActivatablePlanId | null {
  return isActivatablePlanId(value) ? value : null;
}

/** 取多个候选里最高的已开通档位（institution < enterprise）。 */
export function highestActivatedPlan(
  ...values: unknown[]
): ActivatablePlanId | null {
  let best: ActivatablePlanId | null = null;
  for (const value of values) {
    if (!isActivatablePlanId(value)) continue;
    if (
      best === null ||
      ACTIVATABLE_PLAN_RANK[value] > ACTIVATABLE_PLAN_RANK[best]
    ) {
      best = value;
    }
  }
  return best;
}

/**
 * 是否允许把账号保持在目标档位。
 *
 * 档位由激活码决定，开通后固定停留在最高已开通档位：
 * - 个人档：从未开通付费档时保持个人档；
 * - 付费档：只能保持当前已开通的最高档，不允许降级到个人档。
 *
 * 实际可「切换」的目标只有当前档位本身；保留纯函数便于 API 与测试共用口径。
 */
export function canKeepPlan(target: PlanId, currentPlan: PlanId): boolean {
  return target === currentPlan;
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
  /**
   * 企业档额外解锁「能力评估摘要」；机构档只有能力画像，没有汇总判断。
   * 摘要数据仍只来自本人真实掌握度，不与他人比较。
   */
  advancedAssessment: boolean;
  /**
   * 是否允许导出学习报告（PDF / HTML / Markdown）。
   * 个人档可在页面查看自己的报告，但不能带走文件；机构 / 企业档开放导出。
   * 导出在浏览器本地生成，这是体验层门控而非安全边界——只控制入口与引导，
   * 不宣称能阻止拿到报告数据的人自行生成文件。
   */
  canExportReport: boolean;
  /**
   * 是否支持把截图交给视觉模型点评。
   * 个人档不支持识图；机构 / 企业档才开放图片上传与视觉评审管线。
   */
  supportsVision: boolean;
  /**
   * 每一讲允许的 AI 追问次数；`null` = 不限次。
   * 个人档免费但有成本上限，机构 / 企业档不限。
   */
  moduleFollowUpLimit: number | null;
  /** 文本推理模型档位：个人档 flash，机构 / 企业档 pro。 */
  modelTier: "flash" | "pro";
  /** 定价页展示的模型档位名（不暴露具体模型型号）。 */
  modelLabel: string;
  /** true = 不能自由点选，必须输入一次性激活码开通。 */
  requiresActivation: boolean;
}

/** 三档定义。顺序即定价页卡片与切换器的展示顺序。 */
export const PLANS: readonly PlanDefinition[] = [
  {
    id: "personal",
    title: "个人训练营",
    price: "免费",
    unit: "注册即可使用 · 无需激活码",
    detail: "面向自学者与小团队，一人一账号，完整走完 12 讲与通关证书。",
    reportScope: "个人学习报告",
    advancedReport: false,
    advancedAssessment: false,
    canExportReport: false,
    supportsVision: false,
    moduleFollowUpLimit: 5,
    modelTier: "flash",
    modelLabel: "默认模型",
    requiresActivation: false,
  },
  {
    id: "institution",
    title: "机构合作班",
    price: "¥599",
    unit: "建议价 / 班 / 期",
    detail:
      "面向培训机构，一个班一台实例，课程与点评随班交付。约合 ¥20 / 人（按 30 人计）。",
    reportScope: "个人学习报告 + 能力画像",
    advancedReport: true,
    advancedAssessment: false,
    canExportReport: true,
    supportsVision: true,
    moduleFollowUpLimit: null,
    modelTier: "pro",
    modelLabel: "Pro 模型",
    requiresActivation: true,
  },
  {
    id: "enterprise",
    title: "企业内训 / 能力评估",
    price: "¥2,980 起",
    unit: "建议价 / 项目（50 人内）",
    detail:
      "面向企业用人方，用能力报告与可核验证书作为客观依据；50 人内 ¥2,980 起，超出按人数与范围商议。",
    reportScope: "个人报告 + 能力画像 + 评估摘要",
    advancedReport: true,
    advancedAssessment: true,
    canExportReport: true,
    supportsVision: true,
    moduleFollowUpLimit: null,
    modelTier: "pro",
    modelLabel: "Pro 模型",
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
  /** 是否解锁企业档的能力评估摘要。 */
  advancedAssessment: boolean;
  /** 是否允许导出 PDF / HTML / Markdown。个人档关闭，点击给出开通引导。 */
  canExportReport: boolean;
  /** 是否允许走视觉模型点评截图。个人档关闭。 */
  supportsVision: boolean;
  /** 每一讲 AI 追问上限；null = 不限次。 */
  moduleFollowUpLimit: number | null;
  /** 该档位实际使用的文本推理模型档位。 */
  modelTier: "flash" | "pro";
  /** 该档位实际使用的文本推理模型展示名。 */
  modelLabel: string;
}

export function entitlementsFor(id: unknown): PlanEntitlements {
  const plan = getPlan(id);
  return {
    plan: plan.id,
    planTitle: plan.title,
    reportScope: plan.reportScope,
    advancedReport: plan.advancedReport,
    advancedAssessment: plan.advancedAssessment,
    canExportReport: plan.canExportReport,
    supportsVision: plan.supportsVision,
    moduleFollowUpLimit: plan.moduleFollowUpLimit,
    modelTier: plan.modelTier,
    modelLabel: plan.modelLabel,
  };
}

/** 功能对比矩阵的行定义，定价页与验收共用同一份文案。 */
export interface FeatureRow {
  name: string;
  note: string;
  cells: readonly [string, string, string];
  /** 点开差异行后展示的「免费版 → 付费版」具体变化，给交互用。 */
  difference: string;
  done: boolean;
}

export const FEATURE_ROWS: readonly FeatureRow[] = [
  {
    name: "模型档位",
    note: "个人档使用默认模型，机构 / 企业档升级 Pro 模型，均支持思考链",
    cells: ["默认模型", "Pro 模型", "Pro 模型"],
    difference:
      "免费版：默认模型，覆盖讲解、点评、追问全流程；付费版：升级 Pro 模型，思考链更深入、复杂任务更稳。两档共用同一套接入层，开通后模型自动按账号档位切换，无需手动选择。",
    done: true,
  },
  {
    name: "上传图片点评",
    note: "个人档不支持识图；机构 / 企业档可把代码截图、报错、作品图交给视觉模型点评，PNG/JPG/WebP，单张 ≤2MB",
    cells: ["不支持", "支持", "支持"],
    difference:
      "免费版：只能在文字里描述报错或作品；付费版：直接上传截图，视觉模型看图点评。开通后输入框的上传按钮才会放开。",
    done: true,
  },
  {
    name: "每讲 AI 追问",
    note: "免费档每一讲最多 5 次 AI 追问；机构 / 企业档不限次",
    cells: ["5 次 / 讲", "不限次", "不限次"],
    difference:
      "免费版：每一讲可追问 5 次，用完会提示开通；付费版：每一讲不限次追问，聊到弄懂为止。",
    done: true,
  },
  {
    name: "学习报告解锁",
    note: "按账号档位决定报告开放范围；个人档看成长数据，机构档加能力画像，企业档再加评估摘要",
    cells: ["个人报告", "个人 + 能力画像", "个人 + 能力画像 + 评估摘要"],
    difference:
      "免费版：报告只呈现你自己的成长数据；机构档：额外看到六维能力画像摘要；企业档：再多一份评估汇总（达标模块、有证据能力与相对高低维度），仍只用本人真实数据，不与他人比较。",
    done: true,
  },
  {
    name: "报告导出",
    note: "把学习报告下载为 PDF / HTML / Markdown；个人档可在页面查看，导出需付费档",
    cells: ["不支持", "支持", "支持"],
    difference:
      "免费版：报告只能在线查看，导出按钮会提示开通方式；机构 / 企业档：一键导出 PDF / HTML / Markdown，导出内容与页面同档位口径。",
    done: true,
  },
  {
    name: "开通方式",
    note: "付款后由运营方发放一次性激活码；在线支付尚未接入，不宣称已实现",
    cells: ["免费使用", "激活码开通", "激活码开通"],
    difference:
      "免费版：注册后直接使用；付费版：运营方发放一次性激活码，在上方输入区兑换，结果写入账号并长期保留。在线支付仍在规划中。",
    done: true,
  },
];
