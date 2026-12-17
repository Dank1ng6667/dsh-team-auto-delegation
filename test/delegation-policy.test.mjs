import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

import { apply, inject, name } from '../index.js'
import {
  buildRoutingReminder,
  checkFirstDelegationGate,
  checkSubagentRouting,
  createDelegationTracker,
  hasDelegatedInLatestTurn,
  hasDirectNativeDelegation,
  isTeamModeEnabled,
  isTeamRoot,
  ORIENTATION_TOOLS,
  TEAM_DELEGATION_POLICY,
  TEAM_EFFORTS,
} from '../lib/delegation-policy.js'

const root = { id: 'root', model: { current: () => ({ provider: 'example-provider', model: 'example-model' }) } }
const route = { provider: 'example-provider', model: 'example-model' }
const teams = enabled => ({ isEnabled: () => enabled })

test('policy is specific about autonomy, restraint, explicit routing and quality', () => {
  assert.match(TEAM_DELEGATION_POLICY, /无需等待用户逐次点名、提醒或确认/)
  assert.match(TEAM_DELEGATION_POLICY, /完成质量优先/)
  assert.match(TEAM_DELEGATION_POLICY, /委派是默认工作方式/)
  assert.match(TEAM_DELEGATION_POLICY, /在调用 read、grep、glob、pwsh 等探索工具逐项自己查之前/)
  assert.match(TEAM_DELEGATION_POLICY, /简单检索也派出去并选 `low`/)
  assert.match(TEAM_DELEGATION_POLICY, /执行约束，不是可选建议/)
  assert.match(TEAM_DELEGATION_POLICY, /两个及以上编号项、方面、模块、文件群或子问题/)
  assert.match(TEAM_DELEGATION_POLICY, /出现多个可分别交付的子问题时，优先同时派出多个成员并行/)
  assert.match(TEAM_DELEGATION_POLICY, /即使你自己就是子代理，也同样适用/)
  assert.match(TEAM_DELEGATION_POLICY, /不要凑人数/)
  assert.match(TEAM_DELEGATION_POLICY, /这条规则在可直接调用原生 `subagent` 的团队会话里由运行时自动执行/)
  assert.match(TEAM_DELEGATION_POLICY, /先按上面的要求用 `subagent` 派出成员/)
  assert.match(TEAM_DELEGATION_POLICY, /同一次调用必须显式传/)
  for (const field of ['provider', 'model', 'reasoning_effort']) assert.ok(TEAM_DELEGATION_POLICY.includes(field))
  for (const effort of TEAM_EFFORTS) assert.ok(TEAM_DELEGATION_POLICY.includes('`' + effort + '`'))
  assert.match(TEAM_DELEGATION_POLICY, /`off` 不用于团队委派/)
  assert.match(TEAM_DELEGATION_POLICY, /subagent_fork/)
  assert.equal(TEAM_DELEGATION_POLICY, TEAM_DELEGATION_POLICY.trim())
  assert.ok(TEAM_DELEGATION_POLICY.length < 1800, 'keep the per-request policy compact')
})

test('Team mode is read live and absence or UNAUTHORIZED is simply off', () => {
  assert.equal(isTeamModeEnabled({}, root), false)
  assert.equal(isTeamModeEnabled({ agentTeams: teams(false) }, root), false)
  assert.equal(isTeamModeEnabled({ agentTeams: teams(true) }, root), true)
  for (const nonBoolean of [1, 'true', {}, []]) {
    assert.equal(isTeamModeEnabled({ agentTeams: { isEnabled: () => nonBoolean } }, root), false)
  }
  assert.equal(isTeamModeEnabled({ agentTeams: {} }, root), false)
  assert.equal(isTeamModeEnabled({ agentTeams: { isEnabled: true } }, root), false)
  assert.equal(isTeamModeEnabled({ agentTeams: teams(true) }, undefined), false)
  assert.equal(isTeamModeEnabled({ agentTeams: { isEnabled() { throw Object.assign(new Error('gone'), { code: 'UNAUTHORIZED' }) } } }, root), false)
  assert.throws(
    () => isTeamModeEnabled({ agentTeams: { isEnabled() { throw Object.assign(new Error('corrupt'), { code: 'TEAM_STATE_CORRUPT' }) } } }, root),
    /corrupt/,
  )
})

