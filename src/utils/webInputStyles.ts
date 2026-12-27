export const WEB_INPUT_STYLE_ELEMENT_ID = 'lifeos-web-input-styles';
export const WEB_THEME_ATTRIBUTE = 'data-lifeos-theme';

/**
 * Global Web stylesheet for `<TextInput>` controls across the app:
 * - Preserves light-mode CSS variable defaults on `:root` for existing light screens.
 * - Defines Obsidian Dark + Electric Cyan overrides under `[data-lifeos-theme="dark"]`.
 * - Removes the default rectangular browser focus outline around inner inputs.
 * - Replaces browser autofill rectangles inside composite rounded wrappers while
 *   keeping a non-color inset indicator on the outer container.
 * - Provides high-contrast (>= 3:1) rounded `:focus-visible` indicators and a
 *   `forced-colors` High Contrast Mode outline fallback.
 */
export const LIFEOS_WEB_INPUT_CSS = `
:root {
  --lifeos-input-autofill-bg: #eff6ff;
  --lifeos-input-autofill-fg: #181c23;
  --lifeos-input-autofill-border: #3b82f6;
  --lifeos-input-autofill-ring: rgba(59, 130, 246, 0.35);
  --lifeos-input-focus-border: #2563eb;
  --lifeos-input-focus-ring: rgba(37, 99, 235, 0.25);
}

[data-lifeos-theme="dark"] {
  --lifeos-input-autofill-bg: #182235;
  --lifeos-input-autofill-fg: #f2f7fc;
  --lifeos-input-autofill-border: #2e8fa5;
  --lifeos-input-autofill-ring: rgba(54, 217, 245, 0.28);
  --lifeos-input-focus-border: #36d9f5;
  --lifeos-input-focus-ring: rgba(54, 217, 245, 0.32);
}

html,
body {
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-rendering: optimizeLegibility;
  scroll-behavior: smooth;
  overscroll-behavior-y: none;
}

button,
[role="button"],
[role="tab"],
[role="checkbox"],
[role="switch"] {
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}

[data-testid="lifeos-input-group"] {
  overflow: hidden;
  transition: border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease;
}

[data-testid="lifeos-input-group"] input,
[data-testid="lifeos-input-group"] textarea {
  min-width: 0;
  background-color: transparent;
}

input:focus,
input:focus-visible,
textarea:focus,
textarea:focus-visible,
select:focus,
select:focus-visible {
  outline: none !important;
}

[data-testid="lifeos-input-group"] input:is(:autofill, :-webkit-autofill),
[data-testid="lifeos-input-group"] textarea:is(:autofill, :-webkit-autofill) {
  background-color: transparent !important;
  box-shadow: inset 0 0 0 100vmax var(--lifeos-input-autofill-bg, #eff6ff) !important;
  -webkit-text-fill-color: var(--lifeos-input-autofill-fg, #181c23) !important;
  caret-color: var(--lifeos-input-autofill-fg, #181c23) !important;
}

[data-testid="lifeos-input-group"]:has(input:is(:autofill, :-webkit-autofill), textarea:is(:autofill, :-webkit-autofill)) {
  background-color: var(--lifeos-input-autofill-bg, #eff6ff) !important;
  border-color: var(--lifeos-input-autofill-border, #3b82f6) !important;
  box-shadow: 0 0 0 1.5px var(--lifeos-input-autofill-ring, rgba(59, 130, 246, 0.35)) !important;
}

[data-testid="lifeos-input-group"]:has(input:focus-visible, textarea:focus-visible) {
  border-color: var(--lifeos-input-focus-border, #2563eb) !important;
  box-shadow: 0 0 0 3px var(--lifeos-input-focus-ring, rgba(37, 99, 235, 0.25)) !important;
}

[data-testid="lifeos-input-group"]:has(input:is(:autofill, :-webkit-autofill), textarea:is(:autofill, :-webkit-autofill)):has(input:focus-visible, textarea:focus-visible) {
  background-color: var(--lifeos-input-autofill-bg, #eff6ff) !important;
  border-color: var(--lifeos-input-focus-border, #2563eb) !important;
  box-shadow:
    0 0 0 1.5px var(--lifeos-input-focus-border, #2563eb),
    0 0 0 4px var(--lifeos-input-focus-ring, rgba(37, 99, 235, 0.25)) !important;
}

input:not([data-testid="lifeos-input-group"] *):is(:autofill, :-webkit-autofill),
textarea:not([data-testid="lifeos-input-group"] *):is(:autofill, :-webkit-autofill) {
  border-color: var(--lifeos-input-autofill-border, #3b82f6) !important;
  box-shadow:
    inset 0 0 0 100vmax var(--lifeos-input-autofill-bg, #eff6ff),
    0 0 0 1.5px var(--lifeos-input-autofill-ring, rgba(59, 130, 246, 0.35)) !important;
  -webkit-text-fill-color: var(--lifeos-input-autofill-fg, #181c23) !important;
  caret-color: var(--lifeos-input-autofill-fg, #181c23) !important;
}

input:not([data-testid="lifeos-input-group"] *):focus-visible,
textarea:not([data-testid="lifeos-input-group"] *):focus-visible,
select:not([data-testid="lifeos-input-group"] *):focus-visible {
  border-color: var(--lifeos-input-focus-border, #2563eb) !important;
  box-shadow: 0 0 0 3px var(--lifeos-input-focus-ring, rgba(37, 99, 235, 0.25)) !important;
}

input:not([data-testid="lifeos-input-group"] *):is(:autofill, :-webkit-autofill):focus-visible,
textarea:not([data-testid="lifeos-input-group"] *):is(:autofill, :-webkit-autofill):focus-visible {
  border-color: var(--lifeos-input-focus-border, #2563eb) !important;
  box-shadow:
    inset 0 0 0 100vmax var(--lifeos-input-autofill-bg, #eff6ff),
    0 0 0 1.5px var(--lifeos-input-focus-border, #2563eb),
    0 0 0 4px var(--lifeos-input-focus-ring, rgba(37, 99, 235, 0.25)) !important;
}

@media (prefers-reduced-motion: reduce) {
  [data-testid="lifeos-input-group"] {
    transition: none;
  }
}

@media (forced-colors: active) {
  [data-testid="lifeos-input-group"]:has(input:focus-visible, textarea:focus-visible) {
    outline: 2px solid Highlight !important;
    outline-offset: 2px !important;
  }

  input:not([data-testid="lifeos-input-group"] *):focus-visible,
  textarea:not([data-testid="lifeos-input-group"] *):focus-visible,
  select:not([data-testid="lifeos-input-group"] *):focus-visible {
    outline: 2px solid Highlight !important;
    outline-offset: 2px !important;
  }
}
`.trim();

/**
 * Idempotently inject global Web input focus and autofill styles once per document.
 */
export function injectWebInputStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (
    typeof document.getElementById === 'function' &&
    document.getElementById(WEB_INPUT_STYLE_ELEMENT_ID)
  ) {
    return;
  }

  const styleEl = document.createElement('style');
  styleEl.id = WEB_INPUT_STYLE_ELEMENT_ID;
  styleEl.textContent = LIFEOS_WEB_INPUT_CSS;
  document.head.appendChild(styleEl);
}

/**
 * Set or clear the Web theme data attribute on the document root without forcing
 * global dark styling until active screens opt in.
 */
export function applyWebThemeAttribute(mode: 'light' | 'dark' | null): void {
  if (typeof document === 'undefined' || !document.documentElement) {
    return;
  }
  const root = document.documentElement;
  if (mode === null) {
    if (typeof root.removeAttribute === 'function') {
      root.removeAttribute(WEB_THEME_ATTRIBUTE);
    }
    return;
  }
  if (typeof root.setAttribute === 'function') {
    root.setAttribute(WEB_THEME_ATTRIBUTE, mode);
  }
}
