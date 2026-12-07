# Glowline

A local AI workspace for Windows: run **Claude Code**, **Codex**, **OpenCode**, **Antigravity** and more coding agents against **local models** (Ollama, LM Studio) or your own subscriptions and API keys, chat with any model, write prompts, and create **images, videos, upscales and voices** on your own GPU – all in one window with a live stats bar at the bottom. Or skip the window: type **`gl`** in any terminal and Cowork answers right there, greeted by **Glim**, Glowline's firefly mascot.

*A vibe-coded side project – built together with AI, tested on a real gaming PC.*

![logo](build/icon.png)

## Express setup

On the first start Glowline looks at your PC (graphics card, VRAM, RAM, free space). One click on **Install everything** sets up all you need – nothing to do by hand:

- **Install everything** – the coding tools **Claude Code**, **Codex** and **OpenCode** (Glowline gets Node.js itself if it is missing, no admin rights needed), Ollama, three language models that fit your PC and the Studio.
- **Choose what to install** – pick a speed (**Fast**, **Balanced** or **Best quality**; the one that fits your PC is marked) and Glowline installs everything in one go: Ollama if it is missing, a **coder**, a **reasoning** and a **fast helper** model, **voice input** (Parakeet), plus the Studio models for **images, video, voice and upscaling**. Untick anything you don't want – the download size and free space are shown before you start. Optionally take the **uncensored (abliterated)** versions of the language models.
- **Skip for now** – set up everything yourself, like before.

| Speed | Coder | Reasoning | Fast helper |
|---|---|---|---|
| Fast | Qwen 3.5 4B (64k context) | Qwen 3 4B | LFM 3 1.7B |
| Balanced | Qwen 3.5 9B (64k context) | Qwen 3 8B | LFM 3 1.7B |
| Best quality | Qwen 3.5 35B (128k context) | Qwen 3 30B | LFM 3 1.7B |

Glowline saves each model with a fixed context size (e.g. `qwen3.5:9b-64k`) and tells Claude Code and OpenCode about it, so long sessions don't silently overflow. Afterwards the coder is the default in the terminal and the fast helper in Chat. You can open the setup again any time under **Models → Express setup**; it keeps running in the background if you hide it.

## Updates

