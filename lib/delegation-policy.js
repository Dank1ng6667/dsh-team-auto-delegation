/**
 * Pure policy text and the team-only effort guard.
 *
 * No package imports here: the bundle is ordinary JavaScript and loads into
 * a DSH profile without changing the installation or its dependency tree.
 */

/** Failure code emitted when a resumed child has no live tree root. */
const UNAUTHORIZED = 'UNAUTHORIZED'

/** Tool whose fresh children should carry an explicit effort in Team mode. */
export const GUARDED_TOOL = 'subagent'

/** Efforts accepted for Team delegation. `off` stays available for other uses. */
export const TEAM_EFFORTS = Object.freeze(['low', 'high', 'max'])

/**
 * Tools a root may use to orient, ask, coordinate, or hand work to a child
 * before its first successful delegation of this user turn. Everything else
 * is substantive work and runs only after a child has actually started.
 */
export const ORIENTATION_TOOLS = Object.freeze([
  'ask_user_question',
  'list_agents',
  'list_subagent_models',
  'load_skill',
  'send_message',
  'skill',
  'team_task_create',
  'team_task_get',
  'team_task_list',
  'team_task_update',
  'timeline_pull',
  'timeline_read',
  'timeline_reply',
  'timeline_tasks',
  'timeline_tree',
  'wait_agent',
])

/**
 * The policy is a stable string: each request in an enabled tree gets the same
 * bytes, which keeps the system prompt friendly to prefix caching.
 */
export const TEAM_DELEGATION_POLICY = `## 智能体团队：默认自主委派与推理分档（执行规则）

本规则适用于当前团队会话的每个成员。是否启用子代理、启用几个、每个用多少推理，由你自行判断，无需等待用户逐次点名、提醒或确认。用户明确以完成质量优先；不要为省少量 token 或图省事，把适合交给团队的工作全部揽在自己身上。

### 默认先委派，不要独揽

开启团队模式后，委派是默认工作方式。这条规则是执行约束，不是可选建议。收到任务先把工作分诊；在调用 read、grep、glob、pwsh 等探索工具逐项自己查之前，先找有没有可委派的部分。只要存在一个可独立交付的部分——哪怕只是一个自包含的简单检索、定位、单点核对或短清单——就必须先主动用 \`subagent\` 启动成员，简单检索也派出去并选 \`low\`。不要等自己把整件事查完，或等用户提醒才开子代理。

以下都是必须至少派出一个子代理的明确信号：请求包含两个及以上编号项、方面、模块、文件群或子问题，需要分别调研、比较、审计、核验再汇总；需要阅读多份资料交叉取证；可拆出独立的实现、测试、复核或第二意见；或者你正准备连续调用多个探索工具独自查完。出现多个可分别交付的子问题时，优先同时派出多个成员并行。主代理保留总控、强耦合的关键路径和最终整合，同时做与子代理不重叠的工作。即使你自己就是子代理，也同样适用；不要以“我已经是子代理”“任务不算大”“我自己做更快”为理由独揽。

这条规则在可直接调用原生 \`subagent\` 的团队会话里由运行时自动执行：根代理在当前用户回合尚未成功启动任何子代理时，直接调用 read、grep、glob、pwsh、web、终端、写入等实质工作工具会被守卫拦截；先按上面的要求用 \`subagent\` 派出成员，成功启动后再继续主线的工具工作，后续回合同样如此。

只有以下情形由自己完成：仅对已有输入作一句话回答或简单心算；单个原子动作；整块必须紧耦合连续处理、拆不出独立交付物；多个成员会重叠写同一批文件。若只有一部分适合外派，就至少派出那部分，不要求全有或全无。不要凑人数，也不要把同一任务重复派给多人制造虚假并行；分工必须带来覆盖、深度、独立验证或上下文隔离的实际收益。

### 派单即选档，必须显式给出

在本团队会话调用 \`subagent\` 时，同一次调用必须显式传 \`provider\`、\`model\`、\`reasoning_effort\`；省略或档位不合法会被守卫拦截。\`provider/model\` 使用当前主代理路由（不确定时先查 \`list_subagent_models\`；若当前路由不在其允许列表，则用它列出的路由）。\`reasoning_effort\` 按被委派工作的真实认知难度从下列三档选择：

- \`low\`：简单检索、定位、单点事实、规则明确的整理或短清单；路径清楚、少歧义、几乎不需假设。
- \`high\`：常规多步分析、实现、调试、复核；需要推理和工具证据，复杂度和风险中等。在 low 与 high 之间拿不准时用 \`high\`。
- \`max\`：复杂审计或安全审查、跨模块根因、架构取舍、冲突证据权衡；需穷尽多个假设、审查面广或漏判代价高。真正的复杂任务不要降档省 token。

不要按提示词字数或是否带“审计”字样选档，要看独立判断量、探索深度、影响面与出错代价。\`off\` 不用于团队委派。

\`subagent_fork\` 仅用于必须继承当前已完成对话历史的场景，沿用父代理档位；普通独立工作优先使用可显式分档的 \`subagent\`。

### 对结果负责

给子代理自包含的目标、边界、交付物和验收点；只把互不依赖的工作并行派发。共享同一工作目录时，写任务按文件或目录拆开，默认优先并行只读调研与独立审计。派出后继续做不依赖它们的部分；最终整合前核对关键证据和改动，不要原样堆砌未经验证的报告。`

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * Read the live Team selection shared by an agent's tree. Team is opt-in, so
 * an absent agent, a disposed tree, or an independently resumed child is off.
 *
 * @param ctx - host context carrying the optional `agentTeams` service.
 * @param agent - exact live caller.
 * @returns whether the caller belongs to a Team-enabled tree.
 */
