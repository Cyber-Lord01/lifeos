export type MarkdownInline =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: MarkdownInline[] }
  | { type: 'italic'; children: MarkdownInline[] }
  | { type: 'bold_italic'; children: MarkdownInline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; label: string; url: string };

export interface MarkdownListItem {
  ordered: boolean;
  marker: string;
  depth: number;
  inlines: MarkdownInline[];
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: MarkdownInline[] }
  | { type: 'paragraph'; inlines: MarkdownInline[] }
  | { type: 'list'; items: MarkdownListItem[] }
  | { type: 'code_block'; language?: string; code: string }
  | {
      type: 'table';
      headers: MarkdownInline[][];
      rows: MarkdownInline[][][];
    }
  | { type: 'blockquote'; inlines: MarkdownInline[] }
  | { type: 'divider' };

const MAX_INLINE_DEPTH = 4;

const FENCE_OPEN_RE = /^( {0,4})(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/;
const DIVIDER_RE = /^ {0,3}([-*_])\s*(?:\1\s*){2,}$/;
const UNORDERED_LIST_RE = /^([ \t]*)([-*+•])\s+(.+)$/;
const ORDERED_LIST_RE = /^([ \t]*)(\d{1,4})([.)])\s+(.+)$/;
const BLOCKQUOTE_RE = /^ {0,3}>\s?(.*)$/;
const BR_TAG_RE = /<br\s*\/?>/gi;
const WORD_CHAR_RE = /[A-Za-z0-9]/;
const OPEN_PUNCT_RE = /[([{>"'/-]/;
const CLOSE_PUNCT_RE = /[.,!?;:)\]}'"/-]/;

function isHorizontalSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t';
}

function isBoundaryOpenChar(ch: string): boolean {
  return ch === '' || /\s/.test(ch) || OPEN_PUNCT_RE.test(ch);
}

function isBoundaryCloseChar(ch: string): boolean {
  return ch === '' || /\s/.test(ch) || CLOSE_PUNCT_RE.test(ch);
}

function measureIndentWidth(rawIndent: string): number {
  let width = 0;
  for (const ch of rawIndent) {
    width += ch === '\t' ? 4 : 1;
  }
  return width;
}

function normalizeNewlines(input: string): string {
  return input.replace(/\r\n?/g, '\n');
}

function replaceHtmlLineBreaks(input: string): string {
  return input.replace(BR_TAG_RE, '\n');
}

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\/[^\s<>]+$/i.test(url.trim());
}

function pushTextToken(tokens: MarkdownInline[], value: string): void {
  if (!value) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === 'text') {
    last.text += value;
  } else {
    tokens.push({ type: 'text', text: value });
  }
}

/**
 * Find the matching closing backtick run of exact length `runLen` starting at `startIndex`.
 */
function findClosingBackticks(
  text: string,
  startIndex: number,
  runLen: number
): number {
  let i = startIndex;
  while (i < text.length) {
    if (text[i] === '`') {
      let end = i;
      while (end < text.length && text[end] === '`') {
        end++;
      }
      if (end - i === runLen) {
        return i;
      }
      i = end;
    } else {
      i++;
    }
  }
  return -1;
}

/**
 * Locate closing delimiter (`***`, `**`, `*`, `___`, `__`, `_`) while skipping
 * escaped characters, inline code spans, balanced inner formatting spans, and
 * malformed/unmatched delimiter runs cleanly.
 */