test('the guard is inert outside Team mode, for other tools and for Agent-less calls', () => {
  for (const [ctx, exec] of [
    [{ agentTeams: teams(false) }, { name: 'subagent', agent: root, arguments: {} }],
    [{ agentTeams: teams(false) }, { name: 'subagent', agent: root, arguments: { reasoning_effort: 'medium' } }],
    [{}, { name: 'subagent', agent: root, arguments: {} }],
    [{ agentTeams: teams(true) }, { name: 'read', agent: root, arguments: {} }],
    [{ agentTeams: teams(true) }, { name: 'run_code', agent: root, arguments: { script: 'tools.subagent({})' } }],
    [{ agentTeams: teams(true) }, { name: 'subagent', arguments: {} }],
    [{ agentTeams: teams(true) }, { name: 'subagent_fork', agent: root, arguments: {} }],
  ]) {
    assert.equal(checkSubagentRouting(ctx, exec), undefined)
  }
})

test('all three governed efforts pass only with an explicit provider and model', () => {
  for (const reasoning_effort of ['low', 'high', 'max']) {
    assert.equal(
      checkSubagentRouting(
        { agentTeams: teams(true) },
        { name: 'subagent', agent: root, arguments: { ...route, reasoning_effort } },
      ),
      undefined,
    )
  }
  for (const args of [
    {},
    { ...route },
    { ...route, reasoning_effort: '' },
    { ...route, reasoning_effort: '   ' },
    { ...route, reasoning_effort: 'off' },
    { ...route, reasoning_effort: 'medium' },
    { ...route, reasoning_effort: 'LOW' },
    { reasoning_effort: 'high', model: route.model },
    { reasoning_effort: 'high' },
    { provider: '', model: route.model, reasoning_effort: 'high' },
    { provider: route.provider, model: '  ', reasoning_effort: 'high' },
  ]) {
    const reason = checkSubagentRouting({ agentTeams: teams(true) }, { name: 'subagent', agent: root, arguments: args })
    assert.equal(typeof reason, 'string', JSON.stringify(args))
    assert.match(reason, /本次调用未启动任何子代理/)
    assert.match(reason, /low.*high.*max/)
    assert.match(reason, /若这个任务不值得委派，改为自行完成/)
  }
})

test('routing guard governs real descendant identities and passes the exact caller to Team', () => {
  const child = {
    ...root,
    session: { header: { origin: 'subagent', delegationDepth: 1 } },
  }
  const seen = []
  const ctx = { agentTeams: { isEnabled(agent) { seen.push(agent); return true } } }
  assert.match(checkSubagentRouting(ctx, { name: 'subagent', agent: child, arguments: {} }), /缺少显式的路由或推理强度/)
  assert.match(checkSubagentRouting(ctx, { name: 'subagent', agent: child, arguments: { ...route, reasoning_effort: 'off' } }), /精确小写档位/)
  assert.equal(checkSubagentRouting(ctx, { name: 'subagent', agent: child, arguments: { ...route, reasoning_effort: 'low' } }), undefined)
  assert.deepEqual(seen, [child, child, child])
})

test('denial gives the actual route and distinguishes an unsupported effort', () => {
  const missing = checkSubagentRouting({ agentTeams: teams(true) }, { name: 'subagent', agent: root, arguments: {} })
  assert.match(missing, /缺少显式的路由或推理强度/)
  assert.ok(missing.includes('provider="example-provider"'))
  assert.ok(missing.includes('model="example-model"'))

  const invalid = checkSubagentRouting(
    { agentTeams: teams(true) },
    { name: 'subagent', agent: root, arguments: { ...route, reasoning_effort: 'off' } },
  )
  assert.match(invalid, /reasoning_effort="off" 不在团队委派允许的精确小写档位中/)

  const padded = checkSubagentRouting(
    { agentTeams: teams(true) },
    { name: 'subagent', agent: root, arguments: { ...route, reasoning_effort: ' high ' } },
  )
  assert.match(padded, /reasoning_effort=" high "/)
  assert.match(padded, /不带空白的精确小写值/)

  const paddedRoute = checkSubagentRouting(
    { agentTeams: teams(true) },
    { name: 'subagent', agent: root, arguments: { provider: ' example-provider', model: route.model, reasoning_effort: 'high' } },
  )
  assert.match(paddedRoute, /缺少显式的路由或推理强度/)

  const high = checkSubagentRouting(
    { agentTeams: teams(true) },
    { name: 'subagent', agent: root, arguments: { ...route, reasoning_effort: 'high' }, signal: new AbortController().signal },
  )
  assert.equal(high, undefined, 'extra execution context does not affect validation')
})

