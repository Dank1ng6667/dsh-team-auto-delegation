# 团队委派守卫与推理分档

[English](README.md) | **简体中文**

这是一个面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) **智能体团队（Agent Teams）** 的小型 Host-only 插件，包名为 `dsh-team-auto-delegation`。它增加团队专属的委派引导，要求原生 `subagent` 调用显式选择推理强度，并在符合条件的原生团队根代理上启用“先成功委派，再自己动手”的守卫。

> 兼容范围：DSH `^0.3.0-rc.2`，已在 `0.3.0-rc.2` 上验证。
> 零运行时依赖、无安装脚本、不访问网络、不落盘保存状态。本项目是社区插件，不是 DeepSeek 官方插件。

## 它做什么

以下行为只对**开启了智能体团队协作的会话**生效。团队关闭时，不注入有效策略，也不施加守卫拦截。

### 1. 团队专属的自主委派策略

团队开启后，系统提示会附加一段固定规则，要求团队成员：

- 在逐项独自探索前先分诊，把自包含、可独立交付的部分交出去；
- 简单清晰的检索、定位或核对用 `low`；常规多步分析、实现和复核用 `high`；复杂审计、跨模块根因分析和高代价复核用 `max`；
- 多个互不依赖的子问题优先并行，不凑人数、不重复派同一工作；
- 保留主线的控制、证据核对和最终整合责任。

目前的运行时规则、守卫反馈与停用通知均为**简体中文**；英文 locale 只负责插件展示文案。

### 2. 原生 `subagent` 必须显式选档

在团队会话中，调用原生 `subagent` 时，以下三个字段必须在**同一次调用**中一起给出：

```json
{
  "provider": "<提供方 id>",
  "model": "<模型 id>",
  "reasoning_effort": "low | high | max"
}
```

- 只接受精确的小写 `low`、`high` 或 `max`。`off`、带空白的档位、其他名称都会被本插件在子代理启动前拦截。
- `provider`、`model` 必须为非空字符串，且不带首尾空白。
- 拦截信息会回显调用者可读取的当前路由、允许的三个档位和重试方式；被拦截的调用不会建出子代理。
- 插件只检查字段形态。路由授权、模型能力校验与子代理创建仍由 DSH 负责；本插件不扩大权限，也不绕过宿主策略。
- 选档是模型对子任务难度的判断，不由插件按关键词自动分类。插件要求模型明确给出选择并检查取值。

### 3. 符合条件的原生根代理先委派，再直接干活

如果团队根代理**直接暴露原生 `subagent` 工具**，守卫会在它尚未取得成功委派信号时，拒绝它自己先做实质工作：

- 直接调用 `read`、`grep`、`glob`、`pwsh`、`apply_patch`、Web、终端、`workflow`、`run_code`、`subagent_fork` 或其他实质工具会被守卫拦截，工具本体不会执行。
- 拦截只返回可纠正的工具错误，不替代宿主的权限审批或沙箱。错误会告诉模型先派一个有用的子代理，并给出当前路由和 `low / high / max` 选择标准。
- 硬闸门只约束根代理，不强迫子代理无限递归派生。系统规则仍鼓励下级在值得分工时继续委派。

以下 16 个协调或规划工具可以先用：

`ask_user_question`、`list_agents`、`list_subagent_models`、`load_skill`、`send_message`、`skill`、`team_task_create`、`team_task_get`、`team_task_list`、`team_task_update`、`timeline_pull`、`timeline_read`、`timeline_reply`、`timeline_tasks`、`timeline_tree`、`wait_agent`。

#### 什么时候解除

对每个根 Session，只有新提交的真实人类消息（`user/message`，`data.source.kind === "user"`）才会重新要求本任务先委派。

以下任一证据可以满足要求：

1. 该人类消息之后成功建立了成员：`subagent/catalog` 记录的成员创建时间不早于该消息；或
2. 一次成功送达的 `send_message`：对应 `tool/call` 的调用 id 必须匹配一条非错误的 `tool/result`。

只有尝试记录、失败的投递、尚未完成的调用、模型口头声称派过单，或本轮人类消息之前由后台 workflow 启动的旧成员，都不解锁。

自动完成通知、队友消息以及它们开启的新宿主回合**不会**重新上闸。根代理可继续读取产物、验证并整合。状态只保存在进程内的每 Session 缓存中；若插件在会话中途加载，会从已提交历史惰性重建一次。

## 边界与不覆盖的范围

