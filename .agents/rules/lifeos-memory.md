# LifeOS Project Memory & Engineering Invariants

At the start of a new session in this repository (local or remote cloud), read the structured project memory in `memory/`:
- `memory/state.json` — current milestone status, verified test baseline, design direction, and UI audit exclusions.
- `memory/architecture.json` — design system foundation, adaptive shell rules, and non-negotiable invariants.
- `memory/roadmap.json` — completed phases (1B, 2B, 3) and the Phase 4–7 implementation plan.

## Always-On Guardrails
1. **Design Direction:** Adaptive Intelligence — Balanced Futuristic (Obsidian Dark primary, Soft Neutral Light parity, DM Sans exclusively, Electric Cyan primary accent, module semantic accents, restrained gradients/glassmorphism).
2. **Single Tabs Navigator:** Never split `ApplicationShell.tsx` into two conditional `<Tabs>` trees; keep one `<Tabs>` switching `tabBarPosition` at `900px`.
3. **Protected Flows:** Never weaken Copilot explicit confirmation, privacy redaction, AI permissions, `ConfigurationErrorScreen` fail-closed release guards in `src/app/_layout.tsx`, or Stage 5.2E filters in `src/app/(tabs)/tasks.tsx`.
4. **No Invented Routes:** Do not add Forgot Password, Email/OTP, standalone Notifications Inbox, or standalone Habits screens unless explicitly requested.
5. **Verification Gate:** Before concluding code changes, run `npx tsc --noEmit` and `npm test` (keep all tests passing and compatible with Node test runner mocks).