test('diagnostics tolerate missing or throwing route readers and malformed arguments', () => {
  const throwing = { id: 'x', model: { current() { throw new Error('not ready') } } }
  const reason = checkSubagentRouting({ agentTeams: teams(true) }, { name: 'subagent', agent: throwing, arguments: null })
  assert.match(reason, /provider="<当前 provider>"/)
  assert.match(reason, /model="<当前 model>"/)
  assert.match(buildRoutingReminder(undefined, undefined), /provider="<当前 provider>".*model="<当前 model>".*reasoning_effort="low" \| "high" \| "max"/)
  for (const exec of [null, [], 42, 'text']) {
    assert.equal(checkSubagentRouting({ agentTeams: teams(true) }, exec), undefined)
    assert.equal(checkFirstDelegationGate({ agentTeams: teams(true) }, exec, { hasDelegated: () => false }), undefined)
  }
  for (const args of [[], 'x', 42, null]) {
    const r = checkSubagentRouting({ agentTeams: teams(true) }, { name: 'subagent', agent: root, arguments: args })
    assert.match(r, /缺少显式的路由或推理强度/)
  }
  for (const bad of [null, 1, {}, [], true]) {
    const r = checkSubagentRouting({ agentTeams: teams(true) }, {
      name: 'subagent', agent: root, arguments: { provider: bad, model: bad, reasoning_effort: bad },
    })
    assert.equal(typeof r, 'string')
  }
  assert.match(checkSubagentRouting({ agentTeams: teams(true) }, {
    name: 'subagent', agent: { id: 'x' }, arguments: { ...route, reasoning_effort: 'high\n' },
  }), /reasoning_effort="high\\n"/)
})

const human = time => ({ type: 'user/message', time, data: { source: { kind: 'user' } } })
const child = (time, name = 'worker') => ({ type: 'subagent/catalog', time, data: { name, childCreatedAt: time } })

