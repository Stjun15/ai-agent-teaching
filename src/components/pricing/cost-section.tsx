/**
 * 定价页「真实成本」段。
 *
 * 数字全部来自 2026-12-15 的两次项目自身实测
 * （runAgentLoop → deepseek-v4.1-flash，百练北京地域）：
 *   #1 in 2459 / out 5118 tok，38s；#2 in 3454 / out 6349 tok，50.2s。
 * 均值 in 2957 / out 5734 tok、44.1s。单价取百练官方按量价
 * （忙时 in ¥2 / out ¥8 每百万 token；闲时 22:00–08:00 为 ¥1 / ¥4）。
 * 忙时单次 = 2957/1e6*2 + 5734/1e6*8 ≈ ¥0.0518；闲时 ≈ ¥0.0259。
 * 12 讲「每讲一次开场讲解」忙时 ≈ ¥0.62、闲时 ≈ ¥0.31。
 * ⚠ 以上是模型 token 边际成本，不含服务器、存储与人力；也不是整期总成本。
 */
export function CostSection() {
  return (
    <section aria-label="真实成本" className="mt-12">
      <h2 className="text-lg font-semibold">跑一讲，实际花多少</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        下面不是估价，是用本项目自己的讲解链路（与预生成讲稿同一条调用） 在
        2026-12-15 连跑两次的量到的数。模型为 deepseek-v4.1-flash，
        北京地域按量计费。
      </p>

      <div className="mt-4 overflow-x-auto rounded-xl border border-rule bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                实测
              </th>
              <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                输入 tokens
              </th>
              <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                输出 tokens
              </th>
              <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                耗时
              </th>
            </tr>
          </thead>
          <tbody>
            {[
              ["第 1 次", "2459", "5118", "38 秒"],
              ["第 2 次", "3454", "6349", "50.2 秒"],
              ["平均", "2957", "5734", "44.1 秒"],
            ].map((row) => (
              <tr key={row[0]} className="border-b last:border-0">
                {row.map((cell, index) => (
                  <td
                    key={index}
                    className={
                      index === 0
                        ? "px-4 py-2.5 font-medium"
                        : "px-4 py-2.5 text-muted-foreground tabular-nums"
                    }
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span className="text-muted-foreground">
          单次讲解 token 成本
          <span className="ml-2 font-semibold text-primary-ink tabular-nums">
            忙时约 ¥0.052
          </span>
        </span>
        <span className="text-muted-foreground">
          闲时（22:00–次日 08:00）
          <span className="ml-2 font-semibold text-primary-ink tabular-nums">
            约 ¥0.026
          </span>
        </span>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        单价取自百练官方 deepseek-v4.1-flash 按量价：输入忙时 ¥2、闲时 ¥1 每百万
        token；输出忙时 ¥8、闲时 ¥4 每百万 token（北京地域， 2026-12-15
        查询；以控制台账单为准）。
      </p>

      <h3 className="mt-6 text-sm font-semibold">成本构成</h3>
      <div className="mt-2 overflow-x-auto rounded-xl border border-rule bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                项目
              </th>
              <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                口径
              </th>
              <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                成本
              </th>
            </tr>
          </thead>
          <tbody>
            {[
              [
                "12 讲开场讲稿",
                "一次性生成、全员复用（已预生成入缓存）",
                "约 ¥0.62 / 期",
              ],
              [
                "个性化追问 / 点评",
                "按实测追问 in2598 / out982 ≈ ¥0.013 每次",
                "约 ¥0.31 / 人",
              ],
              [
                "每人模型边际成本",
                "按 30 人班摊缓存 + 12 讲 × 2 次交互",
                "约 ¥0.33 / 人",
              ],
            ].map((row) => (
              <tr key={row[0]} className="border-b last:border-0">
                <td className="px-4 py-2.5 font-medium">{row[0]}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{row[1]}</td>
                <td className="px-4 py-2.5 text-primary-ink tabular-nums">
                  {row[2]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        服务器（1C1G ECS）、存储与人力是真实成本，但没有公开账单，
        这里不编造金额。以上模型 token 成本不是一期班的总成本。 能看到的是：模型
        token 的边际成本很低——真正的投入在
        内容制作、平台运营与持续维护。因此下面的价格是
        <span className="font-medium text-foreground">
          {" "}
          按成本加成给的建议价{" "}
        </span>
        ，不是按 token 成本直接标价，更不是已实现收入。
      </p>
    </section>
  );
}
