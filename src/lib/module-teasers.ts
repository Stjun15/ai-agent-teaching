/**
 * 每一讲结尾的「下一讲预告」文案 —— 全站唯一一处
 *
 * 四层内容，各司其职
 * ----------------
 * 0. 剧情钩子（hook）：两行字，先接住「你已经会的」，再拉开「下一讲要解决的」。
 * 1. 知识预告（blindBox）：下一讲三个真实的知识点入口 —— 能用的技能、反直觉
 *    结论、常见的坑。翻牌揭晓，负责「想知道」，不提前给答案。
 * 2. 毕业项目里的位置（projectRole）：这一讲最终会变成毕业项目的哪一块。
 *    课程的目标不是学完十二讲，而是能亲手复刻出这个平台 —— 每一讲都应该
 *    在最终作品里有明确落点。
 * 3. 先想一步（thinkQuestion）：一个没有标准答案的取舍问题，负责让学生带着
 *    「如果是我，会怎么选」进下一讲。知识点会忘，判断方式会留下来。
 *
 * 写法
 * ----
 * 口语、短句、尽量借用概念页里已有的比喻（红烧排骨、后厨、插座、安检门），
 * 让预告像一个人在旁边说话，而不是课程大纲。事实口径以对应概念页为准。
 *
 * 为什么手写而不是自动摘录
 * ----------------
 * 概念页里能摘的是标题和结论，摘出来是知识点清单，不是能勾人的话。这里按模块
 * id 手写，放在 `src/lib` 而不是 wiki frontmatter 里，是为了不碰 wiki 的 schema
 * 校验 ——`maintain` 对 frontmatter 字段有固定要求，加字段要连带改规范与测试。
 *
 * 用法：在某讲结束（掌握判定步）时，取**下一讲**的 `hook`、`projectRole`、
 * `thinkQuestion` 与 `blindBox`。最后一讲没有下一讲，不渲染预告。
 */

export interface ModuleTeaser {
  /**
   * 两行钩子：第一行是学生「已经能做到的」，第二行是「下一讲才解决的边界」。
   * 展示在本讲结尾，主语是下一讲，所以文案里可以出现「下一讲」。
   */
  hook: readonly [string, string];
  /** 这一讲最终会变成毕业项目的哪一块（一句话，说清用途）。 */
  projectRole: string;
  /** 先想一步的问题：没有标准答案，只要求学生带着判断进下一讲。 */
  thinkQuestion: string;
  /** 盲盒三选一：学完马上能用的技能 / 反直觉结论 / 常见的坑。 */
  blindBox: {
    skill: string;
    counterintuitive: string;
    pitfall: string;
  };
}