function findClosingDelimiter(
  text: string,
  searchFrom: number,
  delim: string,
  options?: { allowRelaxedOpen?: boolean; maxEnd?: number }
): number {
  const delimChar = delim[0];
  const isUnderscore = delimChar === '_';
  const allowRelaxedAsterisk = delimChar === '*';
  const allowRelaxedOpen = Boolean(options?.allowRelaxedOpen);
  const limit = Math.min(text.length, options?.maxEnd ?? text.length);
  let i = searchFrom;

  while (i <= limit - delim.length) {
    const ch = text[i];

    if (ch === '\\' && i + 1 < limit) {
      i += 2;
      continue;
    }

    if (ch === '`') {
      let runEnd = i;
      while (runEnd < limit && text[runEnd] === '`') {
        runEnd++;
      }
      const closeTick = findClosingBackticks(text, runEnd, runEnd - i);
      if (closeTick !== -1 && closeTick < limit) {
        i = closeTick + (runEnd - i);
        continue;
      }
      i = runEnd;
      continue;
    }

    // If a double delimiter is looking for its closer across a newline when opened with
    // boundary whitespace, stop rather than spanning multiple lines on an unmatched `** `.
    if (allowRelaxedOpen && ch === '\n') {
      return -1;
    }

    // 1. When looking for single `*` or `_` and we encounter a double run (`**` / `__`),
    //    either jump cleanly past a balanced `**...**` span or skip the unclosed run
    //    so the second `*` never prematurely terminates the outer single span.
    if (
      delim.length === 1 &&
      text.startsWith(delimChar + delimChar, i) &&
      !text.startsWith(delimChar + delimChar + delimChar, i)
    ) {
      const nextAfterDouble = text[i + 2] ?? '';
      const prevBeforeDouble = i > 0 ? text[i - 1] : '';
      const strictDoubleOpen =
        nextAfterDouble !== '' &&
        !/\s/.test(nextAfterDouble) &&
        (!isUnderscore || !WORD_CHAR_RE.test(prevBeforeDouble));
      const relaxedDoubleOpen =
        !isUnderscore &&
        isHorizontalSpace(nextAfterDouble) &&
        isBoundaryOpenChar(prevBeforeDouble);

      if (strictDoubleOpen || relaxedDoubleOpen) {
        const closeDouble = findClosingDelimiter(
          text,
          i + 2,
          delimChar + delimChar,
          { allowRelaxedOpen: relaxedDoubleOpen, maxEnd: limit }
        );
        if (closeDouble !== -1) {
          i = closeDouble + 2;
          continue;
        }
      }

      // Skip the entire unclosed contiguous run so we never match its trailing char as a closer
      let runEnd = i;
      while (runEnd < limit && text[runEnd] === delimChar) {
        runEnd++;
      }
      i = runEnd;
      continue;
    }

    // 2. When looking for double `**` / `__` and we encounter a single `*` / `_` inside,
    //    step cleanly past balanced `*...*` without letting an unmatched `*` corrupt outer state.
    if (
      delim.length === 2 &&
      ch === delimChar &&
      text[i + 1] !== delimChar &&
      (i === 0 || text[i - 1] !== delimChar)
    ) {
      const prevChar = i > 0 ? text[i - 1] : '';
      const nextChar = text[i + 1] ?? '';
      const canOpenInnerSingle =
        nextChar !== '' &&
        !/\s/.test(nextChar) &&
        (!isUnderscore || !WORD_CHAR_RE.test(prevChar));

      if (canOpenInnerSingle) {
        const closeSingle = findClosingDelimiter(text, i + 1, delimChar, {
          maxEnd: limit,
        });
        if (closeSingle !== -1) {
          // If closing `*` is immediately followed by closing `**` (i.e. `***`),
          // check if no earlier closer exists; reserve first char for inner `*` and close `**` at +1.
          if (text.startsWith(delimChar + delim, closeSingle)) {
            return closeSingle + 1;
          }
          // Only jump past `*...*` if a valid `**` closer does not appear before `closeSingle`
          const doubleBeforeSingle = findClosingDelimiter(text, i + 1, delim, {
            allowRelaxedOpen,
            maxEnd: closeSingle + delim.length,
          });
          if (doubleBeforeSingle !== -1 && doubleBeforeSingle < closeSingle) {
            return doubleBeforeSingle;
          }
          i = closeSingle + 1;
          continue;
        }
      }
    }

    // 3. Candidate closing delimiter match
    if (text.startsWith(delim, i)) {
      const prevChar = i > 0 ? text[i - 1] : '';
      const nextChar = text[i + delim.length] ?? '';
      const hasInnerContent = i > searchFrom;
      const innerSlice = text.slice(searchFrom, i);
      const validUnderscoreBoundary =
        !isUnderscore || !WORD_CHAR_RE.test(nextChar);

      const strictClose = prevChar !== '' && !/\s/.test(prevChar);
      const relaxedClose =
        allowRelaxedAsterisk &&
        isHorizontalSpace(prevChar) &&
        isBoundaryCloseChar(nextChar) &&
        !innerSlice.includes('\n') &&
        innerSlice.trim().length > 0 &&
        // Single `*` cannot be space-padded on BOTH inside ends (`5 * 3 * 2`)
        !(delim.length === 1 && allowRelaxedOpen);

      if (
        (strictClose || relaxedClose) &&
        validUnderscoreBoundary &&
        hasInnerContent &&
        innerSlice.trim().length > 0
      ) {
        // Avoid letting a loose/space-opened `** ` swallow across an unambiguous strict `**word` opener
        return i;
      }

      // If this was a `** ` opener crossing an unambiguous strict `**word` opener, abort relaxed open
      if (
        allowRelaxedOpen &&
        delim.length >= 2 &&
        isHorizontalSpace(prevChar) &&
        nextChar !== '' &&
        !/\s/.test(nextChar) &&
        findClosingDelimiter(text, i + delim.length, delim, {
          allowRelaxedOpen: false,
          maxEnd: limit,
        }) !== -1
      ) {
        return -1;
      }
    }

    i++;
  }

  return -1;
}