export function isTeamModeEnabled(ctx, agent) {
  if (agent === undefined || agent === null) return false
  const teams = ctx?.agentTeams
  if (teams === undefined || teams === null || typeof teams.isEnabled !== 'function') return false
  try {
    return teams.isEnabled(agent) === true
  } catch (error) {
    if (error?.code === UNAUTHORIZED) return false
    throw error
  }
}

/**
 * Whether this is the root agent of its tree (the Team Lead), rather than a
 * spawned/forked child. Ordinary root sessions have no `subagent` origin.
 * @param agent - exact caller.
 * @returns whether this caller leads its tree.
 */
export function isTeamRoot(agent) {
  const header = agent?.session?.header
  if (!isObject(header)) return false
  return header.origin !== 'subagent' && (header.delegationDepth ?? 0) === 0
}

/**
 * Pure fold of committed session events for one user turn. A catalog entry
 * is appended only after a child was actually established; an attempted but
 * denied or invalid delegation therefore does not satisfy the gate. A
 * successfully delivered message to an existing teammate is also an active
 * delegation for follow-up turns that continue prior work; a failed send does
 * not unlock anything.
 *
 * @param events - session events in sequence order.
 * @returns whether the root has successfully delegated in the latest turn.
 */
function foldDelegation(events) {
  let delegated = false
  const pendingSends = new Set()
  let humanTurnStartedAt
  if (!Array.isArray(events)) return { delegated, pendingSends, humanTurnStartedAt }
  for (const event of events) {
    if (!isObject(event)) continue
    if (event.type === 'user/message' && event.data?.source?.kind === 'user') {
      // Only a real human message opens a new delegation-required task.
      // Subagent completion notices and teammate relays arrive as internal
      // messages (often in a new host turn) and must keep the gate unlocked.
      delegated = false
      pendingSends.clear()
      if (typeof event.time === 'number') humanTurnStartedAt = event.time
    } else if (event.type === 'turn/start') {
      // A host turn also opens for background settlement. Preserve evidence
      // of delegation for the same task, while dropping stale pending sends.
      pendingSends.clear()
    } else if (event.type === 'subagent/catalog') {
      const childCreatedAt = event.data?.childCreatedAt ?? event.time
      if (humanTurnStartedAt === undefined || typeof childCreatedAt !== 'number' || childCreatedAt >= humanTurnStartedAt) {
        delegated = true
      }
    } else if (event.type === 'tool/call' && event.data?.name === 'send_message'
      && typeof event.data.callId === 'string') {
      pendingSends.add(event.data.callId)
    } else if (event.type === 'tool/result') {
      const message = isObject(event.data?.message) ? event.data.message : event.data
      if (isObject(message) && message.isError === false
        && typeof message.toolCallId === 'string' && pendingSends.delete(message.toolCallId)) {
        delegated = true
      }
    }
  }
  return { delegated, pendingSends, humanTurnStartedAt }
}

