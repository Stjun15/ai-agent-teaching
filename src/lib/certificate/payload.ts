/**
 * 证书 payload 与哈希（纯函数，不碰 DB / UI / 链）
 *
 * 为什么先做这一层
 * --------------
 * 证书的「可验证」只有一个根基：**同一张证书，在任何机器、任何时间算出来
 * 都是同一个哈希**。JSON 的键顺序、空格、时间时区只要有一处不稳定，链上
 * 哈希就对不上 —— 这是存证系统最常见、也最难排查的一类 bug。
 *
 * 所以本文件只做三件事，并且全部是纯函数：
 *   1. `canonicalize` 把对象变成**唯一确定**的字节序列；
 *   2. `buildCertificatePayload` 从掌握度生成证书内容；
 *   3. `hashCertificatePayload` 对规范序列取 sha256。
 *
 * 隐私边界
 * --------
 * payload **不包含**姓名、学号、邮箱。学生只以 `studentHash` 出现：
 * `HMAC-SHA256(服务端密钥, studentId)`。同一学生在同一部署下哈希稳定，
 * 密钥不泄露就无法反推学号；密钥只从环境变量读，不进代码与日志。
 *
 * 顺序也是内容
 * ----------
 * `modules` 按学习路径的固定顺序传入，**不排序**。换顺序会得到不同哈希 ——
 * 这是刻意的：证书描述的是「这条路径上的 12 讲」，顺序本身就是事实的一部分。
 */

import { createHash, createHmac, randomBytes } from "node:crypto";

import { MASTERY_MAX_SCORE, MASTERY_PASS_SCORE } from "@/lib/scores";

/**
 * payload 结构版本。字段含义变化时递增，验证方据此拒绝不认识的版本。
 *
 * v2：加入 `keyVersion`。密钥轮换后，旧证书仍能用旧版本号说明「它当时用的是
 * 哪把密钥」，不必重新签名，也不会把「换了密钥」误判成「证书被改过」。
 */
export const CERTIFICATE_SCHEMA_VERSION = 2;

/** 课程标识。证书上链后不应再改 —— 它参与哈希。 */
export const CERTIFICATE_COURSE = {
  id: "ai-native",
  name: "AI Native 编程教学",
} as const;

/** 签发方标识。 */
export const CERTIFICATE_ISSUER = {
  id: "ai-native-teaching",
  name: "AI Native",
} as const;

/** 通关要求覆盖的讲数。 */
export const CERTIFICATE_MODULE_COUNT = 12;

/** Crockford Base32：去掉 I / L / O / U，避免编号被读错。 */
const UID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 证书编号格式：`AIT-2026-7F3K9Q2M`。 */
const UID_PATTERN = /^AIT-\d{4}-[0-9A-HJKMNP-TV-Z]{8}$/;

/** 单讲在证书里的记录。 */
export interface CertificateModuleEntry {
  id: string;
  /** 0~5，与 `mastery.score` 同量纲。 */
  mastery: number;
}

/** 上链与验证的唯一依据。 */
export interface CertificatePayload {
  version: number;
  certUid: string;
  course: { id: string; name: string };
  /**
   * 签发时使用的 HMAC 密钥版本，从 1 开始。
   *
   * 只有版本号，没有密钥本身：验证时据此选择对应版本的密钥复算，
   * 密钥轮换后旧证书的 `studentHash` 仍有明确口径。
   */
  keyVersion: number;
  /** HMAC 学生标识，`0x` + 64 位十六进制。 */
  studentHash: string;
  modules: CertificateModuleEntry[];
  /** UTC 秒级：`2026-12-02T08:00:00Z`。 */
  issuedAt: string;
  issuer: { id: string; name: string };
}

export interface CertificateModuleInput {
  id: string;
  mastery: number;
}

export interface BuildCertificateInput {
  certUid: string;
  studentId: string;
  /** HMAC 密钥。只在服务端从环境变量读，调用方不得落日志。 */
  studentHashSecret: string;
  /** 密钥版本，必须是 ≥1 的整数，与所用密钥一一对应。 */
  keyVersion: number;
  modules: readonly CertificateModuleInput[];
  issuedAt: string | Date;
}

/**
 * 规范序列化：键排序、无空白、拒绝不确定值。
 *
 * 不直接 `JSON.stringify` 的原因：对象键顺序由插入顺序决定，两次构造
 * 只要插入顺序不同，字符串就不同，哈希自然也不同。这里递归排序，
 * 让「内容相同」严格等价于「字节相同」。
 */