Glowline updates itself from the [releases on GitHub](https://github.com/Moris2255/glowline/releases): it checks every few hours, downloads a new version in the background, checks it (SHA-256) and installs it when you quit. Glowline **never restarts without asking**: clicking **Update** only downloads it, then a window asks – **Restart now** installs right away, **Later** keeps working. Change it under **⚙ Settings → General → Updates** (gear bottom right): *Automatic*, *Just tell me* or *Off*. Works from 5.0 on (older versions: install 5.0 once by hand). Glowline Link updates itself the same way.

## Stats

**Models → Stats** shows a heatmap of the last 12 months (like GitHub), your current and longest streak, active days, tokens and requests, what you saved, your most used models and what the Studio made. Only local use is counted, and everything stays on your PC.

## What it shows

| | |
|---|---|
| **tok/s** | output speed, with a gauge and the session peak |
| **First token** | time until the first token arrives |
| **Prefill** | prompt processing speed (or `cached`) |
| **Prompt** | prompt tokens vs. the model's context window – click it to change the context size of LM Studio models (32k–256k); the loaded model is reloaded right away |
| **Output / Turn** | tokens of the last reply, duration of the current turn |
| **GPU power / VRAM** | live from `nvidia-smi` |
| **Saved costs** | what the same work would have cost in the cloud – split into Coding, Reasoning, Chat, Images, Video and Voice. Click it to compare each one with a well-known model (Claude, GPT-5, Gemini, GPT Image, Sora, Veo, ElevenLabs …) or enter your own prices |

## How it works

Glowline starts a small measuring proxy on `127.0.0.1:3460`. The coding tools talk to that proxy, which forwards every request to Ollama or LM Studio and measures the stream on the way back. Ollama serves the Anthropic (`/v1/messages`) and Responses (`/v1/responses`) formats natively, so no extra router is needed.

- **Claude Code** – the real `claude` CLI with `ANTHROPIC_BASE_URL` pointed at the proxy. Switch models in the bar (uses `/model`).
- **Codex** – `codex --oss` with `CODEX_OSS_BASE_URL`.
- **OpenCode** – `opencode --standalone` with an injected OpenAI-compatible provider.
- **Antigravity** – Google's coding agent (`agy`), with your own Google account and its own models.
- **More agents** (fold-out group in the tool menu):
  - **Qwen Code** – runs on your Glowline model (local or an OpenAI-compatible API key) through the proxy.
  - **Gemini CLI**, **GitHub Copilot**, **Droid** (Factory) and **Cline** – started in your folder with their own account and models.
- **PowerShell** – plain shell, no model.

**LM Studio and several agents at once:** LM Studio shares a model's loaded context between all requests that run at the same time. Two big ones together (say a 40k agent and a 30k subagent on 64k) overflow it, and both stop with *Context size has been exceeded*. Glowline's proxy now holds a request back until it fits next to the running ones; small requests still run side by side. If LM Studio reports the overflow anyway, Glowline rewords the message so OpenCode and Claude Code see it as a full context and summarize the chat instead of retrying the same request forever.

Tools that are not installed get installed automatically when you pick them: Glowline runs the official installer in the terminal (and downloads Node.js first if needed), then starts the tool by itself.

**⚙ Settings** – the gear at the very bottom right – opens one big window with everything in it. The sidebar on the left has **General**, **Agents & tools** and **Apps**, then the model pages: **My models**, **Download**, **Downloads**, **Cowork**, **Accounts** and **Stats**. Each page groups its settings in cards – name and a short explanation on the left, the switch on the right. **Agents & tools** has the working folder (**Change** picks another one), **Working memory**, the **Glowline Brain** and the tool menu list. **General → Start** lets you pick what opens when Glowline starts (last used, a tool, Cowork or Studio), how the window starts (full screen, maximized, window or minimized – F11 switches full screen), and what the close button does (quit, minimize, or keep running in the tray – right-click the tray icon → Quit). **Agents & tools → Tool menu** reorders or hides the entries – e.g. keep only Codex and Claude Code (or click **Edit list** at the bottom of the tool menu).

**Copy & paste:** Ctrl+C / Ctrl+V work everywhere. Right-click a text field (Settings, Cowork, an app you opened in Glowline) for **Cut · Copy · Paste · Select all**. In the terminal, right-click copies the selection or pastes right away.

Models can be loaded/unloaded from the model menu. Press **F11** for fullscreen.

## Cowork

Open **Cowork** from the tool menu at the bottom right – no extra windows.

- **One chat for everything** – Cowork picks the right model for each message: a fast one for quick questions, your coder for code and error messages, a thinking model for maths, plans and tricky decisions, a vision model for questions about an attached image – and the Studio for images, videos, voice and upscales. Follow-up questions stay with the same model. Your chats are kept on this PC across restarts.
- **Your models, your choice** – **Models → Cowork** shows which model does what; set any role to another model (local or cloud) or leave it on Auto. Name a model in your message (*“ask gemma: …”*) to use it just once, or pick one bottom right to use it for every message until you click **Back to Auto**. **Use recommended** picks (and downloads, if needed) the model that fits your PC for each role. Under **Studio** on the same page you set the default model for images, video, upscale and voice – Cowork uses it, and the Studio picks it first. Cloud video models (Higgsfield) are only used when you choose them there, since they cost money.
- **Voice input** – click the microphone next to **Send** (or press **Ctrl+Shift+Space**) and talk; click again to stop and your words appear in the box. The speech recognition is **Parakeet** (670 MB – NVIDIA's Parakeet TDT v3 via whisper.cpp): very fast and accurate, finds the language by itself, 25 European languages incl. German and English. **Install everything** in the setup downloads it right away; otherwise the microphone offers it the first time. It runs on your PC's processor, also in Glowline Link on a laptop – nothing you say leaves your computer. **⚙ Settings → General → Voice** shows it or removes it again.
- **Hold Space to talk in every terminal tab** – in Claude Code, Codex, OpenCode, PowerShell and the other tools inside Glowline: keep the space bar pressed, talk, let go – your words are typed into the tool (nothing is sent, press Enter yourself). A short tap is still a normal space, also when you type fast; **Esc** while holding cancels. Works once voice input is set up; turn it off under **⚙ Settings → General → Voice input → Hold Space**.
- **Too-small model warning** – Claude Code, Codex, OpenCode and Qwen Code need a model of about 7B or more (and at least ~2B active for mixture-of-experts models like `8b-a1b`). Pick a smaller one and Glowline shows a short warning with a better coder model you already have.
- **Commands** – type `/` for a list: `/clear`, `/stop`, `/retry`, `/copy`, `/export`, `/think …`, `/code …`, `/fast …`, `/thinking on|off`, `/image …`, `/video …`, `/voice …`, `/upscale`, `/file …`, `/goal …` (keeps every answer focused on a goal), `/agents 1-4 …` (subagents), `/model …`, `/auto`, `/models` and `/help`.
- **Subagents** – *“I have an idea – launch 2 subagents and build a snake game with a start screen”* (or `/agents 3 …`): a lead model splits the task into parts, each **subagent** works on its own part with the model that fits (Code for code, Reasoning for plans, Fast for short texts), and the lead merges everything into one answer. Every agent shows up as a card in the chat – what it's doing, which model, live progress – click it to see its full result. Up to 4 agents. Local models take turns on your GPU (each model is loaded only once); cloud models and agents sharing one model run at the same time. **Models → Cowork → Subagents** sets the model for the agents and for the lead (Auto or any local / cloud model) and how many agents you get when you don't say a number. Questions *about* agents (*“how do subagents work?”*) are answered normally.
- **Create right in the chat** – just ask: *“create an image of a tree”*, *“make a TikTok video of a dancing cat”*, *“read this aloud: …”*. Glowline writes a better prompt and the Studio makes it on your GPU – the result appears in the chat. Follow-ups work too (*“make the sky purple”*), images get **Upscale 4×** and **Animate** buttons, videos an **Upscale** button, and you can attach your own image with 📎 or drag & drop. Needs the Studio set up.
- **Files on your PC** – *“make an HTML file on my desktop with a little jump game”*: the Code model writes it and Glowline saves it (Desktop, Documents, Downloads … or a folder path you name, only inside your user folder). The file appears in the chat with **Open** and **Show in folder**; follow-ups like *“make the background blue”* change the same file. Existing files are never overwritten, and nothing gets run. Or use `/file …`.

## Glowline Brain – your second brain (Obsidian)

Glowline makes its **own** [Obsidian](https://obsidian.md) vault, the **Glowline Brain** (`%USERPROFILE%\Glowline Brain`), and adds it to Obsidian's vault list – it doesn't use a vault you already have. A **Start here** note explains it. If Obsidian isn't installed, Glowline installs it by itself (the official installer from Obsidian's GitHub releases, silently, just for your user). Turn the brain **Off** and nothing gets installed.

- **Cowork knows your notes** – before each message, Glowline searches the brain (fast, offline, German and English) and quietly passes the notes that really fit to the model. They show up under the answer as **From your notes** chips – click one to open it in Obsidian. Questions your notes don't cover (*“what's the capital of France?”*) get no notes.
- **Save to Obsidian** – every answer has a **Save to Obsidian** button: it becomes a note in the folder `Saved answers`, with date, source and model in the front matter.
- **Agents can read and write it – without asking** – Claude Code, Codex, OpenCode and Qwen Code started from Glowline get the `glowline-obsidian` MCP server with `search_notes`, `read_note`, `list_notes`, `write_note`, `edit_note`, `append_to_note`, `move_note` (updates `[[links]]` in all other notes), `delete_note` and `note_links`. They're allowed without a permission prompt (Claude Code `--allowedTools`, Codex `default_tools_approval_mode = "approve"`, Qwen Code `trust`), so an agent can tidy or extend the brain overnight.
- **Nothing gets lost** – before a note is changed, moved or deleted, Glowline copies the old version to `%APPDATA%\Glowline\gehirn-sicherung\Glowline Brain\<date>\` (kept 30 days). Deleted notes go to the vault's `.trash`, like in Obsidian. Agents can't touch anything outside the brain or in hidden folders (`.obsidian`, `.trash`, `.git`).
- **Glowline Code** (`gl`) uses your notes the same way and lists them under the answer.
- **⚙ Settings → Agents & tools → Glowline Brain**: *On* or *Off*, where it lives and how many notes it has, **Open** (opens it in Obsidian) and **Install** if Obsidian is missing.

## Working memory – per task

Long agent tasks fill up the context. Claude Code, Codex, OpenCode and Qwen Code started from Glowline get a small **working memory** for the current task (MCP server `glowline-memory`: `read_memory`, `write_memory`, `append_memory`, `edit_memory`, allowed without asking).

- The agent keeps it up to date by itself: goal, what's done, decisions, key files, next steps. After `/clear`, after the context gets compacted, or when you switch the model, it reads the memory first and carries on – without dragging the whole old conversation along.
- It belongs to **this task only**: switching the model or tool in the same folder keeps it; a new folder starts a new task with an empty memory; quitting Glowline erases it. Nothing goes into the Glowline Brain or anywhere else.
- You set it under **⚙ Settings → Agents & tools → Working memory**: *Note + 256k / 512k / 1M / 1.5M archive*, *Note only* or *Off*. The row shows how full it is for the current task (e.g. *note saved · archive 6 entries · 12k of 256k tokens*); hover it to read the note. **Forget** erases it. There is no memory button in the bottom bar.
- **Archive – a virtual context of 256k, 512k, 1M or 1.5M tokens.** Besides the short note, the agent gets a searchable archive for the task (`archive_save`, `archive_search`, `archive_read`). Whatever it reads or works out in detail – docs, long files, logs, analyses – goes there; later only the matching passages come back into the real context. The context window itself stays the same size, but the agent can work with far more than fits into it. When the archive is full, nothing more is added. The Memory window shows how full it is.
- Claude Code also gets a short start instruction to read the memory first – it loads MCP tools only on demand and would otherwise skip it now and then.
- The same choice is also under **⚙ Settings → Agents & tools → Working memory**. Switching between archive sizes applies right away; turning the archive or the whole memory on/off applies from the next agent session.

## Glowline Code – the terminal (`gl`)

**Glowline Code** is Cowork in your terminal – the app window stays plain **Glowline**. Open any terminal (PowerShell, cmd, Windows Terminal, Git Bash) and type **`gl`** or **`glowline`**:

```
╭───────────────────────────────────────────────────────────────────────────╮
│    ▀▄      ▄▀      Glowline Code 6.5.0                                    │
│ ▄▄ ███▀███▀██ ▄▄   Cowork · RTX 4060 Ti · 2.6 / 8 GB VRAM                 │
│ ▀██ ▀██████▀ ██▀   ~\Projekte\my-game                                     │
│     ▄██████▄                                                              │
│ ▄▄▄▄▄██████▄▄▄▄▄   /help for all commands · drag in an image · Esc stops  │
╰───────────────────────────────────────────────────────────────────────────╯
```

Say hi to **Glim**, Glowline's mascot – a little firefly. When it flies, it leaves a glowing line behind: a *glow line*. In the terminal its belly glows softly and it blinks now and then. The input box always stays at the bottom of the window, answers stream in above it.


- Same Cowork as in the window: Auto picks the model, images / videos / voice / upscales are made by the Studio, follow-ups work.

### A coding agent made for local models

Glowline Code works **in the folder you start it in**, like Claude Code, Codex or OpenCode – but with a small, simple tool set that local models handle well:

- **Tools:** `read` (files and folders), `edit` (replace text), `write` (new / whole files), `list` (glob like `src/**/*.ts`), `grep` (search), `bash` (PowerShell commands: tests, builds, git) and `todo` (a live task list).
- **Code runs by live** while the model writes a new file (like OpenCode) – line numbers and syntax colours for JS/TS, Python, HTML, CSS, JSON, Go, Rust, C#, Java, PowerShell, SQL, YAML and more.
- **Diffs:** every change shows up as a coloured diff (red = removed, green = new) with syntax colours, and only the words that really changed are highlighted.
- **Clean steps:** reading, listing and searching are grouped into one *Explored* block (like Codex), approval questions sit in a box, the task list shows live under the status line, and each answer ends with a short line: model · tools · files changed · time.
- **Approval modes** – **Shift+Tab** cycles them, `/mode` lists them:
  - *ask* (default): reads freely, asks before each file change or command – `y` yes, `a` yes and don't ask again this session, `n` no.
  - *auto*: changes files and runs commands without asking. Risky commands (deleting folders, `git reset --hard`, force push …) and writes outside the project still ask.
  - *plan*: only looks (read / list / grep) and writes a plan – then *“Build this plan?”* (ask before changes / automatically / keep planning). `/plan <task>` starts it directly.
  - *read-only*: only looks, never changes anything.
- **Clean code like OpenCode:** after every change Glowline formats the file with the formatter your project already uses (Prettier, Ruff/Black, gofmt, rustfmt) and checks it for errors (JS syntax, JSON, Python syntax, ESLint and TypeScript if the project has them). Problems go straight back to the model, which fixes them itself.
- **`/undo` and `/redo`:** before every change the old file is saved – `/undo` takes back all file changes of the last message (new files are removed again), `/redo` brings them back. Works without git.
- **Project rules:** `AGENTS.md`, `CLAUDE.md` or `GLOWLINE.md` in the project (or a parent folder) are followed automatically. `/init` writes an `AGENTS.md` for your project.
- **Subagents that build:** *“start 2 subagents and build …”* or `/agents 2 <task>` – the reasoning model splits the task into parts that **own different files**, then each subagent builds its part one after another (local models don't fight over the graphics card). Each one may only change its own files.
- **Rescues broken tool calls:** small models often write the tool call as text (`<tool_call>{…}</tool_call>` or a JSON block) instead of really calling it – Glowline recognises that and runs it anyway. Models without tool support get the tools as text.
- **Memory stays small:** old tool outputs are shortened, and at ~70 % of the model's context the conversation is compacted into a summary (or with `/compact`) – no endless “autocompact” loops.
- **Sessions:** every chat is saved – `/resume` lists them (this folder first), `/resume 3` continues one.
- **`@file`** mentions a file – type `@` and pick from the list with Tab or Enter; small files are sent along right away.
- **`/diff`** shows all file changes of the session, **`/review`** lets the model check them (or your uncommitted git changes) for bugs without changing anything, **`/status`** shows model, mode, folder, project rules, context and changes at a glance.
- The bottom line shows the mode, how full the model's context is and the task progress; the header shows the project rules and the git branch.
- **Themes:** `/theme` lists 8 designs (Glowline, Midnight, Dracula, Nord, Gruvbox, colour-blind friendly, Light for light terminals, Plain), `/theme dracula` switches right away – also in ⚙ Settings → CLIs.
- `/file …` still makes a single file the quick Cowork way; images, videos, voice and upscales still go to the Studio.

- **Images and videos** show up as a small colour preview right in the terminal, plus a clickable path – **Ctrl+O** opens the last result.
- **Upscale**: drag an image or video into the terminal (or type its path) and say *upscale*, or use `/upscale <path>`. Drag an image in and ask *“what is in it?”* to use the vision model.
- **Files** you ask for (*“make an HTML jump game”*, `/file …`) are saved in the folder you started `gl` in.
- Commands: type `/` – the same as in the window plus `/open` and `/exit`, and the everyday ones: `/model` (pick a model), `/effort low|medium|high` (fast model, Auto or always the reasoning model), `/usage` (tokens and saved costs for this chat, today and all time, plus GPU and VRAM) and `/stats` (a heatmap of your last weeks, streak, favourite models and Studio results). **Esc** stops an answer, **↑/↓** brings back earlier messages, **Ctrl+J** or `\` + Enter for a new line, **Ctrl+C** twice to leave.
- **Hold Space to talk** – keep the space bar pressed, talk, let go: your words land in the input (send with Enter). Glowline records and recognises the speech on this PC with the same voice input as the window, even when the window is hidden in the tray. `/mic` sets it up once.
- **Also as a tab in the app:** pick **Glowline Code** in the tool menu (first entry). It runs inside the window without its own stats bar (the window's bar shows the same values), the model button bottom right fixes one model for everything (`/auto` lets Cowork pick again), and updates/autostart are handled by the app.
- `gl "question"` starts with a message, `gl -p "question"` answers once and exits (for scripts).
- The Glowline app does the work: if it isn't running, `gl` starts it in the tray. Type `/autostart on` once and Glowline starts with Windows (hidden in the tray), so `gl` is ready right after you turn on your PC. Set up automatically after the update – open a **new** terminal window once. In PowerShell, `gl` normally means *Get-Location*; Glowline turns that alias off in your PowerShell profile so `gl` starts Glowline (`Get-Location` / `pwd` still work).

## Several agents side by side

Run up to **16 coding agents at once** in the terminal view: the **+** button adds one (any CLI, any folder, any model), each agent gets its own colour and name.

- **Ctrl+1 … Ctrl+9** jumps to agent 1–9 (AltGr combos for `@ { [` are left alone).
- **Agents sidebar** (top left, **Ctrl+Shift+H**, above the chat history): every agent sorted into **Needs you**, **Working**, **Done** and **Idle**. Working agents show how long they've been busy and which tool runs right now. A permission question shows up as a card with **Allow / Deny** – answer it without switching to that agent. *Done* stays green until you've looked at it.
- **Light-up:** the frame of an agent pulses yellow when it needs you, its dot pulses while it works and turns green when it's done; the taskbar icon flashes when a question comes in while Glowline is in the background.
- **Agents work together (Bridge):** every agent (Claude Code, Codex, OpenCode, Qwen Code) gets the `glowline-agents` tools – `list_agents`, `send_message`, `read_agent`, `wait_for_agent`. Say *“ask agent 2 to write the tests when you're done”* and they talk to each other. A message never interrupts: it waits until the other agent is free and you haven't typed for a few seconds, the header shows **✉ n** while messages wait. Turn it off in **⚙ Settings → Agents & tools → Agents work together**.
- Closing an agent asks once (*Close?*), opening a chat from the history while the current agent is busy starts it as a new agent.

## CLIs – themes and Claude Code for local models

**⚙ Settings → CLIs** has one card per coding tool: **Glowline Code, Claude Code, Codex, OpenCode and Qwen Code**. Open a card to change how that tool looks in its Glowline tab.

- **Themes** – the same choices as `/theme` in each tool (Claude Code: dark/light/colour-blind/ANSI, Codex: syntax themes like Catppuccin or Dracula, OpenCode: Tokyo Night, Kanagawa, Rosé Pine …, Qwen Code: Qwen Dark, GitHub, Ayu …). They only apply inside Glowline's tabs – the settings you made in the tools themselves stay as they are. *Keep my own* uses whatever you picked in the tool.
- **Glowline Code** gets a live preview of each design and switches right away, even in a running tab.
- **Claude Code – tweaked for local models:** one switch gives Claude Code a short system prompt and only the core tools (Bash, Read, Edit, Write, Glob, Grep). Measured: a request shrinks from about 17,000 to about 4,000 tokens, so much more of a local model's context is left for your code and the model gets fewer confusing choices. Your CLAUDE.md, MCP servers and settings stay; skills, web search and subagents are off. Only used with local models – with your Claude subscription or API key, Claude Code stays untouched.
- **Cloud chain** – **Models → Accounts → Cloud chain**: pick **Cloud chain** as the model and Glowline goes through free cloud providers one after another (OpenRouter free models → Gemini → Groq → Mistral by default, order and on/off up to you). When one hits its limit, the same request – with the whole conversation – goes to the next; your local model can be the last stop. Free tiers may use what you send for training.
- **Start mode** – per tool: **Normal**, **Accept edits** (changes files without asking, still asks before commands), **No questions** (does everything without asking – only for folders where nothing can break) or **Plan only**. Glowline passes each tool its own start option (e.g. `--permission-mode acceptEdits` for Claude Code, `--approval-mode yolo` for Qwen Code); your own settings in the tool stay.
- **Subagents** – when a tool starts subagents (Claude Code, OpenCode, Qwen Code, Glowline Code …), Glowline shows what each one is doing: its text and the tools it calls. Glowline spots them in the requests that pass through its measuring proxy, so it works in every tool without changing the tool. Pick the view per tool: **Chip** (a small chip at the bottom, click to open), **Split view** (main agent left, subagents stacked right), **Floating** (small windows you can drag and resize) or **Off**.
- **Bubble** – when you are in another app, a small drop slides down from the top of the screen (like a Dynamic Island). It shows what the agent is doing (`▸ Bash  npm test`), asks **"Glowline needs your opinion"** when a tool wants your OK – answer right there with **Allow / Deny** – and tells you when it is done. Turn it on or off per tool in **⚙ Settings → CLIs**, or for everything under **General → Bubble** (Always / Questions and done / Only questions / Off). Two designs: **Island** grows out of the top edge, **Drop** falls down from the top and floats – click one to see it.

## Accounts

Under **Models → Accounts**:

- **Claude subscription** (Pro/Max) – used inside Claude Code with your own login. Glowline only measures; it never reads your login.
- **ChatGPT account** (Plus/Pro) – used inside Codex with its own login.
- **API keys** for Anthropic, OpenAI, OpenRouter, Google Gemini, DeepSeek, Groq, Mistral and xAI (Grok) – their models then appear in the model lists for Chat, OpenCode, Qwen Code (OpenAI-compatible ones), Claude Code (Anthropic) and Codex (OpenAI). Keys are encrypted with your Windows login and only sent to their provider.
- **Higgsfield API key** – for cloud video in the Studio (see below).
- **Hugging Face token** (optional) – for gated model downloads.

"Saved costs" only counts local work – cloud chats and cloud videos are not counted.

## Studio

Images, video, upscaling and voice – running fully inside Glowline. The first time, **Set up Studio** installs a private engine (Python, PyTorch, [ComfyUI](https://github.com/Comfy-Org/ComfyUI) running invisibly in the background, about 5 GB) into `%LOCALAPPDATA%\Glowline\studio`. Then download only the models you want:

| | Model | License | Download |
|---|---|---|---|
| Images | FLUX.2 klein 4B – fast, 4 steps, takes a **reference image** (a character, person or object as a template) | Apache-2.0 | 16 GB |
| Images | Z-Image Turbo – photorealistic, good with text | Apache-2.0 | 21 GB |
| Video | Wan 2.2 5B – text or image to video, up to 5 s | Apache-2.0 | 18 GB |
| Upscale | Real-ESRGAN x4 – images 4× bigger, videos sharper (~2560×1408, sound kept) | BSD-3 | 70 MB |
| Voice | Chatterbox Multilingual – speech + voice cloning, 20+ languages | MIT | ~4 GB |

**Cloud video (optional):** with a [Higgsfield API key](https://open.higgsfield.ai/api-keys) the Video tab also offers **Wan 3.0 Prime** and **Seedance 2.0** – up to 15 s with sound, no GPU needed. These run on Higgsfield's servers and are paid from your Higgsfield balance per second of video (the button says *(paid)*); a start image is uploaded to Higgsfield. Cancel is free while the job is still queued, and failed or filtered jobs are not charged. Coding agents can't start paid cloud jobs.

- **Improve prompt** uses your chat model to turn a short idea into a strong prompt.
- **Advanced mode** *(use at your own risk)* – the simple settings are tuned for your PC; switch this on to set width, height, length, frames per second, steps, guidance and shift yourself. Empty fields keep the default, and values are limited to safe ranges.
- Results appear in a gallery per tab: *Animate →* sends an image to Video, *Upscale →* sends an image or video to Upscale. Everything is saved under `studio\ausgabe`.
- Before a job, Glowline unloads language models from the GPU (8 GB is not enough for both) and frees the GPU again when you chat with a local model.
- Interrupted model downloads resume where they stopped.
- Only clone voices you are allowed to use.
- **Night queue** – *Add to night queue* collects jobs instead of starting them. Glowline makes them one after another at night (default 23:00 until 05:00 – at the end time it stops, and an unfinished job continues the next night). **Start now** doesn't wait for the night. Leave Glowline open or in the tray. Cloud models can't go in the queue (they cost money).

### Film maker

**Studio → Film** turns a topic into a short film (30, 60 or 90 s, 16:9 or 9:16). Or just ask Cowork: *“create a 60 second film about a hamster who flies to the moon”*.

1. Your chat model writes the script: a title, the main character, a look, and one scene per 5 seconds – picture, motion and narrator text.
2. You can change everything: texts, order, add or remove scenes, a narrator voice sample, your own music, subtitles – and a **character picture**: pick an image of your main character and it is used as a reference in every scene, so the character really looks the same throughout (needs FLUX.2 klein).
3. The Studio makes every scene on your GPU – a picture (the same character description in every scene), then a 5 s video from that picture, then the narrator.
4. Glowline cuts everything into one MP4 with crossfades, the narrator, ducked music, subtitles burned in and an `.srt` file next to it (`studio\ausgabe\Filme`).

**Send to phone** shows a QR code: scan it with your phone (same Wi-Fi) to watch or save the film. Works for Studio images and videos too. The link only works in your home network, has a random key and stops after one hour (or when you click **Stop sharing**).

Needs an image model, Wan 2.2 5B and (for the narrator) the voice. A 60 s film can take an hour or more – **Add to night queue** is ideal. If it stops (Cancel, end of the night, crash), it continues where it stopped; changing a text only remakes that part. Use only music you are allowed to use.

### Studio tools for coding agents

When the Studio is set up, Claude Code, Codex, OpenCode and Qwen Code started from Glowline get the tools `generate_image`, `generate_video`, `upscale_image`, `text_to_speech` and `studio_status` (MCP on `127.0.0.1:3461`, protected with a random key per start). Ask your agent for "a 16:9 hero image for the landing page" and it renders it locally.

### Favorites and downloads

- The model button in the bar only shows your **favorites** (split into Ollama and LM Studio when you have both). Click **All models & downloads** to open the big model window.
- **My models** lists everything from Ollama and LM Studio with readable names (long Hugging Face names are shortened, the uploader is shown in grey, the full name is in the tooltip). Click ☆ to add a model to your favorites, Load/Unload it, or click it to switch.
- **Download** gets GGUF models from Hugging Face: 1) choose where it goes (Ollama or LM Studio), 2) search, 3) pick a model and a size. Sizes that fit your VRAM are marked. Ollama downloads it itself (`hf.co/<repo>:<quant>`); for LM Studio, Glowline saves the file into the LM Studio models folder. Downloads show progress and can be cancelled.
- **Downloads** shows everything that is downloading right now in one place – models, Express setup steps, Studio models and installers – with progress and a Cancel button. While something downloads, a small chip in the bar shows the progress; click it to open the tab.

### Interface size

Glowline scales itself to your screen (bigger on large monitors). **Ctrl +** / **Ctrl −** make it bigger or smaller, **Ctrl 0** goes back to automatic.

## ARTEX – autonomous pentest

If you use [ARTEX](https://github.com/BaaRai/ARTEX) (a local, autonomous LLM pentest tool), it opens as its own view inside Glowline. It is not in the tool menu by default: open **⚙ Settings → Apps** and click **Open** on the ARTEX card under **Recommended**. Turn on **Show in tool menu** on the card to get it back in the tool menu.

- Glowline looks for ARTEX in the usual places (`~/Projekte/ARTEX`, `~/ARTEX`, …). If it isn't there, **Select ARTEX folder…** lets you point at it once; a valid folder has a `pg` and an `app` folder inside.
- **Start** launches PostgreSQL and ARTEX for you and shows ARTEX's own web interface (`localhost:8787`) right in the window once it's up. **Stop** shuts the ARTEX process down again, and **Browser ↗** opens the same interface in your normal browser.
- Glowline only stops the parts it started itself, and it closes ARTEX when you quit Glowline.
- **Only point ARTEX at systems you own or are explicitly allowed to test.**

## Apps – your own tools from a GitHub link

Besides ARTEX, you can add your own local web tools. **⚙ Settings → Apps** shows **Recommended** apps (popular projects that Glowline users and the Glowline team use a lot) at the top and **My apps** below; add your own with **+ Add app**. **Open** closes Settings and shows the app. Each card has **Show in tool menu** – switch it on and the app sits right in the tool menu at the bottom right. In the app view, **← Apps** goes back to the Settings page and **Edit** opens the app's settings there.

- **At your own risk:** before anything is downloaded, Glowline shows a warning that custom apps come from the internet, aren't checked and run on your PC. You have to tick *I understand – I add this at my own risk* before the clone button works.
- **Paste a GitHub link** (e.g. `https://github.com/user/repo`). Glowline clones it into `%APPDATA%\Glowline\apps` and works out how it starts: the install command, the start command and the port. It knows the common cases (Node, Python, Go, Docker, static sites).
- **Check before anything runs.** Glowline shows the guessed commands – you can edit all of them – and nothing runs until you click **Save & run**. Only run code you trust.
- **Or let an agent set it up.** The button opens the cloned folder in a terminal with your agent (e.g. Claude Code) and asks it to read the README, install and start the project – handy for trickier repos.
- Once it answers on its port, the app shows up embedded, just like ARTEX, with **Start / Stop / ⟳ / Browser ↗**. Pick between your apps with the dropdown, or **Remove** one (that also deletes its files).
- **Uninstall from the card:** every added app has a small trash button on its card in **⚙ Settings → Apps**. It stops the app and deletes its folder (also git clones with write-protected files); recommended apps show **Add** again afterwards.
- **No pnpm or yarn on your PC?** Projects that use them (many Vite apps) still work: Glowline fetches the tool on the fly with `npx`. If an install fails, Glowline tries once more and then shows the actual error line instead of just "install failed".
- **Right port, also for Vite:** the port is taken from the script that really starts the app (not from a `preview` script or a Docker example in the README), and apps that only listen on IPv6 `localhost` are detected as running.
- **Edit** lets you change an app's name, commands or port later – e.g. to fill in the port an agent found for it.
- **Updates:** when an app has a new version on GitHub, its card in **⚙ Settings → Apps** shows a yellow **↻ Update** badge (hover it for the latest change). Glowline checks when you open that page and once a day in the background, and then only shows a short hint – nothing changes until you click. An update stops the app if Glowline started it, gets the new version, re-installs only if its dependencies changed, follows a new port or start command (unless you set your own) and starts it again. If files in the app folder were changed by hand or by an agent, Glowline asks before overwriting them.
- The embedded page is sandboxed and limited to its own `localhost` port; other links open in your browser. Apps Glowline started are stopped when you quit.
- **Only add and run projects you trust** – this runs code from the internet on your PC.

## Add-ons – extras for your coding agents

Add-ons have no window of their own: they add commands for your coding agents to the **working folder** (⚙ Settings → Agents). You find them in **⚙ Settings → Apps → Add-ons**; the card shows whether the add-on is set up in the current folder.

- **Spec Kit** ([github/spec-kit](https://github.com/github/spec-kit), MIT) – GitHub's spec-driven workflow. **Set up** adds the commands for every supported agent you have installed (Claude Code – also with local models –, Codex, OpenCode). In the agent you then type `/speckit-constitution` (project rules, once), `/speckit-specify` with what you want to build, then `/speckit-plan`, `/speckit-tasks` and `/speckit-implement`. Start a new agent session if a command doesn't show up yet.
- **Nothing to install by hand:** Spec Kit runs on Python through `uv`. If you don't have `uv`, Glowline downloads it once into its own folder (`%APPDATA%\Glowline\addons`), and `uv` fetches a matching Python if needed – about 100 MB the first time.
- **Your files stay yours:** setting up never overwrites existing files. The trash button on the card removes Spec Kit's commands and its files in `.specify` again, but keeps your `specs/` folder and a constitution you edited.

## Glowline Link – use your PC from your laptop

Got a PC with a strong graphics card and a laptop without one? Install **Glowline** on the PC and **Glowline Link** (its own small installer, `Glowline-Link-Setup-<version>.exe`) on the laptop.

1. On the PC: **Models → Link → Share this PC**. Glowline shows a 6-digit code.
2. On the laptop: open Glowline Link. It finds the PC in your network by itself – pick it, type the code, **Connect**.

That's it: Claude Code, Codex, OpenCode and Cowork on the laptop now run with the models on the PC. Downloads go to the PC too. Only devices in your home network can connect, and only after entering the code; **New code** on the PC disconnects all laptops. If Windows asks whether Glowline may use the network, allow it for private networks.

- **Studio over Link** – the Studio tab on the laptop uses the PC's graphics card: images, videos, upscales and voice are made on the PC and saved on the laptop. Set up the Studio and download its models on the PC.
- **Wake up the PC** – if the PC is asleep or off, **Wake up PC** in Link sends a Wake-on-LAN signal. On the PC turn on **Start with Windows** (in Models → Link) so Glowline is ready after waking, and allow waking once: network adapter → Properties → Power management → *Allow this device to wake the computer* (for a PC that is shut down, Wake-on-LAN must also be on in the BIOS). Works best from sleep mode.

## Requirements

If LM Studio's server runs on another port (it moves away from 1234 when that port is taken), Glowline finds it by itself. If the server is not running, the model window has a **Start LM Studio server** button.

Glowline tells you what is missing: if a tool is not installed it installs it for you, and if no model server is installed or running it says so and links to Ollama / LM Studio.

- Windows 10/11
- [Ollama](https://ollama.com) and/or [LM Studio](https://lmstudio.ai) (server started) – Express setup installs Ollama for you; if one is missing, **Models** has a button that downloads its installer to your Downloads folder
- The tools you want to use (`claude`, `codex`, `opencode`, `agy`, …) – Glowline installs them for you
- NVIDIA GPU for power/VRAM readings (optional) and for the Studio (8 GB VRAM or more recommended, plus 25–60 GB disk space for the models you pick)

## Build

```sh
npm install
npm start          # run from source
npm run dist       # build the installer -> dist/Glowline-Setup-<version>.exe
npm run dist:link  # build Glowline Link -> dist-link/Glowline-Link-Setup-<version>.exe
```

Older installers are moved to `dist/alt/` automatically.

## Config

`%APPDATA%\Glowline\config.json` – port, backends, default tool/model, chat model, the comparison model and token counter for "Saved costs", Claude Code environment, `studioOrdner` (another place for the Studio), `obsidian` (`aus` = Glowline Brain off, anything else = on).

## License

MIT – see [LICENSE](LICENSE). The models Glowline downloads and the tools it starts (Claude Code, Codex, OpenCode, Qwen Code, Ollama, …) keep their own licenses.
