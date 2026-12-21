---
description: "Agent skills: directory layout, SKILL.md format, manifest usage, eager vs on-demand loading, loadSkill rules, limits and safety."
---

# Agent Skills

Give an agent reusable instructions - house coding rules, compliance checklists, API conventions, style guides - as
plain Markdown files that live on disk and are attached through the agent's manifest.

## The task: attach a skill to an agent

```markdown
<!-- resources/agent-configs/security-auditor.md -->
---
id: security-auditor
description: Reviews pull requests for security issues
provider: anthropic
model: claude-sonnet-5-5
stop_steps: 8
skills:
  - jwt-security
  - gdpr-compliance
skillLoading: on-demand
---
You are a senior security researcher...
```

```ts
const auditor = await ai.agent('security-auditor')
const result = await auditor.run('Audit this diff.')
```

- `skills`: skill names to attach.
- `skillLoading`: `eager` (default) or `on-demand`.
- `stop_steps`: raise it when on-demand loading needs several `loadSkill` calls.

The loading mode can be overridden for one runner:

```ts
const auditor = await ai.agent('security-auditor', { skillLoading: 'on-demand' })
```

## Where skills live

By default:

```text
resources/
  agent-configs/        # agent manifests (see Agents & Manifests)
    support.md
  agent-skills/         # skills
    jwt-security.md
    gdpr-compliance.md
    house-style.md
```

Both directories are configurable:

```ts
// config/ai.ts
export default defineConfig({
  default: 'openai',
  providers: { /* ... */ },
  agentConfigsDir: 'resources/agent-configs', // default
  agentSkillsDir: 'resources/agent-skills',   // default
})
```

A skill name in a manifest is the file name without `.md` (`jwt-security` resolves `jwt-security.md`). Names must
match `^[A-Za-z0-9][A-Za-z0-9._-]*$`: a name containing a path separator or `..` is refused, and that skill is not loaded.

## Skill file format

A skill is Markdown. Small optional frontmatter sets the description the model sees:

```markdown
---
description: Rules for auditing JWTs and session tokens
---

# JWT security

- Never log a token...
- Verify `exp` and `aud`...
```

The description is resolved in this order: frontmatter `description`, the first `# heading`, then the file name.

## Eager vs. on-demand loading

| Mode | What the model gets | When to use |
| :--- | :--- | :--- |
| `eager` (default) | The full body of every listed skill inside the system prompt. | A few short skills. |
| `on-demand` | Skill names + descriptions only. The model calls the built-in `loadSkill` tool to fetch a body. | Many or large skills, where inlining everything would bloat the prompt. |

In on-demand mode the skill body comes back as a tool result: it stays in the run's history, not in the system prompt.
The model decides which skill it needs:

```ts
// on-demand: the model calls loadSkill when it needs a body
const result = await auditor.run('Audit this diff.')
```

### `loadSkill` rules

- `loadSkill` is reserved: a caller tool with that name is refused, and a manifest that sets it to `deny` or `ask` is
  a config error. It always runs with `allow` and goes through `toolGuard`.
- Each `loadSkill` call spends one step of the tool loop.
- `runStructured` has no tool loop, so it always gets the full eager prompt.

## Limits and safety

- A skill larger than **256 KB** is not loaded, in either mode.
- A skill that is a symlink pointing outside the skills directory is not loaded.
- Skill content is instructions for the model, not code: review skills you did not write, exactly like prompts.

## Related

- [Agents & Manifests](./agent-manifests.md) - manifest frontmatter, permissions, sub-agents.
- [Tools & Security Guardrails](./tools-guardrails.md) - how tool permissions and `toolGuard` apply.
- [Configuration](./configuration.md) - `agentConfigsDir`, `agentSkillsDir`.
