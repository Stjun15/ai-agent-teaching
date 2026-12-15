---
type: concept
last_updated: 2026-10-27
id: platform-replica-00
name: 复刻启动台
prerequisites: []
difficulty: 2
estimated_time: 40min
tags: [replica, retired-teaching]
---

### 启动台

六阶段的常见误解汇总见 [[platform-replica-05]]。

#### 这一节的目标

在你的电脑上跑起一个空白的 Next.js 项目，浏览器打开 `localhost:3000` 能看到一个欢迎页。

#### 前置知识速查

在敲命令之前，先搞清楚这几个词是什么意思。你不需要背，扫一遍有个印象就行——后面每用到一个，都会再解释。

| 你可能会困惑的词 | 一句话解释                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **终端**         | 你电脑上那个黑底白字的窗口。Windows 上叫 PowerShell 或 CMD，Mac 上叫 Terminal。你在里面敲命令，电脑执行。                    |
| **Node.js**      | 一个让 JavaScript 在你电脑上（而不是浏览器里）运行的程序。本项目的所有代码都靠它跑。                                         |
| **npm**          | Node.js 自带的「包管理器」。你用它安装别人写好的代码库（比如 Next.js）。敲 `npm install xxx` 就是「帮我把 xxx 装到项目里」。 |
| **npx**          | npm 的兄弟工具。区别是：`npm` 装到项目里永久留着，`npx` 是「临时下载、跑一次、用完就扔」。`create-next-app` 就用 npx 跑。    |
| **Next.js**      | 一个帮你快速搭建网站的工具（框架）。它帮你处理了「用户访问哪个网址该显示哪个页面」这种麻烦事。                               |

#### 第一步：检查 Node.js 是否已安装

打开终端（Windows：按 `Win + R`，输入 `powershell`，回车。Mac：按 `Cmd + 空格`，输入 `Terminal`，回车），输入：

```bash
node --version
```

你会看到类似 `v22.5.0` 的输出。**版本号必须 ≥ v22.5**——因为后面存学习进度用到的 `node:sqlite` 是 Node.js 22.5 才内置的功能，低版本没有。

如果终端提示 `'node' 不是内部或外部命令`，说明你还没装 Node.js，跳到下一步去装。

#### 第二步：安装 Node.js（如果还没装）

1. 打开浏览器，访问 **https://nodejs.org**
2. 页面上有两个大按钮：左边是 LTS（长期支持版，推荐），右边是 Current（最新版）。**点左边的 LTS**，下载安装包。
3. 下载完后双击安装包，一路点「Next」（Windows）或「Continue」（Mac），全部用默认选项即可。
4. 安装完成后，**关掉终端重新打开**（这步很关键——不重开终端认不到新装的 Node.js）。
5. 再敲一次 `node --version`，确认版本号 ≥ v22.5。

> **注意：** 截至 2026 年 10 月，Node.js LTS 版本为 22.x。如果你看到 24.x 或更高版本的 LTS，同样可以用——只要 ≥ 22.5 就行。

#### Git 前置检查（必须！）

在创建项目之前，确认 Git 已经装好了。打开终端，输入：

```bash
git --version
```

你会看到类似 `git version 2.47.0` 的输出。**任意 2.x 版本都行**——不需要最新。

如果终端提示 `'git' 不是内部或外部命令`，说明你还没装 Git，按下面的步骤装：

**Windows：**

1. 打开浏览器，访问 **https://git-scm.com/download/win**，下载安装包
2. 一路「Next」用默认选项。安装过程中看到「Adjusting your PATH environment」这一页时，确保选的是 **"Git from the command line and also from 3rd-party software"**（默认就是这一项，不用改）
3. 安装完成后，**关掉终端重新打开**，再敲 `git --version` 确认

**Mac：**

- 终端里敲 `xcode-select --install`，按弹窗提示操作即可（这是最快的方式）
- 如果上面的命令不行，去 **https://git-scm.com/download/mac** 下载安装包

装好之后关掉终端重开，再敲 `git --version` 确认输出了版本号。

_为什么要现在装？下一步创建项目之后，第五步就要 `git init` 初始化仓库。没有装 Git，后面每个存档检查点都走不通。_

#### 第三步：创建项目

在终端里，先 `cd` 到你放项目的文件夹。比如你想把项目放在桌面：

```bash
cd ~/Desktop
```

然后敲下面这行命令创建项目：

```bash
npx create-next-app teaching-platform
```

你会看到终端里哗啦啦跑过一堆文字，这是在下载 Next.js 的模板代码。过程中会问你几个问题：

| 终端问你的问题                                        | 你应该选什么 | 为什么                                                                                               |
| ----------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------- |
| Would you like to use TypeScript?                     | **Yes**      | TypeScript 是带「类型检查」的 JavaScript。你之前学 TS 基础就是为这个——代码写错时编辑器会标红提醒你。 |
| Would you like to use ESLint?                         | **Yes**      | ESLint 帮你检查代码风格，比如多了没用的变量会提示你删掉。                                            |
| Would you like to use Tailwind CSS?                   | **Yes**      | Tailwind 是写样式的工具。你不用学它——需要改颜色改间距时直接把示范代码抄过去就行。                    |
| Would you like to use `src/` directory?               | **Yes**      | 把源码统一放在 `src/` 文件夹里，结构更清晰。                                                         |
| Would you like to use App Router?                     | **Yes**      | App Router 是 Next.js 的新版路由系统，配合 React Server Components 自动区分服务端/客户端代码。       |
| Would you like to customize the default import alias? | **No**       | 默认的 `@/*` 别名已经够用，不需要改。                                                                |

