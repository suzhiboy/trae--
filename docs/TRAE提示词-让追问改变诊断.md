# 给 TRAE 的开发提示词：知识漏洞侦探的分步诊断与 API 配置

请在当前仓库完成以下两项改进。第一项参考 LearnHarness 的代码组织、运行时判断和教学节奏，让学生的每次补答决定下一步。第二项参考 CC Switch 的供应商配置体验，让使用者知道怎样填、请求发给谁、这套配置实际验证过什么。两项独立验收，比赛现场可以先演示无需 Key 的教学流程。

## 先读哪些代码

| 上游实现 | 看哪一段 | 在本项目怎么用 |
| --- | --- | --- |
| [LearnHarness 的角色与提示词组装](https://github.com/amosblomqvist/learnharness/blob/e7d3e3955819b8ad7d2e0ed0c2ea172f429849fc/src/agent/teacher-agent.ts#L84-L112) · [提示词片段选择](https://github.com/amosblomqvist/learnharness/blob/e7d3e3955819b8ad7d2e0ed0c2ea172f429849fc/src/agent/prompt-segments.ts#L67-L126) | `composeInstructions` 根据角色组合专属指令和共用片段。探测、教学、独立练习各有职责。 | 把“收证据、解释一步、出题验证”分别落实到已有引擎、界面和变式流程。任意题已有模型调用若需调整提示词，只组合该任务用到的约束。 |
| [追问结束的代码条件](https://github.com/amosblomqvist/learnharness/blob/e7d3e3955819b8ad7d2e0ed0c2ea172f429849fc/src/agent/tools/probe.ts#L49-L95) · [调用与结果配对](https://github.com/amosblomqvist/learnharness/blob/e7d3e3955819b8ad7d2e0ed0c2ea172f429849fc/src/agent/teacher-agent.ts#L195-L220) | `probe_done` 会检查未回答的问题和重复结束；运行时按调用 ID 找到对应的成功结果才交接。 | 追问属于某道题的某次提交。只有对应补答通过检查才能更新这次诊断。模型说“已确认”、组件切换、旧请求返回，都不能代替这个检查。 |
| [练习题与答案的固定时机](https://github.com/amosblomqvist/learnharness/blob/e7d3e3955819b8ad7d2e0ed0c2ea172f429849fc/src/agent/tools/practice.ts#L73-L190) · [运行模式](https://github.com/amosblomqvist/learnharness/blob/e7d3e3955819b8ad7d2e0ed0c2ea172f429849fc/docs/architecture.md#L68-L82) | 练习会话使用自己的角色。`problem` 提交题目与解法，一次只有一道活动题，`conclude` 再揭示已提交的解法。 | 沿用现有变式及复算机制，出题时固定用于判分的题目、答案和错因。提交前收集独立作答，提交后才显示解析。 |
| [CC Switch 的 ProviderPreset](https://github.com/farion1231/cc-switch/blob/867a7f7c64d42044688520a968dd9c68d7ceea9f/src/config/claudeProviderPresets.ts#L26-L74) · [添加供应商流程](https://github.com/farion1231/cc-switch/blob/867a7f7c64d42044688520a968dd9c68d7ceea9f/docs/user-manual/zh/2-providers/2.1-add.md) | 预设用数据表达名称、配置模板、可选领 Key 链接和接口格式。先选预设，再填该预设需要的字段。 | 复用服务端供应商注册表，让学生只填缺项，部署者能预览自己登记的中转地址、协议和模型。 |
| [CC Switch 的连通检测语义](https://github.com/farion1231/cc-switch/blob/867a7f7c64d42044688520a968dd9c68d7ceea9f/docs/user-manual/zh/4-proxy/4.5-model-test.md) | 该版本的连通检测收到 HTTP 响应即可判“地址可达”，即使对方返回 401。 | 本项目已有真实文本模型请求。分别展示配置就绪、文本调用、图片识别的实际结果，让每个状态都能回答一个具体问题。 |

上游链接固定到本次核对的提交。LearnHarness 标示 AGPL-3.0，CC Switch 标示 MIT。本次按前述行为和接口设计，在当前技术栈写适配代码；交付说明注明采用了哪些设计。如果实际引入上游源文件或片段，列明来源文件、提交、许可及适用声明，方便核对。[LearnHarness LICENSE](https://github.com/amosblomqvist/learnharness/blob/e7d3e3955819b8ad7d2e0ed0c2ea172f429849fc/LICENSE) · [CC Switch LICENSE](https://github.com/farion1231/cc-switch/blob/867a7f7c64d42044688520a968dd9c68d7ceea9f/LICENSE)

## 任务一　让学生的回答驱动下一步

先读本仓库 `AGENT.md`。沿 `src/components/CompareSection.tsx`、`src/components/practice/DiagnosisPanel.tsx`、`src/hooks/usePracticeSession.ts`、`src/engine/attempt.ts`、`src/engine/stepAnalysis.ts`、`src/data/practiceRules.ts` 走一遍。已有的 `diagnoseAttempt`、候选错因、`probe`、`practiceReducer` 和变式入口是起点。目前两个界面都能把追问显示出来；这次让学生能在问题旁回答，并看到回答具体改变了哪条判断。

1. **先收证据。** 先做内置题 `function-negative-input`。当最终答案匹配多种错因而草稿不足，在诊断卡上显示一个能区分候选的问题、一个输入框和提交按钮。允许学生写算式、短答，或选择“暂时不会”。追问时让学生先尝试，完整订正与针对该步的解析留在作答之后。不要把下一条算式或正确答案预填进输入框。
2. **用代码控制阶段。** 数学规则和补答核验放进现有引擎或这道题的规则，当前待答的问题与提交状态交给现有会话 reducer。每条补答关联题目、作答版本、所答问题及原文。区分原稿与补答的行号。提交两次不重复计数；改了原稿后撤销旧待答问题和依赖它的诊断。首页演示与正式练习调用同一判定逻辑，首页不写入真人试用记录。
3. **每轮只处理学生实际写出的那一步。** 核验结果能说明哪一项算对、哪一项有证据出错、还缺什么。支持项目已有的等价符号与常见写法。无法解释时保留原话，提示可补写等式，也允许结束。若学生明确要看提示，仍可正常继续练习，报告里如实描述已获提示的作答。
4. **先定变式，再收答案。** 有足够依据定位错因时，使用现有同错因变式。端到端检查“尚未选答案 → 第一次独立选择 → 展示解析 → 可重试”。首次错误、之后答对，分别记录。本地练习报告在每题下提供“查看诊断依据”，能回看首次作答、实际补答、当前结论及真实发生的变式结果。读取旧记录时省略缺失字段，保持已有试用编号、CSV 和统计口径。
5. **把同一分工用于已有 AI 流程。** 检查 `server.mjs`、`server/ai/structured.mjs` 和 `src/engine/freeformSchema.ts`。模型负责理解学生语言、引用原句、提出候选或给出一个待答问题；程序检查字段、引用和复算结果后决定能给什么结论。已有结构化输出重试、冲突处理和变式核验直接复用。内置函数题从提交到变式均可本地走通，毋须引入 Agent SDK 或新增模型往返。

### 必须能亲手复现的三个分支

题目为 `f(x)=x²−2x+3，求 f(-1)`。三个分支都从只写最终答案 `2`、草稿为空开始。第一次追问可以是“把 x=-1 代入后，−2x 这一项是多少？可以写出你的算式。”

- **补答 A** 写 `-2×(-1)=-2`。引用这句为“第 1 次补答”，指出该乘积应为 `+2`。首次草稿依然为空，不显示虚构的“原稿第 1 行错”。
- **补答 B** 写 `-2×(-1)=+2`。只确认本次一次项算对，继续问“你当时把哪几个数相加，得到多少？”学生补写 `1+2+3=2` 后才引用这句并定位加法错误。若改写为 `1+2+3=6`，指出本次求和正确、与先前最终答案不一致，请学生核对最终答案，不能反推出第一次错误来自加法。
- **补答 C** 写“我不确定”。保持“证据不足”；能继续补写，也能结束。仅据这句话不能生成已确认的薄弱点。

最后改原答案为 `6` 并写 `f(-1)=1+2+3=6`。重新提交后，当前结论、错行和变式状态同步更新。已记录的首次作答仍按原样显示。

## 任务二　按 CC Switch 的思路改进 API 配置

先读 `server/ai/providers.mjs`、`server/ai/protocols.mjs`、`src/services/aiCredential.ts`、`src/services/aiProvider.ts`、`src/components/freeform/AiSettings.tsx` 和 `.env.example`。项目已有火山方舟、DeepSeek、OpenAI、Anthropic 四个内置预设，支持管理员用 `AI_PROVIDERS` 登记中转站。已有 `GET /api/health`、模型列表、真实文本连接测试，以及 OpenAI Chat Completions 和 Anthropic Messages 两个协议适配器。请基于这些入口改进。

1. **学生按预设填必要字段。** 选供应商，再选站点凭证或自己的 Key；两步可沿用当前页面布局。站点模式说明站点是否已配置。自带 Key 模式给出该供应商的模型提示，例如火山方舟允许手填自己的接入点 ID。候选模型和可用凭证模式一律读服务端公开目录。保留“读取模型列表”和手填，列表接口不支持时保留已填模型。不要因为建议列表里出现某个名字就标记为“可用”。
2. **让人看得懂实际请求。** 在 AI 设置里复用已有协议、域名和模型显示，补上所选协议对应的最终文本调用路径、当前凭证来源，以及 OCR 将使用的模型（包括回退到文本模型的情况）。路径预览与后端使用同一套 URL 拼接规则。例如管理员登记 `https://relay.example.edu/ai/v1` 和 `protocol=openai`，预览应为 `/ai/v1/chat/completions`；即使模型别名以 `claude-` 开头也使用这个路径。Anthropic 配置保留其路径前缀，再按已有逻辑生成 `/v1/messages`，避免重复 `/v1`。
3. **让部署者能配置自己的 API。** 在现有部署说明旁提供最短的“新增中转站”操作例：从一个无密钥的 `AI_PROVIDERS` 数组模板开始，标出必填的 ID、显示名、协议、Base URL，以及文本/图片模型如何选择。给一份带路径前缀的输入和对应请求路径，模板须经现有注册表解析验证。真实站点 Key 仍配在服务端；学生选择已登记的供应商、凭证和模型，不向业务接口提交任意地址。
4. **分别记录文本和图片的验证结果。** 现有 `POST /api/ai/test` 会发送最小文本请求；把它的按钮写清为“测试文本模型”。成功后显示实际供应商、模型和耗时，可显示“文本调用已通过 · 图片识别尚未验证”。OCR 只有在当前配置实际成功识别图片后才标记通过。无需仅为点亮状态而上传学生图片。收到 401/403、429、超时、模型不存在或图片输入不受支持时，沿用错误码给当前操作的下一步。打开设置或切换预设不触发上游测试。
5. **处理切换时序。** 用现有 `revision` 绑定测试结果、当前提示和迟到的回包。A 模型已测成功，改模型或重填 Key，A 的成功提示立即失效。A 的请求在切到 B 后才返回，也不能把 B 标为成功。换供应商清空旧 Key，用户在当前页面输入的 Key 只在内存与本次请求中使用，不进入日志、URL、存储或导出。保留按请求解析配置、显式选择供应商和旧环境变量兼容行为。

## 实现顺序与交付

先让一个函数题的三条分支在引擎测试里跑通，再接首页、正式练习和报告。API 配置独立完成，先验证模板和协议路径，再接配置预览与能力状态。每部分先检查已有用例，补当前回归会漏掉的情况，随后继续完成实现。

- **学习流程验收。** 测试上述 A/B/C、正确求和与旧答案不一致、改稿后重诊，以及同一补答在首页和练习给出相同结论。试用模式仍按原匿名作答编号统计首次提交。
- **配置验收。** 用本地模拟上游检查带前缀的中转站、文本通过且图片未测、文本通过但图片不支持、列表不可用时手填成功、切换配置时旧提示失效和旧请求迟到。检查生成的示例能读回，公开配置中没有密钥。真实供应商实测单列，缺凭证的项写“待验证”。
- **交付证据。** 运行 `npm run typecheck`、`npm test`、`npm run build`。在桌面和 375px 视口走通相关入口。列出实际修改、测试结果、未验证项，给出两条可照录的短路线：① 只答 2 → 一次项算对 → 下一条加法算错 → 展开证据；② 选中转预设 → 看协议与目的地 → 测文本 → 看图片状态 → 改模型后需重新测试。