/**
 * Parse inline Markdown (`**bold**`, `*italic*`, `***bold italic***`, `` `code` ``,
 * `[label](url)`, `<https://...>`, and backslash escapes) safely, preserving unmatched markers.
 */
export function parseInlineMarkdown(
  rawText: string,
  depth: number = 0
): MarkdownInline[] {
  const text = replaceHtmlLineBreaks(normalizeNewlines(rawText));
  if (!text) return [];

  const tokens: MarkdownInline[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    // 1. Backslash escapes for Markdown punctuation
    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!|>]/.test(text[i + 1])) {
      pushTextToken(tokens, text[i + 1]);
      i += 2;
      continue;
    }

    // 2. Inline code spans
    if (ch === '`') {
      let runEnd = i;
      while (runEnd < text.length && text[runEnd] === '`') {
        runEnd++;
      }
      const runLen = runEnd - i;
      const closeIdx = findClosingBackticks(text, runEnd, runLen);
      if (closeIdx !== -1) {
        let codeText = text.slice(runEnd, closeIdx);
        if (
          codeText.length >= 2 &&
          codeText.startsWith(' ') &&
          codeText.endsWith(' ') &&
          codeText.trim().length > 0
        ) {
          codeText = codeText.slice(1, -1);
        }
        tokens.push({ type: 'code', text: codeText });
        i = closeIdx + runLen;
        continue;
      }
      pushTextToken(tokens, text.slice(i, runEnd));
      i = runEnd;
      continue;
    }

    // 3. Angle autolinks `<https://...>`
    if (ch === '<') {
      const closeAngle = text.indexOf('>', i + 1);
      if (closeAngle !== -1) {
        const candidate = text.slice(i + 1, closeAngle).trim();
        if (isSafeHttpUrl(candidate)) {
          tokens.push({ type: 'link', label: candidate, url: candidate });
          i = closeAngle + 1;
          continue;
        }
      }
    }

    // 4. Markdown links `[label](https://...)`
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (
        closeBracket !== -1 &&
        text[closeBracket + 1] === '(' &&
        !text.slice(i + 1, closeBracket).includes('\n')
      ) {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const url = text.slice(closeBracket + 2, closeParen).trim();
          if (label && isSafeHttpUrl(url)) {
            tokens.push({ type: 'link', label, url });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // 5. Emphasis & Strong (`***`, `**`, `*`, `___`, `__`, `_`)
    if ((ch === '*' || ch === '_') && depth < MAX_INLINE_DEPTH) {
      let runEnd = i;
      while (runEnd < text.length && text[runEnd] === ch && runEnd - i < 3) {
        runEnd++;
      }
      const delim = text.slice(i, runEnd);
      const prevChar = i > 0 ? text[i - 1] : '';
      const nextChar = text[runEnd] ?? '';

      const validStrictOpen = nextChar !== '' && !/\s/.test(nextChar);
      const validRelaxedAsteriskOpen =
        ch === '*' &&
        isHorizontalSpace(nextChar) &&
        isBoundaryOpenChar(prevChar);
      const validUnderscoreOpen =
        ch !== '_' || !WORD_CHAR_RE.test(prevChar);

      if ((validStrictOpen || validRelaxedAsteriskOpen) && validUnderscoreOpen) {
        const closeIdx = findClosingDelimiter(text, runEnd, delim, {
          allowRelaxedOpen: !validStrictOpen && validRelaxedAsteriskOpen,
        });
        if (closeIdx !== -1) {
          const rawInner = text.slice(runEnd, closeIdx);
          const trimmedInner =
            ch === '*' ? rawInner.replace(/^[ \t]+|[ \t]+$/g, '') : rawInner;
          if (trimmedInner.length > 0) {
            const children = parseInlineMarkdown(trimmedInner, depth + 1);
            const type =
              delim.length === 3
                ? 'bold_italic'
                : delim.length === 2
                ? 'bold'
                : 'italic';
            tokens.push({ type, children });
            i = closeIdx + delim.length;
            continue;
          }
        }
      }

      // Unmatched or non-opening delimiter run -> keep literally as plain text
      pushTextToken(tokens, delim);
      i = runEnd;
      continue;
    }

    pushTextToken(tokens, ch);
    i++;
  }

  return tokens;
}

