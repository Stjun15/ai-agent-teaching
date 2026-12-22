/**
 * 复刻页验收区 → 悬浮球 Agent 面板的一次性核验请求桥。
 *
 * 背景：入口收到页面验收区，Agent 面板仍负责跑 verify_phase 与流式评语。
 * 页面按钮只发一个事件并留下「待核验阶段」；面板挂载后消费一次，
 * 自动跑当前阶段，学生不用再点第二次。
 *
 * 这是浏览器端的一次性 UI 状态，不进 localStorage，也不跨刷新保留。
 */

let pendingPhase: number | null = null;

/** 页面「让 Agent 验收」：记下阶段并打开验收面板。 */
export function requestReplicaVerify(phaseIndex: number): void {
  pendingPhase = phaseIndex;
  window.dispatchEvent(new Event("replica:open-acceptance"));
}

/** Agent 面板挂载后取走待核验阶段；取过即清，避免重渲染时重复跑。 */
export function consumeReplicaVerify(): number | null {
  const phase = pendingPhase;
  pendingPhase = null;
  return phase;
}
