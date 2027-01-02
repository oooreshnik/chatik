# SkyCUA-inspired dual-speed routing - Chatik 3.1 Preview

**Status:** implementation and verification are still in progress. This note explains the local adaptation and limits; it does not certify the final installer or live cloud performance.

## Research and attribution

[SkyCUA](https://github.com/Accio-org/SkyCUA) was reviewed as an architectural reference for separating cheap actions from expensive planning. The [project page](https://accio-org.github.io/SkyCUA/) and [paper](https://arxiv.org/abs/2612.48821) describe the original computer-use research. Source paths checked in the upstream tree:

- [serving/policy.py](https://github.com/Accio-org/SkyCUA/blob/main/src/skycua/serving/policy.py): fast policy/probe, action path, bounded slow reasoning turn.
- [routing_features.py](https://github.com/Accio-org/SkyCUA/blob/main/src/skycua/routing_features.py): routing signals, observed action state, uncertainty/repetition.
- [serving/types.py](https://github.com/Accio-org/SkyCUA/blob/main/src/skycua/serving/types.py) and [serving/actions.py](https://github.com/Accio-org/SkyCUA/blob/main/src/skycua/serving/actions.py): typed actions and requests.
- [unified_agent.py](https://github.com/Accio-org/SkyCUA/blob/main/src/skycua/unified_agent.py): planning handoff/short context and execution coordination.
- [serving/async_worker.py](https://github.com/Accio-org/SkyCUA/blob/main/src/skycua/serving/async_worker.py): asynchronous worker.
- [test_dynamic.py](https://github.com/Accio-org/SkyCUA/blob/main/tests/test_dynamic.py), [test_serve.py](https://github.com/Accio-org/SkyCUA/blob/main/tests/test_serve.py), [LICENSE](https://github.com/Accio-org/SkyCUA/blob/main/LICENSE).

The reference principles were adapted to Chatik's existing JavaScript/Electron task broker, not copied as a full CUA stack. No SkyCUA checkpoint, Python serving runtime, GPU/WSL/CUDA dependency, general desktop click policy, external model installation or benchmark environment is introduced. Preserve upstream license obligations for any later source reuse. The original paper's speed results are not Chatik benchmarks.

## Native dispatcher contract

- `Fast`: deterministic parsing of exact Russian/English voice/text commands against an authoritative scoped snapshot; no planner request. Unsupported or ambiguous input needs a clarification or explicit Auto/Deep choice.
- `Auto`: use the same local route for exact requests; ask permission for a bounded provider plan only when needed. A safe read-only query can continue when another proposed action is pending.
- `Deep`: explicit provider-planning path when eligible, using the existing Gemini integration, bounded timeout, call count and result schema. Native specific question answers and contemporaneous read-only queries remain scoped and conservative.

`main/voice-router.js` validates an exact request shape and request ID, constructs possible typed actions, binds them to profile/project/chat/task/epoch/revision, records decisions and expiry and revalidates the snapshot before dispatch. The router's candidate list limits the planner to known local capabilities. A cloud response is an ordered list of **indices**, not permission to invent tool calls, arguments, selectors, credentials or shell commands. Unsupported, duplicate, stale, expired or non-progressing requests are blocked; selection must be valid and at most one mutating step occurs, last. Only read-only results can return without a side-effect confirmation.

`main/voice-plan.js` uses the existing authorized Gemini proxy and key path after explicit planner consent; response schema and output token cap restrict the plan. The router limits the planning budget to four attempts per ten minutes in-memory and uses a bounded timeout. That is a request guard, not a claim about a provider's billing quota. Exact limits, user prompt length, option count, confirmation expiry and cache size are executable source values, not external service guarantees.

`main/voice-desk.js`, `main/voice-history.js`, `main/workspace.js`, profile/task broker and scheduler keep command claims, user-visible confirmation, authoritative receipts, profile isolation, and background execution separate. The UI distinguishes proposal, requested/queued, accepted, started, finished or failed. A receipt that merely reports navigation requested or a command accepted is not proof the task actually completed. Confirmation is contingent on the original scope and revision; reconnect or retry must not silently redispatch. Existing commands cover the five core categories (new, append, answer, cancel, query) without granting arbitrary provider execution.

## Benchmark evidence (synthetic only)

The earlier development snapshot in `qa31/bench.json` contained 136 distinct intent examples, 168 calls per mode, and a synthetic planner adapter. It was generated before final verification; it is **not a final measured result**:

| Mode | Local p95 (ms) | Exact local p95 (ms) | Synthetic planner calls | Real network calls/tokens |
|---|---:|---:|---:|---:|
| Auto | 0.4646 | 0.4181 | 24 | 0 / 0 |
| Fast | 0.0981 | 0.0918 | 0 | 0 / 0 |
| Deep | 0.2108 | - | 168 | 0 / 0 |

All timings here are local router/mock overhead, not speech-to-text, Gemini response time, agent execution time or end-to-end voice latency. Mutating examples used synthetic proposals and cancellations; no real tasks were submitted. The same earlier log's simulated 60-second transport pattern reported 60/704 dropped old frames (~8.52%) and 0/3000 lost new 20 ms frames, but ACK p95 increased from 110 to 166 ms under that artificial delay model. That is a bounded-queue simulation, not an actual microphone/provider test nor proof that every user's network will be lossless. Rerun and report final candidate measurements separately. No paid provider calls were made for this research/benchmark.

## Acceptance and non-goals

Verify explicit local routing; ambiguous multi-profile action; read-only queries during pending work; duplicate/replayed/stale requests; exact selected cancellation; provider timeout, denied consent and budget; cross-profile/invalid IDs; manual and voice answers bound to the exact card; dispatcher continuity and history; UI state and packed migration. Compare source and final ASAR against the verified Preview 2 payload and retain no profile or secrets in a release archive.

Actual Russian recognition, real Gemini plan quality, production function-call support, live token/cost measurements and hardware speech require a separately agreed acceptance test. Do not claim that a near-zero local routing metric is the latency of a full voice conversation. This release adds no alternate MiniCPM or SkyCUA model; [CPM-o Desktop adaptation](CPMO-ADAPTATION.md) documents the independent voice-continuity ideas used with existing Gemini Live.