test('activity fold resets only for a real human task, not a background wake turn', () => {
  assert.equal(hasDelegatedInLatestTurn(undefined), false)
  assert.equal(hasDelegatedInLatestTurn([]), false)
  assert.equal(hasDelegatedInLatestTurn([{ type: 'turn/start' }, { type: 'tool/call', data: { name: 'read' } }]), false)
  assert.equal(hasDelegatedInLatestTurn([human(100), { type: 'turn/start' }, child(120)]), true)
  // A settlement wake opens a host turn without a new human prompt: stay unlocked.
  assert.equal(hasDelegatedInLatestTurn([human(100), child(120), { type: 'turn/start' }]), true)
  assert.equal(hasDelegatedInLatestTurn([
    human(100), child(120), { type: 'turn/start' },
    { type: 'user/message', time: 150, data: { source: { kind: 'subagent-settled' } } },
    { type: 'user/message', time: 160, data: { source: { kind: 'agent-message' } } },
  ]), true)
  // Only a new real human message opens a new task that needs fresh delegation.
  assert.equal(hasDelegatedInLatestTurn([human(100), child(120), { type: 'turn/start' }, human(200)]), false)
  // A late catalog from a workflow started before the new human prompt cannot pay for the new task.
  assert.equal(hasDelegatedInLatestTurn([human(100), child(120), human(200), child(180, 'old-workflow')]), false)
  assert.equal(hasDelegatedInLatestTurn([human(200), child(180, 'old-workflow')]), false)
  assert.equal(hasDelegatedInLatestTurn([human(200), child(220, 'new-worker')]), true)
  assert.equal(hasDelegatedInLatestTurn([{ type: 'turn/start' }, { type: 'tool/call', data: { name: 'send_message', callId: 'm1' } }]), false)
  assert.equal(hasDelegatedInLatestTurn([
    { type: 'turn/start' },
    { type: 'tool/call', data: { name: 'send_message', callId: 'm1' } },
    { type: 'tool/result', data: { message: { toolCallId: 'm1', isError: true } } },
  ]), false)
  assert.equal(hasDelegatedInLatestTurn([
    { type: 'turn/start' },
    { type: 'tool/call', data: { name: 'send_message', callId: 'm1' } },
    { type: 'tool/result', data: { message: { toolCallId: 'other', isError: false } } },
  ]), false)
  assert.equal(hasDelegatedInLatestTurn([
    { type: 'turn/start' },
    { type: 'tool/call', data: { name: 'send_message', callId: 'm1' } },
    { type: 'tool/result', data: { message: { toolCallId: 'm1', isError: false } } },
  ]), true)
  assert.equal(hasDelegatedInLatestTurn([
    { type: 'turn/start' },
    { type: 'tool/call', data: { name: 'send_message', callId: 'm1' } },
    { type: 'tool/result', data: { toolCallId: 'm1', isError: false } },
  ]), true, 'accepts the flat result form')
  assert.equal(hasDelegatedInLatestTurn([
    { type: 'turn/start' },
    { type: 'tool/call', data: { name: 'send_message', callId: 'm1' } },
    { type: 'tool/result', data: { message: { toolCallId: 'm1', isError: false } } },
    { type: 'turn/start' },
  ]), true, 'an internal wake keeps prior successful delivery')
  assert.equal(hasDelegatedInLatestTurn([
    { type: 'turn/start' },
    { type: 'tool/call', data: { name: 'send_message', callId: 'm1' } },
    { type: 'turn/start' },
    { type: 'tool/result', data: { message: { toolCallId: 'm1', isError: false } } },
  ]), false, 'a turn boundary clears unresolved sends even without a human prompt')
  assert.equal(hasDelegatedInLatestTurn([{ type: 'turn/start' }, { type: 'tool/call', data: { name: 'subagent' } }]), false)
})

function trackedRoot(events = []) {
  return {
    ...root,
    session: {
      header: { delegationDepth: 0 },
      snapshotEvents: () => events,
    },
  }
}

function trackerHarness(initial = {}) {
  const handlers = new Map()
  const ctx = {
    on(name, fn, options) {
      assert.equal(name, 'session/event')
      assert.deepEqual(options, { global: true })
      handlers.set(name, fn)
      return () => handlers.delete(name)
    },
  }
  const tracker = createDelegationTracker(ctx)
  assert.equal(typeof tracker.hasDelegated, 'function')
  const fire = (event, session = initial.session) => handlers.get('session/event')(session, event)
  return { tracker, fire, ctx }
}

