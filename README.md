> **Note:** This repository contains Anthropic's implementation of skills for Claude. For information about the Agent Skills standard, see [agentskills.io](http://agentskills.io).

[![skills.sh](https://skills.sh/b/anthropics/skills)](https://skills.sh/anthropics/skills)

# Skills
Skills are folders of instructions, scripts, and resources that Claude loads dynamically to improve performance on specialized tasks. Skills teach Claude how to complete specific tasks in a repeatable way, whether that's creating documents with your company's brand guidelines, analyzing data using your organization's specific workflows, or automating personal tasks.

For more information, check out:
- [What are skills?](https://support.claude.com/en/articles/12512176-what-are-skills)
- [Using skills in Claude](https://support.claude.com/en/articles/12512180-using-skills-in-claude)
- [How to create custom skills](https://support.claude.com/en/articles/12512198-creating-custom-skills)
- [Equipping agents for the real world with Agent Skills](https://anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills)

# About This Repository

This repository contains skills that demonstrate what's possible with Claude's skills system. These skills range from creative applications (art, music, design) to technical tasks (testing web apps, MCP server generation) to enterprise workflows (communications, branding, etc.).

Each skill is self-contained in its own folder with a `SKILL.md` file containing the instructions and metadata that Claude uses. Browse through these skills to get inspiration for your own skills or to understand different patterns and approaches.

Many skills in this repo are open source (Apache 2.0). We've also included the document creation & editing skills that power [Claude's document capabilities](https://www.anthropic.com/news/create-files) under the hood in the [`skills/docx`](./skills/docx), [`skills/pdf`](./skills/pdf), [`skills/pptx`](./skills/pptx), and [`skills/xlsx`](./skills/xlsx) subfolders. These are source-available, not open source, but we wanted to share these with developers as a reference for more complex skills that are actively used in a production AI application.

## Disclaimer

**These skills are provided for demonstration and educational purposes only.** While some of these capabilities may be available in Claude, the implementations and behaviors you receive from Claude may differ from what is shown in these skills. These skills are meant to illustrate patterns and possibilities. Always test skills thoroughly in your own environment before relying on them for critical tasks.

# Skill Sets
- [./skills](./skills): Skill examples for Creative & Design, Development & Technical, Enterprise & Communication, and Document Skills
  - [./skills/voicestudio](./skills/voicestudio): Third-party skill for local speech generation, transcription, cloning and dubbing with [VoiceStudio](https://github.com/debpalash/VoiceStudio) (AGPL-3.0, copied unchanged from upstream @ 40c5e3c); included in `example-skills`
- [./spec](./spec): The Agent Skills specification
- [./template](./template): Skill template
- [./plugins/linkedin-skills](./plugins/linkedin-skills): Third-party LinkedIn marketing skills (MIT, vendored from [sergebulaev/linkedin-skills](https://github.com/sergebulaev/linkedin-skills)); install with `/plugin install linkedin-skills@ade0605-skills`
- [./plugins/social-sdk](./plugins/social-sdk): Third-party Social SDK integration skill (MIT, vendored from [opencoredev/social-sdk](https://github.com/opencoredev/social-sdk)); install with `/plugin install social-sdk@ade0605-skills`
- [./plugins/devils-advocate](./plugins/devils-advocate): Third-party adversarial self-critique plugin (MIT, vendored from [brandonsimpson/devils-advocate](https://github.com/brandonsimpson/devils-advocate)); install with `/plugin install devils-advocate@ade0605-skills`
- `openmontage`: Third-party agentic video production system (AGPL-3.0, from [calesthio/openmontage](https://github.com/calesthio/openmontage)); not vendored and not a plugin, it runs as its own project. See [Installing OpenMontage](#installing-openmontage) below
- `rea`: Third-party reverse engineering plugin (MIT, from [morluto/rea](https://github.com/morluto/rea)); not vendored, it installs the pinned `rea-agents@6.8.0` npm package. See [Installing rea](#installing-rea) below

# Try in Claude Code, Claude.ai, and the API

## Claude Code
You can register this repository as a Claude Code Plugin marketplace by running the following command in Claude Code:
```
/plugin marketplace add anthropics/skills
```

Then, to install a specific set of skills:
1. Select `Browse and install plugins`
2. Select `anthropic-agent-skills`
3. Select `document-skills` or `example-skills`
4. Select `Install now`

Alternatively, directly install either Plugin via:
```
/plugin install document-skills@anthropic-agent-skills
/plugin install example-skills@anthropic-agent-skills
```

After installing the plugin, you can use the skill by just mentioning it. For instance, if you install the `document-skills` plugin from the marketplace, you can ask Claude Code to do something like: "Use the PDF skill to extract the form fields from `path/to/some-file.pdf`"

### Installing rea

[REA (Reverse Engineer Anything)](https://github.com/morluto/rea) runs an MCP server, so it works in Claude Code only, not as a Claude.ai upload.

1. Add this repository as a marketplace (once):
   ```
   /plugin marketplace add Ade0605/skills
   ```
   If you added it earlier, refresh it instead with `/plugin marketplace update ade0605-skills`.
2. Install the plugin:
   ```
   /plugin install rea@ade0605-skills
   ```
   Or run `/plugin` and choose `Browse and install plugins` → `ade0605-skills` → `rea` → `Install now`.
3. Restart Claude Code, then run `/mcp` and check that `rea` is listed.

The first start downloads the `rea-agents` npm package (version 6.8.0, about 49 MB).

**Requirements**

- Claude Code (CLI, desktop app or IDE extension)
- Node.js 22.x (>=22.23.4), 24.x (>=24.22.1) or 26.12.1+, plus npm. Check with `node --version`

Some targets need extra tools:

| To analyze | You also need |
|---|---|
| JavaScript / Electron apps, websites | Nothing extra (on Linux, a procps-compatible `ps`) |
| Native binaries | Hopper, Ghidra, IDA or Kuna |
| Android apps | Headless JADX and a full JDK |
| Firmware | Binwalk or Unblob (Linux) |
| Network or packet captures | mitmproxy or TShark, depending on the format |
| SQLite databases | Node.js 24.x (>=24.15) or 26+ |

`npx rea-agents setup` detects which tools you have and can install Hopper with your approval. See the [REA docs](https://rea.tools/guides/) for details.

### Installing OpenMontage

[OpenMontage](https://github.com/calesthio/openmontage) turns Claude Code into a video production studio: research, script, asset generation, editing and rendering. It is a full project with its own Python and Node.js setup and agent instructions (`CLAUDE.md`, `AGENT_GUIDE.md`), so you install it as a separate folder and open Claude Code inside it. It is not a plugin from this marketplace.

1. Clone it and run setup:
   ```bash
   git clone https://github.com/calesthio/OpenMontage.git
   cd OpenMontage
   make setup
   ```
   `make setup` creates a `.venv`, installs the Python requirements, the Remotion composer (`npm install`), Piper offline TTS, and copies `.env.example` to `.env`.
2. Optional: add API keys to `.env` (FAL, Pexels, ElevenLabs, OpenAI, Google and others). Every key is optional; more keys unlock more providers.
3. Start Claude Code in the `OpenMontage` folder and describe the video, for example: "Make a 60-second animated explainer about how neural networks learn."

No `make`? On macOS/Linux run:
```bash
python3 -m venv .venv && source .venv/bin/activate && python -m pip install -r requirements.txt && (cd remotion-composer && npm install) && python -m pip install piper-tts && cp .env.example .env
```

**Requirements**

- Python 3.10+
- FFmpeg (`brew install ffmpeg` or `sudo apt install ffmpeg`)
- Node.js 18+
- Optional: an NVIDIA GPU, then `make install-gpu` for free local video generation

OpenMontage is licensed AGPL-3.0. Last checked at commit `195eab2`.

## Claude.ai

These example skills are all already available to paid plans in Claude.ai. 

To use any skill from this repository or upload custom skills, follow the instructions in [Using skills in Claude](https://support.claude.com/en/articles/12512180-using-skills-in-claude#h_a4222fa77b).

## Claude API

You can use Anthropic's pre-built skills, and upload custom skills, via the Claude API. See the [Skills API Quickstart](https://docs.claude.com/en/api/skills-guide#creating-a-skill) for more.

# Creating a Basic Skill

Skills are simple to create - just a folder with a `SKILL.md` file containing YAML frontmatter and instructions. You can use the **template-skill** in this repository as a starting point:

```markdown
---
name: my-skill-name
description: A clear description of what this skill does and when to use it
---

# My Skill Name

[Add your instructions here that Claude will follow when this skill is active]

## Examples
- Example usage 1
- Example usage 2

## Guidelines
- Guideline 1
- Guideline 2
```

The frontmatter requires only two fields:
- `name` - A unique identifier for your skill (lowercase, hyphens for spaces)
- `description` - A complete description of what the skill does and when to use it

The markdown content below contains the instructions, examples, and guidelines that Claude will follow. For more details, see [How to create custom skills](https://support.claude.com/en/articles/12512198-creating-custom-skills).

# Partner Skills

Skills are a great way to teach Claude how to get better at using specific pieces of software. As we see awesome example skills from partners, we may highlight some of them here:

- **Notion** - [Notion Skills for Claude](https://www.notion.so/notiondevs/Notion-Skills-for-Claude-28da4445d27180c7af1df7d8615723d0)
