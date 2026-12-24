# Pixel AI Orchestra integration references

The application can run with its bundled guides offline. The links below are developer references consulted for the adapters. Recheck the installed tool’s help and the provider’s documentation before changing a flag, endpoint or parser.

## Desktop and local media

- [Electron 45.8.2](https://releases.electronjs.org/release/v45.8.2) is the runtime selected for the Test application. Consult [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security), [session permissions](https://www.electronjs.org/docs/latest/api/session), [safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) and [printing](https://www.electronjs.org/docs/latest/api/web-contents) when maintaining the main process.
- The [Electron power monitor](https://www.electronjs.org/docs/latest/api/power-monitor) reports desktop lock and system suspend events. The app cancels active dictation and pauses animation until the session is available again.
- The recording path uses [getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) and [faster-whisper](https://github.com/SYSTRAN/faster-whisper). The installed local model comes from [Systran’s small repository](https://huggingface.co/Systran/faster-whisper-small).
- The internal PDF reader uses the [PDF.js rendering API](https://mozilla.github.io/pdf.js/examples/). Its worker and license are packaged with the desktop.

## Connections

- For non-interactive CLI calls, see [Codex](https://developers.openai.com/codex/noninteractive/), [Google Antigravity](https://antigravity.google/docs/cli/headless/), [Mistral Vibe](https://docs.mistral.ai/vibe/code/cli/work-with-cli) and [Grok CLI](https://docs.grok.com/build/cli/headless-scripting). Consult the [Vibe run export schema](https://github.com/mistralai/mistral-vibe/blob/main/vibe/cli-rust/src/run_export/model.rs) before changing token attribution.
- Cursor model availability is checked through the locally installed agent catalogue. The [Cursor Windows launcher discussion](https://forum.cursor.com/t/cursor-cli-on-windows-official-way-to-run-headless-without-powershell-wrapper/179972) provides background. No browser session is created for the billing dashboard.
- The separate API adapters follow [OpenAI image inputs](https://developers.openai.com/api/docs/guides/images-vision), [Claude Messages](https://platform.claude.com/docs/en/api/messages), [Google’s compatible API](https://aistudio.google.com/docs/openai), [Mistral APIs](https://docs.mistral.ai/api/), [xAI chat](https://docs.grok.com/developers/rest-api-reference/inference/chat) and [Z.ai coding endpoint guidance](https://docs.z.ai/scenario-example/develop-tools/cline).
- For quota maintenance, see [Mistral billing](https://docs.mistral.ai/api/endpoint/beta/billing), [Z.ai quota fields](https://github.com/zai-org/zcode/blob/main/docs/coding-plan-quota-remaining-api.md) and [Z.ai’s plan usage reader](https://github.com/zai-org/zai-coding-plugins/blob/main/plugins/glm-plan-usage/skills/usage-query-skill/scripts/query-usage.mjs). The GLM seat hosted by Vibe uses Mistral’s budget. Direct Z.ai is an independent optional connection.

The source of truth for a deployed account is a current provider response. The app does not infer a subscription tier, monthly price, billing currency or numeric allowance from the name of a seat.


## Model selection and capacity

- [BenchLM](https://benchlm.ai/) supplied overall, agentic, coding and reasoning scores for supported models on 20 December 2026. Individual model pages supplied available overall scores for [Haiku](https://benchlm.ai/models/claude-haiku-5-5), [Luna](https://benchlm.ai/models/gpt-6-luna), [GLM](https://benchlm.ai/models/glm-5-3) and [Mistral Large](https://benchlm.ai/models/mistral-large-4). The Mistral score is family-level only.
- [CursorBench 4.1](https://cursor.com/cursorbench) supplies a separate coding accuracy measurement tied to a specific reasoning effort. Public benchmark scores are optional, local ranking inputs. They never grant model access, override quota checks or predict a local pass rate.
- [Claude model configuration](https://code.claude.com/docs/en/model-config) is a reference for exact aliases and effort. Verify supported levels using the installed CLI. Some local catalogues embed effort in the model ID.
- ClaWus 2.1.4 uses account-specific monthly usage only when the provider exposes it. The [Cursor team’s usage guidance](https://forum.cursor.com/t/usage-api-cli-command/160967) describes the dashboard and IDE. An authenticated CLI may use protected OS storage. Report an unavailable monthly amount independently of the connection and per-call token counters. Only the overall monthly window carries a monetary amount.