test('first-delegation gate is root-only, Team-only, and permits orientation tools', () => {
  const rootAgent = trackedRoot()
  const child = { ...root, session: { header: { origin: 'subagent', delegationDepth: 1 } } }
  assert.equal(isTeamRoot(rootAgent), true)
  assert.equal(isTeamRoot(child), false)
  assert.equal(isTeamRoot({}), false)
  // Each negative differs from the valid root in exactly one condition.
  for (const header of [
    { origin: 'subagent', delegationDepth: 0 },
    { delegationDepth: 1 },
    { delegationDepth: '0' },
    null,
  ]) {
    assert.equal(isTeamRoot({ model: root.model, session: { header } }), false)
  }
  const { tracker } = trackerHarness()
  const nativeGet = () => ({ name: 'subagent' })
  const ctx = { agentTeams: teams(true), tools: { get: nativeGet } }
  for (const name of ['read', 'grep', 'glob', 'pwsh', 'apply_patch', 'web_search', 'terminal_send', 'subagent_fork', 'workflow', 'run_code']) {
    const reason = checkFirstDelegationGate(ctx, { name, agent: rootAgent, arguments: {} }, tracker)
    assert.equal(typeof reason, 'string', name)
    assert.ok(reason.includes(name))
    assert.match(reason, /还没有成功启动任何子代理/)
    assert.match(reason, /工具 .* 已被守卫拦截且未执行/)
    assert.match(reason, /不要改为自己全部独做/)
    assert.ok(reason.includes('provider="example-provider"'))
    assert.ok(reason.includes('model="example-model"'))
    assert.match(reason, /简单检索.*选 low.*常规多步.*选 high.*复杂审计.*选 max/)
    assert.match(reason, /成功启动至少一个子代理后/)
  }
  // Native subagent is checked by the routing guard; orientation tools pass this gate.
  assert.equal(checkFirstDelegationGate(ctx, { name: 'subagent', agent: rootAgent, arguments: {} }, tracker), undefined)
  assert.deepEqual([...ORIENTATION_TOOLS].sort(), [
    'ask_user_question', 'list_agents', 'list_subagent_models', 'load_skill',
    'send_message', 'skill', 'team_task_create', 'team_task_get', 'team_task_list',
    'team_task_update', 'timeline_pull', 'timeline_read', 'timeline_reply', 'timeline_tasks',
    'timeline_tree', 'wait_agent',
  ])
  for (const name of ORIENTATION_TOOLS) {
    assert.equal(checkFirstDelegationGate(ctx, { name, agent: rootAgent, arguments: {} }, tracker), undefined, name)
  }
  for (const name of ['timeline', 'Timeline_pull', 'timeline_custom', 'x_timeline_pull']) {
    assert.match(checkFirstDelegationGate(ctx, { name, agent: rootAgent, arguments: {} }, tracker), /团队委派规则/, name)
  }
  // PTC roots expose only their program entry, not native subagent directly; hard gate stays inactive there.
  assert.equal(hasDirectNativeDelegation(ctx, rootAgent), true)
  assert.equal(hasDirectNativeDelegation({ tools: { get: () => undefined } }, rootAgent), false)
  assert.equal(hasDirectNativeDelegation({}, rootAgent), false)
  assert.equal(hasDirectNativeDelegation({ tools: { get() { throw new Error('poisoned') } } }, rootAgent), false)
  assert.equal(checkFirstDelegationGate({ agentTeams: teams(true), tools: { get: () => undefined } }, { name: 'read', agent: rootAgent, arguments: {} }, tracker), undefined)
  // A descendant is not forced into recursive spawning by this hard gate.
  assert.equal(checkFirstDelegationGate(ctx, { name: 'read', agent: child, arguments: {} }, tracker), undefined)
  assert.equal(checkFirstDelegationGate({ agentTeams: teams(false), tools: { get: nativeGet } }, { name: 'read', agent: rootAgent, arguments: {} }, tracker), undefined)
  assert.equal(checkFirstDelegationGate(ctx, { name: 'read', arguments: {} }, tracker), undefined)
})

test('live tracker allows background settlement integration and resets only on a human prompt', () => {
  const session = { header: {}, snapshotEvents: () => [] }
  const agent = { ...root, session }
  const bus = trackerHarness({ session })
  const ctx = { agentTeams: teams(true), tools: { get: () => ({}) } }
  const tool = name => ({ name, agent, arguments: {} })
  assert.match(checkFirstDelegationGate(ctx, tool('read'), bus.tracker), /团队委派规则/)
  // An attempted but rejected spawn appends no catalog event and does not unlock.
  bus.fire({ type: 'tool/call', data: { name: 'subagent' } })
  assert.match(checkFirstDelegationGate(ctx, tool('read'), bus.tracker), /团队委派规则/)
  bus.fire({ type: 'subagent/catalog', data: { name: 'worker' } })
  assert.equal(checkFirstDelegationGate(ctx, tool('read'), bus.tracker), undefined)
  assert.equal(checkFirstDelegationGate(ctx, tool('apply_patch'), bus.tracker), undefined)
  // Automatic settlement/relay wakes stay unlocked so the root can verify and integrate its children.
  bus.fire({ type: 'turn/start', data: { turn: 2 } })
  bus.fire({ type: 'user/message', time: 150, data: { source: { kind: 'subagent-settled' } } })
  assert.equal(checkFirstDelegationGate(ctx, tool('read'), bus.tracker), undefined)
  assert.equal(checkFirstDelegationGate(ctx, tool('pwsh'), bus.tracker), undefined)
  // A real new human prompt resets the task requirement.
  bus.fire(human(1000))
  assert.match(checkFirstDelegationGate(ctx, tool('read'), bus.tracker), /团队委派规则/)
  // Continuing an existing teammate counts only after a non-error result for that exact call.
  bus.fire({ type: 'tool/call', data: { name: 'send_message', callId: 'send-1' } })
  assert.match(checkFirstDelegationGate(ctx, tool('read'), bus.tracker), /团队委派规则/)
  bus.fire({ type: 'tool/result', data: { message: { toolCallId: 'send-1', isError: false } } })
  assert.equal(checkFirstDelegationGate(ctx, tool('read'), bus.tracker), undefined)
})

