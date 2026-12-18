---
description: "Agent skills: directory layout, SKILL.md format, manifest usage, eager vs on-demand loading, loadSkill rules, limits and safety."
---

# Agent Skills

Skills are reusable instructional Markdown documents an agent can use: house coding rules, compliance checklists, API conventions, style guides. They live on disk and are attached to an agent through its manifest.

---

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

The directory is `agentSkillsDir` in `config/ai.ts`:

```ts
// config/ai.ts
export default defineConfig({
  default: 'openai',
  providers: { /* ... */ },
  agentConfigsDir: 'resources/agent-configs', // default
  agentSkillsDir: 'resources/agent-skills',   // default
})
```

A skill name in a manifest is the file name without `.md` (`jwt-security` resolves `jwt-security.md`). A name with a slash resolves relative to the skills directory (`team/style` resolves `team/style.md`).

---

## Skill file format

A skill is Markdown. A small optional frontmatter sets the description the model sees:

```markdown
---
description: Rules for auditing JWTs and session tokens
---

# JWT security

- Never log a token...
- Verify `exp` and `aud`...
```

The description is resolved in this order: frontmatter `description`, the first `# heading`, then the file name.

---

## Attaching skills to an agent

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

- `skills`: skill names to attach.
- `skillLoading`: `eager` (default) or `on-demand`.
- `stop_steps`: raise it when on-demand loading needs several `loadSkill` calls.

You can override the loading mode for one runner:

```ts
const auditor = await ai.agent('security-auditor', { skillLoading: 'on-demand' })
```

---

## Eager vs. on-demand loading

| Mode | What the model gets | When to use |
| :--- | :--- | :--- |
| `eager` (default) | The full body of every listed skill inside the system prompt. | A few short skills. |
| `on-demand` | Skill names + descriptions only. The model calls the built-in `loadSkill` tool to fetch a body. | Many or large skills, where inlining everything would bloat the prompt. |

In on-demand mode the skill body comes back as a tool result: it stays in the run's history, not in the system prompt.

```ts
// on-demand: the model decides which skill it needs
const result = await auditor.run('Audit this diff.')
```

### `loadSkill` rules

- `loadSkill` is reserved: a caller tool with that name is refused, and a manifest that sets it to `deny` or `ask` is a config error. It always runs with `allow` and goes through `toolGuard`.
- Each `loadSkill` call spends one step of the tool loop.
- `runStructured` has no tool loop, so it always gets the full eager prompt.

---

## Limits and safety

- A skill larger than **256 KB** is not loaded, in either mode.
- A skill that is a symlink pointing outside the skills directory is not loaded.
- Skill content is instructions for the model, not code: review skills you did not write, exactly like prompts.

---

## Related

- [Agents & Manifests](./agents.md) - manifest frontmatter, permissions, sub-agents.
- [Tools & Security Guardrails](./tools-guardrails.md) - how tool permissions and `toolGuard` apply.
- [Configuration](./configuration.md) - `agentConfigsDir`, `agentSkillsDir`.