/**
 * Split a Markdown pipe table row respecting escaped pipes and inline backticks.
 */
export function splitTableCells(rawLine: string): string[] {
  let line = rawLine.trim();
  if (line.startsWith('|')) {
    line = line.slice(1);
  }
  if (line.endsWith('|') && !line.endsWith('\\|')) {
    line = line.slice(0, -1);
  }

  const cells: string[] = [];
  let current = '';
  let inBackticks = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && i + 1 < line.length && line[i + 1] === '|') {
      current += '|';
      i++;
      continue;
    }
    if (ch === '`') {
      inBackticks = !inBackticks;
      current += ch;
      continue;
    }
    if (ch === '|' && !inBackticks) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  if (!trimmed.includes('|') && !trimmed.startsWith('-')) return false;
  const cells = splitTableCells(trimmed);
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{1,}:?$/.test(cell.trim()));
}

function isTableStart(lines: string[], index: number): boolean {
  if (index + 1 >= lines.length) return false;
  const headerLine = lines[index];
  const separatorLine = lines[index + 1];
  if (!headerLine.includes('|')) return false;
  if (!isTableSeparatorLine(separatorLine)) return false;
  const headerCells = splitTableCells(headerLine);
  const sepCells = splitTableCells(separatorLine);
  return headerCells.length > 0 && headerCells.length === sepCells.length;
}

function isListLine(line: string): boolean {
  return UNORDERED_LIST_RE.test(line) || ORDERED_LIST_RE.test(line);
}