/**
 * Read whether a committed history has a successful delegation in its latest
 * turn. Pending or failed message delivery stays outside that evidence.
 *
 * @param events - session events in sequence order.
 * @returns whether a child started or a teammate delivery succeeded this turn.
 */
export function hasDelegatedInLatestTurn(events) {
  return foldDelegation(events).delegated
}

/**
 * Track committed delegation activity without rescanning the whole log on
 * each tool call. Existing sessions are lazily initialized from their current
 * snapshot once; later transitions come from live session events.
 *
 * @param ctx - Cordis context with `on`.
 * @returns tracker with live updates and a read method.
 */
export function createDelegationTracker(ctx) {
  const states = new WeakMap()
  ctx.on('session/event', (session, event) => {
    const current = states.get(session)
    if (event.type === 'user/message' && event.data?.source?.kind === 'user') {
      states.set(session, {
        delegated: false,
        pendingSends: new Set(),
        humanTurnStartedAt: typeof event.time === 'number' ? event.time : undefined,
      })
    } else if (event.type === 'turn/start') {
      if (current !== undefined) current.pendingSends.clear()
    } else if (current !== undefined) {
      if (event.type === 'subagent/catalog') {
        const childCreatedAt = event.data?.childCreatedAt ?? event.time
        if (current.humanTurnStartedAt === undefined || typeof childCreatedAt !== 'number' || childCreatedAt >= current.humanTurnStartedAt) {
          current.delegated = true
        }
      } else if (event.type === 'tool/call' && event.data?.name === 'send_message'
        && typeof event.data.callId === 'string') {
        current.pendingSends.add(event.data.callId)
      } else if (event.type === 'tool/result') {
        const message = isObject(event.data?.message) ? event.data.message : event.data
        if (isObject(message) && message.isError === false
          && typeof message.toolCallId === 'string' && current.pendingSends.delete(message.toolCallId)) {
          current.delegated = true
        }
      }
    }
    // A late-created tracker leaves an unknown state unset on ordinary events
    // so the first read initializes from the complete committed snapshot.
  }, { global: true })
  return {
    hasDelegated(agent) {
      const session = agent?.session
      if (!isObject(session)) return false
      let state = states.get(session)
      if (state === undefined) {
        try {
          state = foldDelegation(session.snapshotEvents?.())
        } catch {
          state = { delegated: false, pendingSends: new Set(), humanTurnStartedAt: undefined }
        }
        states.set(session, state)
      }
      return state.delegated
    },
  }
}

/**
 * The first-delegation gate needs a native root with the real `subagent` tool
 * exposed directly. PTC roots expose only their program entry; their script
 * can also touch Node APIs directly, outside named-tool guards. Those roots
 * keep the advisory policy and the nested-call effort guard, while this hard
 * pre-work gate stays inactive rather than falsely promising coverage or
 * locking the only program entry.
 *
 * @param ctx - host context carrying `tools`.
 * @param agent - candidate Team root.
 * @returns whether direct native subagent delegation can be checked safely.
 */
export function hasDirectNativeDelegation(ctx, agent) {
  try {
    return ctx?.tools !== undefined && typeof ctx.tools.get === 'function'
      && ctx.tools.get(GUARDED_TOOL, agent) !== undefined
  } catch {
    return false
  }
}

function currentRoute(agent) {
  try {
    const current = agent?.model?.current?.()
    if (isObject(current) && hasText(current.provider) && hasText(current.model)) {
      return { provider: current.provider, model: current.model }
    }
  } catch {
    // The diagnostic remains useful even when a caller has no readable route.
  }
  return undefined
}

/**
 * Model-facing feedback for a native subagent call that omitted its routing
 * decision. It is a tool denial only: no child is created, and the next call
 * with all three fields proceeds through the normal subagent pipeline.
 *
 * @param args - parsed native `subagent` arguments.
 * @param route - current parent route, when readable.
 * @returns concise correction instructions.
 */