export function canonicalize(value: unknown): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "number": {
      if (!Number.isFinite(value)) {
        throw new Error("证书内容不能包含 NaN / Infinity");
      }
      return JSON.stringify(value);
    }
    case "boolean":
      return value ? "true" : "false";
    case "object": {
      if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalize(item)).join(",")}]`;
      }
      const record = value as Record<string, unknown>;
      const entries = Object.entries(record)
        // undefined 不参与哈希：序列化后它本来就不存在。
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      const body = entries
        .map(([key, item]) => `${JSON.stringify(key)}:${canonicalize(item)}`)
        .join(",");
      return `{${body}}`;
    }
    default:
      throw new Error(`证书内容不支持的类型：${typeof value}`);
  }
}

/** sha256 十六进制小写。 */
export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

/**
 * 学生标识：HMAC-SHA256(密钥, studentId)，带 `0x` 前缀。
 *
 * 用 HMAC 而不是 `sha256(studentId + 盐)`：盐泄露后后者可被字典攻击反推学号；
 * HMAC 的密钥不参与输出，泄露概率面小得多。
 */
export function hmacStudentHash(studentId: string, secret: string): string {
  if (studentId.trim() === "") {
    throw new Error("studentId 不能为空");
  }
  if (secret === "") {
    throw new Error("学生哈希密钥不能为空");
  }
  return `0x${createHmac("sha256", secret).update(studentId).digest("hex")}`;
}

/**
 * 生成不可枚举的证书编号：`AIT-年份-8 位 Base32`。
 *
 * 用随机而不是顺序号：顺序号会暴露发证总量，而且外部人可以按编号枚举
 * 别人的证书。8 位 Base32 有 40 bit 熵，足够。
 */
export function generateCertificateUid(options?: {
  now?: Date;
  random?: (size: number) => Uint8Array;
}): string {
  const now = options?.now ?? new Date();
  const random = options?.random ?? ((size: number) => randomBytes(size));
  const bytes = random(5);
  if (bytes.length < 5) {
    throw new Error("随机源至少需要 5 字节");
  }

  let suffix = "";
  for (let index = 0; index < 8; index += 1) {
    const bitPosition = index * 5;
    const byteIndex = bitPosition >> 3;
    const offset = bitPosition & 7;
    const word = ((bytes[byteIndex] ?? 0) << 8) | (bytes[byteIndex + 1] ?? 0);
    suffix += UID_ALPHABET[(word >> (11 - offset)) & 31];
  }

  return `AIT-${now.getUTCFullYear()}-${suffix}`;
}

/** ISO 时间 → UTC 秒级字符串；带时区偏移的输入会被归一化。 */
export function normalizeIssuedAt(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("issuedAt 不是合法时间");
  }
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * 通关判定：12 讲掌握度全部达到通过线。
 *
 * 只判定，不改写 payload —— 证书内容由 `buildCertificatePayload` 生成，
 * 两者分开才能让「验证一张已存在的证书」不需要重新判断资格。
 */
export function checkCertificateEligibility(
  modules: readonly CertificateModuleInput[],
): {
  eligible: boolean;
  missing: CertificateModuleEntry[];
} {
  if (modules.length !== CERTIFICATE_MODULE_COUNT) {
    throw new Error(
      `证书需要 ${CERTIFICATE_MODULE_COUNT} 讲，实际收到 ${modules.length} 讲`,
    );
  }
  const missing = modules
    .filter((module) => module.mastery < MASTERY_PASS_SCORE)
    .map((module) => ({ id: module.id, mastery: module.mastery }));

  return { eligible: missing.length === 0, missing };
}

/** 组装证书 payload。模块顺序即学习路径顺序，不在这里排序。 */
export function buildCertificatePayload(
  input: BuildCertificateInput,
): CertificatePayload {
  if (!UID_PATTERN.test(input.certUid)) {
    throw new Error(`证书编号不合法：${input.certUid}`);
  }
  if (!Number.isInteger(input.keyVersion) || input.keyVersion < 1) {
    throw new Error("keyVersion 必须是 ≥1 的整数");
  }
  if (input.modules.length !== CERTIFICATE_MODULE_COUNT) {
    throw new Error(
      `证书需要 ${CERTIFICATE_MODULE_COUNT} 讲，实际收到 ${input.modules.length} 讲`,
    );
  }

  const ids = new Set<string>();
  const modules = input.modules.map((module) => {
    if (module.id.trim() === "") {
      throw new Error("模块 id 不能为空");
    }
    if (ids.has(module.id)) {
      throw new Error(`模块 id 重复：${module.id}`);
    }
    ids.add(module.id);
    if (
      !Number.isInteger(module.mastery) ||
      module.mastery < 0 ||
      module.mastery > MASTERY_MAX_SCORE
    ) {
      throw new Error(
        `模块「${module.id}」的掌握度必须是 0~${MASTERY_MAX_SCORE} 的整数`,
      );
    }
    return { id: module.id, mastery: module.mastery };
  });

  return {
    version: CERTIFICATE_SCHEMA_VERSION,
    certUid: input.certUid,
    course: { ...CERTIFICATE_COURSE },
    keyVersion: input.keyVersion,
    studentHash: hmacStudentHash(input.studentId, input.studentHashSecret),
    modules,
    issuedAt: normalizeIssuedAt(input.issuedAt),
    issuer: { ...CERTIFICATE_ISSUER },
  };
}

/** 证书哈希：规范序列的 sha256（不带 `0x`，链上按 bytes32 使用时再加前缀）。 */
export function hashCertificatePayload(payload: CertificatePayload): string {
  return sha256Hex(canonicalize(payload));
}
