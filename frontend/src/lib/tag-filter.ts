export const TAG_FILTER_KEYWORDS = ["and", "or", "not"] as const;

export type TagFilterSymbol = (typeof TAG_FILTER_KEYWORDS)[number] | "(" | ")";

export type TagFilterToken = { kind: "tag"; tag: string } | { kind: "symbol"; symbol: TagFilterSymbol };

type TagFilterExpression =
  | { kind: "tag"; tag: string }
  | { kind: "not"; operand: TagFilterExpression }
  | { kind: "and" | "or"; left: TagFilterExpression; right: TagFilterExpression };

const SERIALIZED_TOKEN = /"(?:[^"\\]|\\.)*"|[()]|[^\s()"]+/g;
const BARE_TAG = /^[^\s()"\\]+$/;
const DRAFT_DELIMITER = /[()]|(?<=^|\s)(?:and|or|not)(?=\s)/gi;

export function asTagFilterSymbol(text: string): TagFilterSymbol | null {
  const normalizedText = text.trim().toLowerCase();
  if (normalizedText === "(" || normalizedText === ")") return normalizedText;
  return TAG_FILTER_KEYWORDS.find((keyword) => keyword === normalizedText) ?? null;
}

export function serializeTagFilter(tokens: readonly TagFilterToken[]): string {
  return tokens
    .map((token) => {
      if (token.kind === "symbol") return token.symbol;
      return BARE_TAG.test(token.tag) && asTagFilterSymbol(token.tag) === null ? token.tag : JSON.stringify(token.tag);
    })
    .join(" ");
}

function unquoteTag(text: string): string {
  try {
    return String(JSON.parse(text));
  } catch {
    return text.slice(1, -1);
  }
}

export function parseTagFilter(text: string): TagFilterToken[] {
  return (text.match(SERIALIZED_TOKEN) ?? []).flatMap((part): TagFilterToken[] => {
    const symbol = asTagFilterSymbol(part);
    if (symbol) return [{ kind: "symbol", symbol }];
    const tag = (part.startsWith('"') ? unquoteTag(part) : part).trim().toLowerCase();
    return tag ? [{ kind: "tag", tag }] : [];
  });
}

/** Moves every completed tag and keyword out of the typed text, leaving what is still being typed. */
export function detachTokens(
  draft: string,
  availableTags: readonly string[]
): { tokens: TagFilterToken[]; draft: string } {
  const tokens: TagFilterToken[] = [];
  let remaining = draft;
  let detached = true;
  while (detached) {
    detached = false;
    for (const match of remaining.matchAll(DRAFT_DELIMITER)) {
      const symbol = asTagFilterSymbol(match[0]);
      const precedingText = remaining.slice(0, match.index).trim().toLowerCase();
      if (!symbol || (precedingText !== "" && !availableTags.includes(precedingText))) continue;
      if (precedingText !== "") tokens.push({ kind: "tag", tag: precedingText });
      tokens.push({ kind: "symbol", symbol });
      remaining = remaining.slice(match.index + match[0].length).trimStart();
      detached = true;
      break;
    }
  }
  return { tokens, draft: remaining };
}

function inspectParentheses(tokens: readonly TagFilterToken[]) {
  const matchedTokens: TagFilterToken[] = [];
  let depth = 0;
  let hasStrayClosing = false;
  for (const token of tokens) {
    if (token.kind === "symbol" && token.symbol === ")") {
      if (depth === 0) {
        hasStrayClosing = true;
        continue;
      }
      depth -= 1;
    } else if (token.kind === "symbol" && token.symbol === "(") {
      depth += 1;
    }
    matchedTokens.push(token);
  }
  return { matchedTokens, hasStrayClosing, hasUnclosed: depth > 0 };
}

export function describeParenthesesProblem(tokens: readonly TagFilterToken[]): string | null {
  const { hasStrayClosing, hasUnclosed } = inspectParentheses(tokens);
  if (hasStrayClosing) return 'Missing an opening "(".';
  if (hasUnclosed) return 'Missing a closing ")".';
  return null;
}

function combine(
  kind: "and" | "or",
  left: TagFilterExpression | null,
  right: TagFilterExpression | null
): TagFilterExpression | null {
  return left && right ? { kind, left, right } : (left ?? right);
}

function buildExpression(tokens: readonly TagFilterToken[]): TagFilterExpression | null {
  const { matchedTokens } = inspectParentheses(tokens);
  let position = 0;

  function takeSymbol(symbol: TagFilterSymbol): boolean {
    const token = matchedTokens[position];
    if (token?.kind !== "symbol" || token.symbol !== symbol) return false;
    position += 1;
    return true;
  }

  function parseOperand(): TagFilterExpression | null {
    if (takeSymbol("not")) {
      const operand = parseOperand();
      return operand && { kind: "not", operand };
    }
    if (takeSymbol("(")) {
      const group = parseAlternatives();
      takeSymbol(")");
      return group;
    }
    const token = matchedTokens[position];
    if (token?.kind !== "tag") return null;
    position += 1;
    return token;
  }

  function parseRequirements(): TagFilterExpression | null {
    let expression: TagFilterExpression | null = null;
    while (position < matchedTokens.length) {
      if (takeSymbol("and")) continue;
      const token = matchedTokens[position];
      if (token.kind === "symbol" && (token.symbol === "or" || token.symbol === ")")) break;
      expression = combine("and", expression, parseOperand());
    }
    return expression;
  }

  function parseAlternatives(): TagFilterExpression | null {
    let expression = parseRequirements();
    while (takeSymbol("or")) expression = combine("or", expression, parseRequirements());
    return expression;
  }

  return parseAlternatives();
}

function evaluate(expression: TagFilterExpression, tags: readonly string[]): boolean {
  switch (expression.kind) {
    case "tag":
      return tags.includes(expression.tag);
    case "not":
      return !evaluate(expression.operand, tags);
    case "and":
      return evaluate(expression.left, tags) && evaluate(expression.right, tags);
    case "or":
      return evaluate(expression.left, tags) || evaluate(expression.right, tags);
  }
}

export function createTagMatcher(tagFilter: string): (tags: readonly string[]) => boolean {
  const expression = buildExpression(parseTagFilter(tagFilter));
  return (tags) => expression === null || evaluate(expression, tags);
}