test('tracker lazily initializes existing sessions from committed turn history', () => {
  const alreadyDelegated = trackedRoot([
    human(100),
    { type: 'turn/start' },
    child(120, 'worker'),
    { type: 'tool/call', data: { name: 'read' } },
  ])
  const previousTurnOnly = trackedRoot([
    human(100),
    child(120, 'old-worker'),
    { type: 'turn/start' },
    human(200),
  ])
  const a = trackerHarness({ session: alreadyDelegated.session })
  const b = trackerHarness({ session: previousTurnOnly.session })
  const ctx = { agentTeams: teams(true), tools: { get: () => ({}) } }
  assert.equal(checkFirstDelegationGate(ctx, { name: 'read', agent: alreadyDelegated, arguments: {} }, a.tracker), undefined)
  assert.match(checkFirstDelegationGate(ctx, { name: 'read', agent: previousTurnOnly, arguments: {} }, b.tracker), /团队委派规则/)
})

test('one tracker isolates sessions, caches lazy reads, and tolerates broken or malformed history', () => {
  let s3Reads = 0
  const s1 = { header: {}, snapshotEvents: () => [] }
  const s2 = { header: {}, snapshotEvents: () => [] }
  const s3 = { header: {}, snapshotEvents: () => { s3Reads++; return [{ type: 'subagent/catalog' }] } }
  const s4 = { header: {}, snapshotEvents: () => { throw new Error('snapshot unavailable') } }
  const s5 = { header: {}, snapshotEvents: () => [null, 42, { type: 'tool/call', data: null }, { type: 'tool/call' }] }
  const bus = trackerHarness()
  const ctx = { agentTeams: teams(true), tools: { get: () => ({}) } }
  const read = session => ({ name: 'read', agent: { ...root, session }, arguments: {} })
  assert.match(checkFirstDelegationGate(ctx, read(s1), bus.tracker), /团队委派规则/)
  assert.match(checkFirstDelegationGate(ctx, read(s2), bus.tracker), /团队委派规则/)
  bus.fire({ type: 'subagent/catalog' }, s1)
  assert.equal(checkFirstDelegationGate(ctx, read(s1), bus.tracker), undefined)
  assert.match(checkFirstDelegationGate(ctx, read(s2), bus.tracker), /团队委派规则/)
  bus.fire({ type: 'turn/start' }, s2)
  bus.fire(human(1000), s2)
  assert.equal(checkFirstDelegationGate(ctx, read(s1), bus.tracker), undefined, 'another session prompt does not relock s1')
  assert.equal(checkFirstDelegationGate(ctx, read(s1), bus.tracker), undefined)
  bus.fire({ type: 'tool/call', data: { name: 'send_message', callId: 'follow-up' } }, s2)
  assert.match(checkFirstDelegationGate(ctx, read(s2), bus.tracker), /团队委派规则/)
  bus.fire({ type: 'tool/result', data: { message: { toolCallId: 'follow-up', isError: false } } }, s2)
  assert.equal(checkFirstDelegationGate(ctx, read(s2), bus.tracker), undefined)
  assert.equal(checkFirstDelegationGate(ctx, read(s3), bus.tracker), undefined)
  assert.equal(checkFirstDelegationGate(ctx, read(s3), bus.tracker), undefined)
  assert.equal(s3Reads, 1)
  assert.match(checkFirstDelegationGate(ctx, read(s4), bus.tracker), /团队委派规则/)
  assert.match(checkFirstDelegationGate(ctx, read(s5), bus.tracker), /团队委派规则/)
  assert.equal(hasDelegatedInLatestTurn({}), false)
  assert.equal(hasDelegatedInLatestTurn([null, { type: 'tool/call', data: null }]), false)
})

