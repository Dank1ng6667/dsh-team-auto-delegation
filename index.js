/**
 * Team-only delegation policy for DeepSeek Harness.
 *
 * Two small, reversible contributions:
 * 1. a fixed system-prompt section evaluated against the live Team selection;
 * 2. a monotonic tool guard requiring an explicit, supported effort only for
 *    native `subagent` calls made from a Team-enabled tree.
 *
 * Native routing, authorization, child creation, the Team task board, and the
 * UI are left to the shipped plugins.
 */
import {
  checkFirstDelegationGate,
  checkSubagentRouting,
  createDelegationTracker,
  isTeamModeEnabled,
  TEAM_DELEGATION_POLICY,
} from './lib/delegation-policy.js'

export {
  buildRoutingReminder,
  checkFirstDelegationGate,
  checkSubagentRouting,
  createDelegationTracker,
  GUARDED_TOOL,
  hasDelegatedInLatestTurn,
  hasDirectNativeDelegation,
  isTeamModeEnabled,
  isTeamRoot,
  ORIENTATION_TOOLS,
  TEAM_DELEGATION_POLICY,
  TEAM_EFFORTS,
} from './lib/delegation-policy.js'

export const name = 'team-auto-delegation'
export const inject = ['agentTeams', 'tools', 'systemPrompt']

/**
 * Install the policy and guard in this plugin's context. Both registrations
 * are effects owned by the plugin, so HMR unload removes them.
 *
 * @param ctx - plugin-scoped Cordis context.
 */
export function apply(ctx) {
  const delegation = createDelegationTracker(ctx)
  ctx.effect(
    () => ctx.tools.guard(exec => checkFirstDelegationGate(ctx, exec, delegation)
      ?? checkSubagentRouting(ctx, exec)),
    'team-auto-delegation.guard',
  )
  ctx.effect(
    () => ctx.systemPrompt.section({
      name: 'team:auto-delegation',
      // Follow the shipped Team policy, ahead of tool manuals.
      order: ctx.systemPrompt.getSectionOrder('TEAM_POLICY'),
      interpolate: false,
      retirement: '智能体团队自主委派与推理分档规则已停用；后续按当前工具说明处理。',
      text: ({ agent }) => isTeamModeEnabled(ctx, agent) ? TEAM_DELEGATION_POLICY : '',
    }),
    'team-auto-delegation.policy',
  )
}