export const MODULE_TEASERS: Readonly<Record<string, ModuleTeaser>> = {
  "vibe-coding": {
    hook: [
      "从这一讲起，你不再跟语法较劲，而是当 AI 的包工头。",
      "但包工头也得管工地 —— 第一步，先学会「有纪律地偷懒」。",
    ],
    projectRole: "工程的底子 —— 平台是一锤一锤敲出来的，每敲一下都留个存档。",
    thinkQuestion: "一次让 AI 盖完整栋楼，还是一间一间验收？",
    blindBox: {
      skill: "四步工作法：说清要什么 → 定好规矩 → 切成小块 → 做完回头看一眼。",
      counterintuitive:
        "Vibe Coding 不是「嘴一张、活干完」，说清楚和验收还得你来。",
      pitfall: "看都不看就点「全部接受」，改坏了连案发现场都找不到。",
    },
  },
  "ts-basics": {
    hook: [
      "你已经开始指挥 AI 写代码了。",
      "可它交上来的东西你只敢看、不敢碰。下一讲，三招看懂 TypeScript。",
    ],
    projectRole:
      "读图纸 —— 平台的页面和接口全是 TypeScript，看懂图纸才敢动工。",
    thinkQuestion: "先把语法书啃完，还是先学会读 AI 交的作业？",
    blindBox: {
      skill: "三招看懂 AI 代码：认关键词、认结构、挑一段真代码读。",
      counterintuitive:
        "零基础真不用学完 TypeScript —— 先学「看得懂」的那一小撮。",
      pitfall: "把类型当考试题死背，忘了它其实是给 AI 划的红线。",
    },
  },
  "llm-api": {
    hook: [
      "你已经能看懂 AI 写的 TypeScript 了。",
      "但那间「会说话的后厨」，你还没学会点单。下一讲，打进第一通电话。",
    ],
    projectRole: "传菜口 —— 平台得先能跟大模型说上话，后面才有得聊。",
    thinkQuestion: "每句话都带上全部聊天记录，还是只带最近几句？",
    blindBox: {
      skill:
        "一次调用配齐三样：system 定人设、user 点菜、assistant 是它上一句回话。",
      counterintuitive: "模型没有记忆 —— 每次通话都是「初次见面」。",
      pitfall: "以为聊几轮它就把你记住了，其实聊天记录得你自己递过去。",
    },
  },
  "system-prompt": {
    hook: [
      "你已经打通了第一通 LLM 电话。",
      "可它答得又空又飘，像没看过员工手册的实习生。下一讲，写一本管得住它的手册。",
    ],
    projectRole: "教师人格 —— 平台凭什么像个老师？全靠这份「员工手册」。",
    thinkQuestion: "手册写厚求全，还是写薄求准？",
    blindBox: {
      skill:
        "三个维度写提示词：角色（你是谁）、格式（怎么说话）、边界（闯祸怎么办）。",
      counterintuitive: "只写「你是专家」，基本等于什么都没写。",
      pitfall: "以为越长越保险 —— 写到第十行，AI 已经忘了前三行。",
    },
  },
  "agent-loop": {
    hook: [
      "你已经能让 AI 乖乖按手册说话了。",
      "但它还只会一问一答，不会自己动手。下一讲，教它「边做边尝」。",
    ],
    projectRole:
      "发动机 —— 平台靠它自己往下走：想一步、做一步、看一眼、再决定。",
    thinkQuestion: "让它一直循环到完美，还是先给个「最多跑几圈」的刹车？",
    blindBox: {
      skill: "四步循环：Think → Act → Observe → Repeat。",
      counterintuitive:
        "它不是 while(true) 死循环 —— 每一圈都由模型重新决定要不要继续。",
      pitfall: "最容易被跳过的偏偏是 Observe：不看结果，错了也当对了。",
    },
  },
  "tool-calling": {
    hook: [
      "你已经能让 AI 自己转圈思考了。",
      "可它能用的工具，还是你一件件递到手上的。下一讲，给它装一双手。",
    ],
    projectRole: "两只手 —— 出题靠它、点评靠它，平台的活儿都是它干出来的。",
    thinkQuestion: "给一把万能瑞士军刀，还是一排各管一件事的小工具？",
    blindBox: {
      skill: "三步装工具：起个动词名、写清用途、说明白要哪些参数。",
      counterintuitive: "工具描述不是写给人看的注释，是写给 AI 看的点菜单。",
      pitfall: "工具就叫 weather —— AI 猜不透你是想查天气，还是想删天气。",
    },
  },
  rag: {
    hook: [
      "你已经能给 AI 装上工具了。",
      "可它脑子里只有训练时的旧知识，答不了你手头的新资料。下一讲，带它进图书馆。",
    ],
    projectRole: "查资料的手 —— 平台讲课时要引用的原文，全靠它准确地翻出来。",
    thinkQuestion: "抱回 20 本书求安心，还是只借最相关的 3 本？",
    blindBox: {
      skill: "三步 RAG：先检索、再增强、最后生成。",
      counterintuitive:
        "资料不是塞得越多越好 —— 塞满 20 条，AI 反而更容易跑偏。",
      pitfall: "把 RAG 当成搜索就完事了，忘了还要「照着资料写答案」。",
    },
  },
  "llm-wiki": {
    hook: [
      "你已经能让 AI 查着资料回答了。",
      "但同一本书，它每问一次就翻一次。下一讲，把知识编成越用越值钱的字典。",
    ],
    projectRole: "教材库 —— 平台的知识底子，还是一张互相引用的网。",
    thinkQuestion: "每次现翻书，还是干脆把书编成字典？",
    blindBox: {
      skill: "三个核心操作：Ingest 收进来、Query 查出去、Maintain 常打理。",
      counterintuitive:
        "Wiki 值钱的地方不是「存了多少」，是条目之间那根根连线。",
      pitfall: "编完就撒手不管 —— 知识会过期、链接会断，死 Wiki 比没有还坑。",
    },
  },
  "multi-agent": {
    hook: [
      "你已经有一座越用越值钱的教材库了。",
      "可再能干的独行侠，也一个人造不出一辆车。下一讲，拉一支队伍。",
    ],
    projectRole: "分工表 —— 讲课、出题、点评，各找各的人，不再一个人硬扛。",
    thinkQuestion: "请一个全能选手，还是组四个各有所长的专家？",
    blindBox: {
      skill: "四种协作模式：流水线、并行、辩论、监督。",
      counterintuitive:
        "Agent 不是越多越好 —— 多一个人，就多一次互相等的成本。",
      pitfall: "没说清谁管哪摊，最后要么抢着干，要么谁都不干。",
    },
  },
  mcp: {
    hook: [
      "你已经能指挥一支 Agent 小队了。",
      "可每接一件新工具，都得重新拉一遍电线。下一讲，换一个万能插座。",
    ],
    projectRole: "插座板 —— 平台以后接什么工具，插上就能用，不用再拧一遍线。",
    thinkQuestion: "每件工具单独接线，还是统一装一块插座板？",
    blindBox: {
      skill: "三个核心概念：MCP Server 出货、MCP Client 接线、工具自己报家门。",
      counterintuitive:
        "MCP 不只是「又一种 API 包装」—— 它图的是工具即插即用。",
      pitfall: "插座装好了，工具说明却写得含糊，AI 照样插错孔。",
    },
  },
  "ai-safety": {
    hook: [
      "你已经能给 Agent 接上十八般兵器了。",
      "可兵器越多，手滑的代价越大。下一讲，装五道安检门。",
    ],
    projectRole: "刹车和安全带 —— 平台敢交给学生用，靠的是危险动作有人拦。",
    thinkQuestion: "为稳妥多拦一道，还是为顺手少拦一道？",
    blindBox: {
      skill: "五道闸门：内容过滤、沙箱隔离、限流、兜底、引用溯源。",
      counterintuitive: "安全不是一堵墙，是五道各拦一种危险的安检线。",
      pitfall: "只防着提示词注入，却把「删除」权限开到了最大。",
    },
  },
  "platform-replica": {
    hook: [
      "十一讲的零件，你已经都摸过一遍了。",
      "最后一讲不再发新零件 —— 把这台车亲手装起来，点火上路。",
    ],
    projectRole: "装车验收 —— 前面所有零件在这里拼成一台真能跑的平台。",
    thinkQuestion: "先给车喷漆好看，还是先让发动机转起来？",
    blindBox: {
      skill: "把能力串成线：讲稿、对话、点评、掌握度、路径推进，一个都不能断。",
      counterintuitive: "复刻不是照抄代码，是照着验收单把每个断点一一接回去。",
      pitfall: "光顾着页面好看，忘了数据到底有没有真的落库。",
    },
  },
};

/** 取某讲的预告文案；没有登记时返回 null，由调用方降级展示模块摘要。 */
export function findTeaser(moduleId: string): ModuleTeaser | null {
  return MODULE_TEASERS[moduleId] ?? null;
}