等终端停下来、重新出现闪烁的光标，说明项目创建好了。

#### 第四步：进入项目并启动

```bash
cd teaching-platform
npm run dev
```

`npm run dev` 的意思是「启动开发服务器」。你会看到类似这样的输出：

```
▲ Next.js 15.x.x
- Local:        http://localhost:3000
```

现在打开浏览器，在地址栏输入 **`http://localhost:3000`**，回车。看到 Next.js 的欢迎页（中间有个大的 "N" logo），说明空壳跑通了。

> **`localhost:3000` 是什么意思？** `localhost` 就是「这台电脑」，`3000` 是端口号（可以理解为门牌号）。你敲 `npm run dev` 时，Next.js 在你的电脑上开了一个小服务器，占用 3000 号门牌。浏览器访问这个地址，就是在跟你电脑上的这个服务器对话。

#### 验收

> 🤖 **自查脚本**：打开右侧「工具箱 → 自查脚本」，看到一段 TypeScript 脚本。复制整段代码，粘贴到 `teaching-platform/` 目录下新建的 `check-startup.ts` 文件中。然后在终端运行 `npx tsx check-startup.ts`——它会自动扫描 Node 版本、Git 版本、项目目录、.env.local 和 Git 存档，逐项输出 ✓/✗。你还没到 Agent Loop 阶段（那是第二斧的事），这段脚本你自己在终端里跑。

**🔍 自助验证：在终端逐条跑：**

```bash
# ① Node 版本
node --version
# → 预期：v22.5.0 或更高

# ② Git 版本
git --version
# → 预期：git version 2.x.x

# ③ 项目目录
ls teaching-platform/package.json
# → 预期：文件存在（无报错）

# ④ Next.js 启动
cd teaching-platform && npm run dev
# → 浏览器打开 http://localhost:3000，看到 Next.js 欢迎页

# ⑤ Git 存档
cd teaching-platform && git log --oneline
# → 预期：至少 1 条 commit（"空项目跑通"）
```

**预期结果：**

- [ ] Node ≥ v22.5
- [ ] Git ≥ 2.x
- [ ] `teaching-platform/` 项目目录已创建
- [ ] `npm run dev` → `localhost:3000` 能看到 Next.js 欢迎页
- [ ] Git 已 `init`，第一条 commit 已完成

#### 常见问题排查

| 你遇到的问题                                          | 大概率是什么原因                   | 怎么解决                                                                                  |
| ----------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------- |
| `'node' 不是内部或外部命令`                           | 没装 Node.js，或者装了但没重启终端 | 按上面第二步重装，装完一定要关掉终端重新打开                                              |
| `'git' 不是内部或外部命令`                            | 没装 Git，或者装了但没重启终端     | 按上面「Git 前置检查」里的步骤装，装完关掉终端重新打开                                    |
| `node --version` 输出版本号 < 22.5                    | 装的是旧版本                       | 去 nodejs.org 下载最新 LTS 版重新安装，新版本会覆盖旧版本                                 |
| `npm run dev` 报错 `Error: listen EADDRINUSE :::3000` | 3000 端口被别的程序占了            | Windows：`npx kill-port 3000`。Mac：`lsof -ti:3000 \| xargs kill`。然后重新 `npm run dev` |
| `npx create-next-app` 跑到一半卡住了                  | 网络问题，下载依赖包超时           | 按 `Ctrl + C` 终止，重新敲一次同样的命令。如果反复卡住，检查网络或换一个 npm 镜像源       |
| 浏览器打开 `localhost:3000` 显示「无法访问此网站」    | 开发服务器没启动，或者终端被你关了 | 确认终端还在跑着 `npm run dev`，确认没有报错信息                                          |
| `create-next-app` 问我问题但我不敢乱选                | 很正常，第一次见这些选项都会懵     | 按上面表格里的推荐选项选就行，所有选项以后都能改                                          |

#### 第五步：用 Git 管起来（在写第一行代码之前）

空项目跑通了。在你开始写任何代码之前，做一件事：**把当前状态存个档**。

这不是「可选的」。后面你会一斧一斧地往这个项目里加代码——加着加着改崩了，你能一秒回到现在这个干净的状态。这就是 Git 的作用。

打开终端，确认你在 `teaching-platform/` 目录下（`cd teaching-platform`），然后敲：

```bash
git init
git add -A
git commit -m "空项目跑通：Next.js 模板，npm run dev 正常"
```

`git init` 在你的项目文件夹里初始化了一个 Git 仓库。`git add -A` 把所有文件加入暂存区。`git commit -m "..."` 拍了一张快照。

之后每一斧做完，你都应该再拍一张快照。我会在每斧末尾提醒你。如果你是 git 新手，回到上一讲「版本控制」看三个操作怎么用。

---