test('a send already pending at lazy initialization unlocks only on its successful matching result', () => {
  const session = {
    header: {},
    snapshotEvents: () => [
      { type: 'turn/start' },
      { type: 'tool/call', data: { name: 'send_message', callId: 'pending-1' } },
    ],
  }
  const agent = { ...root, session }
  const bus = trackerHarness({ session })
  const ctx = { agentTeams: teams(true), tools: { get: () => ({}) } }
  const read = { name: 'read', agent, arguments: {} }
  assert.match(checkFirstDelegationGate(ctx, read, bus.tracker), /团队委派规则/)
  bus.fire({ type: 'tool/result', data: { message: { toolCallId: 'pending-1', isError: true } } })
  assert.match(checkFirstDelegationGate(ctx, read, bus.tracker), /团队委派规则/)
  bus.fire({ type: 'tool/result', data: { message: { toolCallId: 'pending-1', isError: false } } })
  assert.equal(checkFirstDelegationGate(ctx, read, bus.tracker), undefined)
})

test('apply owns both effects, reads Team mode live, and its callbacks keep working after registration', () => {
  let enabled = false
  const guards = []
  const sections = []
  const effects = []
  const disposers = []
  const handlers = new Map()
  const liveRoot = trackedRoot()
  const ctx = {
    agentTeams: { isEnabled: agent => enabled && agent !== undefined },
    tools: {
      get(name, agent) {
        assert.equal(name, 'subagent')
        assert.equal(agent, liveRoot)
        return { name: 'subagent' }
      },
      guard(fn) {
        guards.push(fn)
        const dispose = () => { guards.splice(guards.indexOf(fn), 1) }
        return dispose
      },
    },
    systemPrompt: {
      getSectionOrder(key) {
        assert.equal(key, 'TEAM_POLICY')
        return 600
      },
      section(def) {
        sections.push(def)
        const dispose = () => { sections.splice(sections.indexOf(def), 1) }
        return dispose
      },
    },
    on(event, fn) {
      assert.equal(event, 'session/event')
      handlers.set(event, fn)
      return () => handlers.delete(event)
    },
    effect(create, label) {
      const dispose = create()
      disposers.push(dispose)
      effects.push(label)
      return dispose
    },
  }
  apply(ctx)
  assert.equal(name, 'team-auto-delegation')
  assert.deepEqual(inject, ['agentTeams', 'tools', 'systemPrompt'])
  assert.deepEqual(effects, ['team-auto-delegation.guard', 'team-auto-delegation.policy'])
  assert.equal(guards.length, 1)
  assert.equal(sections.length, 1)
  const def = sections[0]
  assert.equal(def.name, 'team:auto-delegation')
  assert.equal(def.order, 600)
  assert.equal(def.interpolate, false)
  assert.match(def.retirement, /自主委派与推理分档规则已停用/)

  // The same registered callbacks change behavior when the Team toggle flips.
  assert.equal(def.text({ agent: root }), '')
  assert.equal(guards[0]({ name: 'subagent', agent: root, arguments: {} }), undefined)
  enabled = true
  assert.equal(def.text({ agent: root }), TEAM_DELEGATION_POLICY)
  const childAgent = { ...root, session: { header: { origin: 'subagent', delegationDepth: 1 } } }
  assert.equal(def.text({ agent: childAgent }), TEAM_DELEGATION_POLICY)
  assert.match(guards[0]({ name: 'subagent', agent: root, arguments: {} }), /团队委派规则/)
  assert.equal(guards[0]({ name: 'subagent', agent: root, arguments: { ...route, reasoning_effort: 'max' } }), undefined)
  // Combined guard: a Team root cannot read before delegating; real catalog unlock is live.
  assert.match(guards[0]({ name: 'read', agent: liveRoot, arguments: {} }), /当前用户回合还没有成功启动任何子代理/)
  assert.match(guards[0]({ name: 'apply_patch', agent: liveRoot, arguments: {} }), /团队委派规则/)
  handlers.get('session/event')(liveRoot.session, { type: 'subagent/catalog', data: { name: 'worker' } })
  assert.equal(guards[0]({ name: 'read', agent: liveRoot, arguments: {} }), undefined)
  // A background settlement wake is not a new human task: integration tools stay available.
  handlers.get('session/event')(liveRoot.session, { type: 'turn/start', data: { turn: 2 } })
  assert.equal(guards[0]({ name: 'pwsh', agent: liveRoot, arguments: {} }), undefined)
  handlers.get('session/event')(liveRoot.session, { type: 'user/message', time: 100, data: { source: { kind: 'subagent-settled' } } })
  assert.equal(guards[0]({ name: 'pwsh', agent: liveRoot, arguments: {} }), undefined)
  // A real human message opens a new task and re-arms the gate.
  handlers.get('session/event')(liveRoot.session, human(200))
  assert.match(guards[0]({ name: 'pwsh', agent: liveRoot, arguments: {} }), /团队委派规则/)
  // A missing-effort spawn is still governed by the routing check rather than passing as valid.
  assert.match(guards[0]({ name: 'subagent', agent: liveRoot, arguments: {} }), /缺少显式的路由或推理强度/)
  handlers.get('session/event')(liveRoot.session, { type: 'subagent/catalog', data: { name: 'worker' } })
  assert.match(guards[0]({ name: 'subagent', agent: liveRoot, arguments: {} }), /缺少显式的路由或推理强度/)
  enabled = false
  assert.equal(def.text({ agent: root }), '')
  assert.equal(guards[0]({ name: 'read', agent: liveRoot, arguments: {} }), undefined)

  // Disposing the returned effects unregisters each contribution exactly once.
  for (const dispose of disposers) dispose()
  assert.equal(guards.length, 0)
  assert.equal(sections.length, 0)
})

