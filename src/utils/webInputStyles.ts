export const WEB_INPUT_STYLE_ELEMENT_ID = 'lifeos-web-input-styles';

/**
 * Global Web stylesheet for `<TextInput>` controls across the app:
 * - Removes the default rectangular browser focus outline around inner inputs.
 * - Replaces browser autofill rectangles inside composite rounded wrappers while
 *   keeping a non-color inset indicator on the outer container.
 * - Provides high-contrast (>= 3:1) rounded `:focus-visible` indicators and a
 *   `forced-colors` High Contrast Mode outline fallback.
 */
export const LIFEOS_WEB_INPUT_CSS = `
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
  box-shadow: inset 0 0 0 100vmax #eff6ff !important;
  -webkit-text-fill-color: #181c23 !important;
  caret-color: #181c23 !important;
}

[data-testid="lifeos-input-group"]:has(input:is(:autofill, :-webkit-autofill), textarea:is(:autofill, :-webkit-autofill)) {
  background-color: #eff6ff !important;
  border-color: #3b82f6 !important;
  box-shadow: 0 0 0 1.5px rgba(59, 130, 246, 0.35) !important;
}

[data-testid="lifeos-input-group"]:has(input:focus-visible, textarea:focus-visible) {
  border-color: #2563eb !important;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.25) !important;
}

[data-testid="lifeos-input-group"]:has(input:is(:autofill, :-webkit-autofill), textarea:is(:autofill, :-webkit-autofill)):has(input:focus-visible, textarea:focus-visible) {
  background-color: #eff6ff !important;
  border-color: #2563eb !important;
  box-shadow:
    0 0 0 1.5px #2563eb,
    0 0 0 4px rgba(37, 99, 235, 0.25) !important;
}

input:not([data-testid="lifeos-input-group"] *):is(:autofill, :-webkit-autofill),
textarea:not([data-testid="lifeos-input-group"] *):is(:autofill, :-webkit-autofill) {
  border-color: #3b82f6 !important;
  box-shadow:
    inset 0 0 0 100vmax #eff6ff,
    0 0 0 1.5px rgba(59, 130, 246, 0.35) !important;
  -webkit-text-fill-color: #181c23 !important;
  caret-color: #181c23 !important;
}

input:not([data-testid="lifeos-input-group"] *):focus-visible,
textarea:not([data-testid="lifeos-input-group"] *):focus-visible,
select:not([data-testid="lifeos-input-group"] *):focus-visible {
  border-color: #2563eb !important;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.25) !important;
}

input:not([data-testid="lifeos-input-group"] *):is(:autofill, :-webkit-autofill):focus-visible,
textarea:not([data-testid="lifeos-input-group"] *):is(:autofill, :-webkit-autofill):focus-visible {
  border-color: #2563eb !important;
  box-shadow:
    inset 0 0 0 100vmax #eff6ff,
    0 0 0 1.5px #2563eb,
    0 0 0 4px rgba(37, 99, 235, 0.25) !important;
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