export function buildRoutingReminder(args, route) {
  const provider = route?.provider ?? '<当前 provider>'
  const model = route?.model ?? '<当前 model>'
  const given = isObject(args) ? args : {}
  const effort = typeof given.reasoning_effort === 'string' && given.reasoning_effort.trim().length > 0
    ? given.reasoning_effort
    : undefined
  const problem = effort !== undefined && !TEAM_EFFORTS.includes(effort)
    ? `本次 reasoning_effort=${JSON.stringify(effort)} 不在团队委派允许的精确小写档位中`
    : '本次 subagent 调用缺少显式的路由或推理强度'
  return `[团队委派规则] ${problem}。本次调用未启动任何子代理。请立即按任务实质选择档位后重试，并在同一次调用中同时传入 provider="${provider}", model="${model}", reasoning_effort="low" | "high" | "max"（档位用不带空白的精确小写值；provider/model 优先用当前主路由，若 list_subagent_models 没列出当前路由则用其允许项）。low=简单检索/机械整理；high=常规多步分析、实现或复核，拿不准时用它；max=复杂审计/跨模块根因/高代价复核；off 不用于团队委派。若这个任务不值得委派，改为自行完成。`
}

/**
 * Evaluate one native tool invocation. Any tool outside the guarded name and
 * every caller outside Team mode pass through untouched.
 *
 * @param ctx - host context carrying `agentTeams`.
 * @param exec - read-only tool execution identity.
 * @returns a denial reason, or undefined to allow normally.
 */
export function checkSubagentRouting(ctx, exec) {
  if (!isObject(exec) || exec.name !== GUARDED_TOOL || exec.agent === undefined || exec.agent === null) {
    return undefined
  }
  if (!isTeamModeEnabled(ctx, exec.agent)) return undefined
  const args = isObject(exec.arguments) ? exec.arguments : {}
  const explicitRoute = hasText(args.provider) && args.provider === args.provider.trim()
    && hasText(args.model) && args.model === args.model.trim()
  const explicitEffort = typeof args.reasoning_effort === 'string' && TEAM_EFFORTS.includes(args.reasoning_effort)
  if (explicitRoute && explicitEffort) return undefined
  return buildRoutingReminder(args, currentRoute(exec.agent))
}

function buildFirstDelegationReminder(toolName, route) {
  const provider = route?.provider ?? '<当前 provider>'
  const model = route?.model ?? '<当前 model>'
  return `[团队委派规则] 智能体团队已开启，但当前用户回合还没有成功启动任何子代理，工具 ${toolName} 已被守卫拦截且未执行。不要改为自己全部独做。请现在先把可独立交付的工作用 subagent 派出去，并由你按任务实质选择档位；在同一次调用中同时传入 provider="${provider}", model="${model}", reasoning_effort="low" | "high" | "max"。简单检索、定位、单点核对或短清单选 low；常规多步分析、实现或复核选 high；复杂审计、跨模块根因、高风险复核选 max。若任务包含多个独立部分，应同时派出多个成员并行。成功启动至少一个子代理后，再用直接工具继续你自己的不重叠工作。`
}

/**
 * Root-only automatic first-step delegation gate. Only active in Team mode.
 * A root may load skills, coordinate, ask the user, or run a program/outer
 * orchestration before delegating, but it cannot start substantive solo work
 * in a turn until at least one child has really been started. Descendants are
 * not forced recursively; the system policy still encourages nested leads to
 * delegate when useful.
 *
 * @param ctx - host context carrying `agentTeams`.
 * @param exec - read-only tool execution identity.
 * @param tracker - tracker returned by {@link createDelegationTracker}.
 * @returns corrective denial text, or undefined to allow normally.
 */
export function checkFirstDelegationGate(ctx, exec, tracker) {
  if (!isObject(exec) || typeof exec.name !== 'string' || exec.agent === undefined || exec.agent === null) {
    return undefined
  }
  if (!isTeamModeEnabled(ctx, exec.agent) || !isTeamRoot(exec.agent)) return undefined
  if (!hasDirectNativeDelegation(ctx, exec.agent)) return undefined
  if (exec.name === GUARDED_TOOL) return undefined
  if (ORIENTATION_TOOLS.includes(exec.name)) {
    return undefined
  }
  if (tracker.hasDelegated(exec.agent)) return undefined
  return buildFirstDelegationReminder(exec.name, currentRoute(exec.agent))
}