function isBlockBoundary(lines: string[], index: number): boolean {
  const line = lines[index];
  if (!line.trim()) return true;
  if (FENCE_OPEN_RE.test(line)) return true;
  if (HEADING_RE.test(line)) return true;
  if (DIVIDER_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (isListLine(line)) return true;
  if (isTableStart(lines, index)) return true;
  return false;
}

/**
 * Parse a Markdown message string into structured UI blocks while safely handling
 * incomplete fences, malformed/truncated tables, nested lists, and stray markers.
 */
export function parseMarkdownBlocks(rawText: string): MarkdownBlock[] {
  const normalized = normalizeNewlines(rawText).trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (!line.trim()) {
      i++;
      continue;
    }

    // 1. Fenced code block (```lang or ~~~lang, supports up to 4 spaces indent)
    const fenceMatch = FENCE_OPEN_RE.exec(line);
    if (fenceMatch) {
      const fenceSeq = fenceMatch[2];
      const fenceChar = fenceSeq[0];
      const fenceLen = fenceSeq.length;
      const info = fenceMatch[3].trim();

      // Valid backtick info strings do not contain backticks
      if (!(fenceChar === '`' && info.includes('`'))) {
        const language = info ? info.split(/\s+/)[0] : undefined;
        const codeLines: string[] = [];
        const closeRe = new RegExp(`^ {0,4}${fenceChar}{${fenceLen},}\\s*$`);
        i++;

        while (i < lines.length && !closeRe.test(lines[i])) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length && closeRe.test(lines[i])) {
          i++;
        }

        blocks.push({
          type: 'code_block',
          language,
          code: codeLines.join('\n'),
        });
        continue;
      }
    }

    // 2. Markdown table (Header row + |---| separator + data rows)
    if (isTableStart(lines, i)) {
      const rawHeaders = splitTableCells(lines[i]);
      const colCount = rawHeaders.length;
      const headers = rawHeaders.map((cell) => parseInlineMarkdown(cell));
      i += 2; // Skip header & separator rows

      const rows: MarkdownInline[][][] = [];
      while (i < lines.length) {
        const rowLine = lines[i];
        if (!rowLine.trim() || !rowLine.includes('|')) break;
        if (
          FENCE_OPEN_RE.test(rowLine) ||
          HEADING_RE.test(rowLine) ||
          DIVIDER_RE.test(rowLine)
        ) {
          break;
        }
        const rawCells = splitTableCells(rowLine);
        const normalizedCells: MarkdownInline[][] = [];
        for (let c = 0; c < colCount; c++) {
          if (c === colCount - 1 && rawCells.length > colCount) {
            normalizedCells.push(
              parseInlineMarkdown(rawCells.slice(c).join(' | '))
            );
          } else {
            normalizedCells.push(parseInlineMarkdown(rawCells[c] ?? ''));
          }
        }
        rows.push(normalizedCells);
        i++;
      }

      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // 3. Heading (`#` to `######`)
    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = Math.min(6, Math.max(1, headingMatch[1].length)) as
        | 1
        | 2
        | 3
        | 4
        | 5
        | 6;
      blocks.push({
        type: 'heading',
        level,
        inlines: parseInlineMarkdown(headingMatch[2]),
      });
      i++;
      continue;
    }

    // 4. Horizontal rule / divider (`---`, `***`, `___`)
    if (DIVIDER_RE.test(line)) {
      blocks.push({ type: 'divider' });
      i++;
      continue;
    }

    // 5. Blockquote (`> ...`)
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const qm = BLOCKQUOTE_RE.exec(lines[i]);
        if (!qm) break;
        quoteLines.push(qm[1]);
        i++;
      }
      blocks.push({
        type: 'blockquote',
        inlines: parseInlineMarkdown(quoteLines.join(' ')),
      });
      continue;
    }

    // 6. Ordered & Unordered Lists (supports mixed/nested items including 4-space nesting + continuation lines)
    if (isListLine(line)) {
      const items: MarkdownListItem[] = [];
      const indentStack: number[] = [];

      while (i < lines.length) {
        const cur = lines[i];
        if (!cur.trim()) {
          // Consume a single blank line if followed immediately by another non-divider list item
          if (
            i + 1 < lines.length &&
            !DIVIDER_RE.test(lines[i + 1]) &&
            isListLine(lines[i + 1])
          ) {
            i++;
            continue;
          }
          break;
        }

        if (
          DIVIDER_RE.test(cur) ||
          FENCE_OPEN_RE.test(cur) ||
          HEADING_RE.test(cur) ||
          BLOCKQUOTE_RE.test(cur) ||
          isTableStart(lines, i)
        ) {
          break;
        }

        const ulMatch = UNORDERED_LIST_RE.exec(cur);
        const olMatch = ORDERED_LIST_RE.exec(cur);

        if (ulMatch || olMatch) {
          const ordered = Boolean(olMatch);
          const leadingSpaces = ulMatch ? ulMatch[1] : olMatch![1];
          const marker = ulMatch ? '•' : `${olMatch![2]}.`;
          let prevRawLine = cur;
          let rawItemText = (ulMatch ? ulMatch[3] : olMatch![4]).trim();

          const indentWidth = measureIndentWidth(leadingSpaces);
          if (indentStack.length === 0) {
            indentStack.push(indentWidth);
          } else {
            while (
              indentStack.length > 1 &&
              indentWidth < indentStack[indentStack.length - 1]
            ) {
              indentStack.pop();
            }
            const currentTop = indentStack[indentStack.length - 1];
            if (indentWidth - currentTop >= 2) {
              indentStack.push(indentWidth);
            }
          }
          const depth = Math.min(4, indentStack.length - 1);
          i++;

          // Append indented soft-wrapped continuation lines inside this item
          while (i < lines.length) {
            const cont = lines[i];
            if (!cont.trim()) break;
            if (!/^[ \t]+/.test(cont)) break;
            if (
              isListLine(cont) ||
              FENCE_OPEN_RE.test(cont) ||
              HEADING_RE.test(cont) ||
              DIVIDER_RE.test(cont) ||
              BLOCKQUOTE_RE.test(cont) ||
              isTableStart(lines, i)
            ) {
              break;
            }
            const sep = / {2,}$/.test(prevRawLine) ? '\n' : ' ';
            rawItemText += `${sep}${cont.trim()}`;
            prevRawLine = cont;
            i++;
          }

          items.push({
            ordered,
            marker,
            depth,
            inlines: parseInlineMarkdown(rawItemText.trim()),
          });
          continue;
        }

        break;
      }

      blocks.push({ type: 'list', items });
      continue;
    }

    // 7. Paragraph
    const paragraphParts: string[] = [];
    while (i < lines.length) {
      const pLine = lines[i];
      if (isBlockBoundary(lines, i)) break;
      const hasHardBreak = / {2,}$/.test(pLine);
      const cleaned = pLine.trim();
      if (paragraphParts.length === 0) {
        paragraphParts.push(cleaned);
      } else if (paragraphParts[paragraphParts.length - 1].endsWith('\n')) {
        paragraphParts.push(cleaned);
      } else {
        paragraphParts.push(` ${cleaned}`);
      }
      if (hasHardBreak) {
        paragraphParts.push('\n');
      }
      i++;
    }

    const joinedParagraph = paragraphParts.join('').trim();
    if (joinedParagraph) {
      blocks.push({
        type: 'paragraph',
        inlines: parseInlineMarkdown(joinedParagraph),
      });
    }
  }

  return blocks;
}

/**
 * Extract plain display text from parsed inline nodes (used for column sizing & accessibility).
 */
export function inlineNodesToPlainText(nodes: MarkdownInline[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
        case 'code':
          return node.text;
        case 'link':
          return node.label;
        case 'bold':
        case 'italic':
        case 'bold_italic':
          return inlineNodesToPlainText(node.children);
      }
    })
    .join('');
}