test('bundle manifest, metadata and icon are packaged and parseable', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
  const pkg = JSON.parse(read('../package.json'))
  assert.equal(pkg.name, 'dsh-team-auto-delegation')
  assert.equal(pkg.version, '0.1.0')
  assert.equal(pkg.private, undefined)
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.repository.url, 'git+https://github.com/Dank1ng6667/dsh-team-auto-delegation.git')
  assert.equal(pkg.dependencies, undefined)
  assert.equal(pkg.peerDependencies, undefined)
  assert.equal(pkg.scripts.postinstall, undefined)
  assert.equal(name, 'team-auto-delegation')
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.2')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.main, './index.js')
  assert.equal(pkg.exports['.'], './index.js')
  assert.ok(pkg.files.includes('locale'))
  assert.ok(read('../cordis.patch.yml').includes('name: dsh-team-auto-delegation'))
  for (const lang of ['zh', 'en']) {
    const meta = JSON.parse(read(`../locale/${lang}.json`)).meta
    assert.ok(meta.title.length > 0)
    assert.ok(meta.description.length > 0)
  }
  const icon = read('../icon.svg')
  assert.match(icon, /^<svg\b[^>]*viewBox="0 0 64 64"/)
  assert.match(icon, /<\/svg>\s*$/)
  assert.ok(Buffer.byteLength(icon) < 256 * 1024)
  for (const file of [
    'index.js', 'lib/delegation-policy.js', 'cordis.patch.yml', 'README.md', 'README.zh-CN.md',
    'CHANGELOG.md', 'LICENSE', 'icon.svg', 'assets/icon-180.png', 'locale/zh.json', 'locale/en.json',
  ]) {
    assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file)
  }
  assert.match(read('../LICENSE'), /^MIT License\b/)
})