- **仅智能体团队。** 实时读取 DSH 的团队开关。关闭后下一次提示装配不再有本插件规则，工具恢复正常放行；开启后规则生效，无需重启。
- **首步硬闸门仅适用于原生可检查的根。** 要求调用者是团队根，并且 DSH 工具注册表直接向它暴露原生 `subagent`。PTC 根只直接暴露 `run_code`，脚本还能直接使用 Node API，绕过按名称执行的工具守卫；因此 PTC 根保留软规则与嵌套 `tools.subagent` 的显式档位检查，但不宣称启用首步硬闸门。不直接暴露原生 `subagent` 的自定义预设同理。
- **`subagent_fork` 继承父代理档位。** 它没有路由和档位参数，因此不在强制选档范围内。它不在首步白名单里：符合条件的根要先成功委派后使用它。仅在确实需要已完成对话历史时选 fork。
- **`workflow` 不在强制选档范围内。** 当前对应的 DSH 版本中，其子代理钩子没有推理强度参数。符合首步条件的原生根在首次委派前也不能调用 `workflow`；闸门解锁后，它派出的子代理不走本插件的三字段校验。外部后端、自定义别名以及脚本或 Node API 直调都不享有本插件保证。
- **档位命名取决于模型能力配置。** 本版只认 `low / high / max`。如果所选模型支持的是别的名称，需要改配置或代码；`off` 在团队委派中被明确排除。
- **不是沙箱。** 插件不创建文件系统、进程或代理隔离；团队成员仍共享工作区。插件自身不外传数据，也不写磁盘状态。
- **基于预发布宿主接口。** 实现依赖 DSH 0.3.0-rc.2 的服务以及 `subagent/catalog`、`tool/call`、`tool/result`、人类消息来源等记录。升级超出 `engines.dsh` 声明范围前，应先重跑兼容性检查。

## 安装

DSH 目前没有由官方集中运营的插件市场。可通过 DSH 插件管理器安装本仓库 GitHub Release 附带的 tarball，或使用你信任的其他分发来源。

### 用 GitHub Release 预构建包安装

1. 在 DSH 桌面端打开 **插件 → 添加插件**，填入：

   ```text
   https://github.com/Dank1ng6667/dsh-team-auto-delegation/releases/download/v0.1.0/dsh-team-auto-delegation-0.1.0.tgz
   ```

2. 如未自动启用，启用 **团队委派守卫与推理分档**（`dsh-team-auto-delegation`）。
3. 在会话的模型/推理菜单中打开 **智能体团队**。

命令行等价形式（把 profile 换成自己的）：

```sh
dsh plugin --profile desktop add https://github.com/Dank1ng6667/dsh-team-auto-delegation/releases/download/v0.1.0/dsh-team-auto-delegation-0.1.0.tgz
```

包是纯 ESM，无原生依赖、无安装期脚本。不要安装来源不明的镜像包；请核对它是本仓库 Release 附带的 tarball。

### 从源码安装或自测

```sh
git clone https://github.com/Dank1ng6667/dsh-team-auto-delegation.git
cd dsh-team-auto-delegation
npm test
npm pack
```

然后通过 DSH 插件管理器添加生成的 `.tgz` 或本地包目录。

## 使用方式

不需要命令或配置。开启智能体团队后，直接给根代理正常任务：

- 简单自包含的查找：规则会促使根代理先派一个 `low` ；在符合首步条件时，此前直接做实质操作会被拦截并提示先委派。
- 常规多步实现或测试评审：预期子代理用 `high`。
- 复杂审计或跨模块问题：预期用 `max`，有独立子部分时并行。

选档由模型完成。如果一项任务委派明显不划算，规则只允许它在列出的例外里自己完成；在符合条件的原生团队根上，当前人类任务仍需有真实委派或成功队友消息才能通过首步守卫。

要关闭行为：关掉该根会话的智能体团队，或在插件页停用本插件。已有子代理和团队任务由 DSH 管理，卸载本插件不会删除它们。

## 开发与测试

需要带内置 `node:test` 运行器的 Node.js（已在 Node 24 上测试）。无依赖安装步骤。

```sh
npm test
```

15 项测试覆盖：团队状态实时读取、缺失或孤立调用者、所有允许/拦截档位、空白和非字符串边界、根/子边界、非团队与缺少原生入口的预设、PTC 根不启用硬闸门、回合与自动唤醒语义、失败/悬空消息、历史惰性重建、多会话隔离、清理回调及包元数据。

测试使用模拟的 DSH 上下文，不替代真实宿主集成测试。

## 上架与分发

本仓库是源码真源。DSH 官方提供[插件索引格式 1](https://deepseek-harness.github.io/deepseek-harness/en/guide/plugin-market)，可放在任意 HTTPS 静态主机；社区 `dshmarket` 应用读取 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 精选目录。收录是社区 PR 与人工审核，不等于 DeepSeek 官方背书。

维护者发布步骤见 [RELEASING.md](RELEASING.md)。

## 许可证

[MIT](LICENSE)
