import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import prettierFlat from "eslint-config-prettier/flat";

export default defineConfig([
  ...nextCoreWebVitals,
  ...nextTypescript,

  // 关闭所有与 Prettier 冲突的格式类规则，格式统一交给 Prettier。
  prettierFlat,

  {
    rules: {
      // 下划线前缀表示「按签名占位、刻意不用」的参数/变量（如 mock 回调、
      // 接口约定的未用实参）。其余未用变量仍按 warning 提示。
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
    },
  },

  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    // 部署打包产物（含自带的 node_modules 与 .next 副本），不是源码。
    // 与 tsconfig.json 的 exclude 是同一份清单，两边必须同步。
    "dist/**",
    // Vitest 覆盖率产物（不入库）。HTML 报告里的内联 JS 会被当成源码扫。
    "coverage/**",
    "next-env.d.ts",
    "_backup/**",
    "_day0_test/**",
    // 走查会话的产物副本（不入库），不要让 lint 扫进去
    "walkthrough-output/**",
    // 用户保留的未跟踪产物 / 本地截图脚本（不入库），不属于工程门禁范围
    ".rivet/**",
    ".screenshots/**",
    ".learn-by-doing/**",
    "vibe_images/**",
    // 学生 Agent / 扇出审计的证据目录（不入库）。里面的 .mjs .cjs 是
    // 子智能体当场写的探针脚本，不受本仓库的 TS 规则约束 —— 与
    // tsconfig.json 的 exclude 是同一份清单，两边必须同步改。
    "student-agent-output/**",
    // 本地文档与比赛演示材料（docs/ 不入库）。里面的 teaching-platform 是
    // 演示用的「学生项目」样例，不是本仓库源码 —— 与 tsconfig.json 的
    // exclude 是同一份清单，两边必须同步改。
    "docs/**",
  ]),
]);
