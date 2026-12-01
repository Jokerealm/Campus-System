export type MathToken = { kind: "text" | "math"; value: string; display: boolean };

const bareCommand =
  /\\(?:dfrac|tfrac|frac|sqrt|left|right|begin|end|overline|underline|overrightarrow|vec|bar|hat|widehat|angle|triangle|circ|degree|cdot|times|div|pm|mp|leq?|geq?|ne[q]?|approx|parallel|perp|sim|cong|infty|pi|alpha|beta|gamma|theta|lambda|mu|omega|Delta|sum|prod|int|lim|sin|cos|tan|log|ln|mathrm|mathbf|mathbb|operatorname|text|qquad|quad)(?![a-zA-Z])/y;
const asciiWord = /[A-Za-z]+/y;
const number = /\d+(?:\.\d+)?/y;
const operators = "+-−=*/<>≤≥≠±×÷(),[]^_|:′'~";

function groupEnds(source: string) {
  const ends = new Map<number, number>(),
    stack: number[] = [];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "\\") {
      i++;
      continue;
    }
    if (source[i] === "{") stack.push(i);
    if (source[i] === "}" && stack.length) ends.set(stack.pop()!, i + 1);
  }
  return ends;
}

function matchAt(pattern: RegExp, source: string, index: number) {
  pattern.lastIndex = index;
  return pattern.exec(source)?.[0] || "";
}

// Many bank imports contain unwrapped TeX in otherwise ordinary Chinese prose.
// Only classify an expression when it contains a known command or an actual script.
export function tokenizeBareMath(source: string): MathToken[] {
  const tokens: MathToken[] = [];
  const ends = groupEnds(source);
  const protectedText =
    /!\[[^\]\n]*\]\([^\s)\n]+\)|(?:https?:\/\/|[A-Za-z]:[\\/]|\/(?:api|assets)\/)[^\s\u3400-\u9fff，。]+|_q\d+_img\d+|[A-Za-z]{2,}[\da-zA-Z]*(?:_[\da-zA-Z]+)+/y;
  const envStart = /\\begin\{(cases|array|[pbBvV]?matrix|aligned(?:at)?|gathered|smallmatrix|split)\}/y;
  let copied = 0,
    i = 0;
  while (i < source.length) {
    const protectedValue = matchAt(protectedText, source, i);
    if (protectedValue) {
      i += protectedValue.length;
      continue;
    }
    if (source.startsWith("__", i)) {
      while (source[i] === "_") i++;
      continue;
    }
    const start = i;
    let math = false;
    while (i < source.length) {
      const c = source[i];
      if (source.startsWith("__", i)) break;
      if (c === "\\" && source.startsWith("\\begin{", i)) {
        envStart.lastIndex = i;
        const match = envStart.exec(source);
        if (match) {
          const close = "\\end{" + match[1] + "}";
          const end = source.indexOf(close, envStart.lastIndex);
          if (end >= 0) {
            math = true;
            i = end + close.length;
            continue;
          }
        }
      }
      const command = c === "\\" ? matchAt(bareCommand, source, i) : "";
      if (command) {
        math = true;
        i += command.length;
        if ((command === "\\left" || command === "\\right") && source[i] === ".") i++;
        continue;
      }
      if (c === "{") {
        const end = ends.get(i);
        if (!end) break;
        i = end;
        continue;
      }
      if (/[A-Za-z]/.test(c)) {
        const word = matchAt(asciiWord, source, i);
        if (word.length > 1 && !/^(?:[A-Z]{2,4}|sin|cos|tan|log|ln|lim)$/.test(word)) break;
        i += word.length;
        continue;
      }
      if (/\d/.test(c)) {
        i += matchAt(number, source, i).length;
        continue;
      }
      if (
        i > start &&
        (c === "^" || c === "_") &&
        /[A-Za-z0-9)]/.test(source[i - 1] || " ") &&
        /[A-Za-z0-9{]/.test(source[i + 1] || " ")
      )
        math = true;
      if (operators.includes(c) || /[ \t]/.test(c)) {
        i++;
        continue;
      }
      if (math && c === "\\" && /[{},;!:|% ]/.test(source[i + 1] || "\n")) {
        i += 2;
        continue;
      }
      break;
    }
    if (math) {
      const raw = source.slice(start, i);
      const value = raw
        .trim()
        .replace(/[,;:]+$/, "")
        .trimEnd();
      const first = start + raw.length - raw.trimStart().length;
      if (first > copied) tokens.push({ kind: "text", value: source.slice(copied, first), display: false });
      tokens.push({ kind: "math", value, display: false });
      copied = first + value.length;
    }
    if (i === start) i += matchAt(asciiWord, source, i).length || 1;
  }
  if (copied < source.length) tokens.push({ kind: "text", value: source.slice(copied), display: false });
  return tokens;
}

function closing(source: string, start: number, delimiter: string) {
  for (let i = start; i < source.length; i++) {
    if (source.startsWith(delimiter, i)) {
      if (delimiter !== "$") return i;
      // A subsequent price or the opening dollar of another equation is not a closing delimiter.
      if (/\d/.test(source[i + 1] || "") && /^\d[\d.,]*[\s,，、–-]*$/.test(source.slice(start, i))) return -1;
      return i;
    }
    if (source[i] === "\\") i++;
    else if (delimiter === "$" && source[i] === "\n") break;
  }
  return -1;
}

function pairAt(source: string, index: number) {
  if (source.startsWith("$$", index)) return ["$$", "$$"];
  if (source.startsWith("\\[", index)) return ["\\[", "\\]"];
  if (source.startsWith("\\(", index)) return ["\\(", "\\)"];
  if (source[index] === "$" && !/\s/.test(source[index + 1] || " ")) return ["$", "$"];
}

// A price followed by prose must not consume the opening dollar of a later expression.
function priceWithProse(body: string) {
  return (
    /^\d[\d,.]*(?:\s+[A-Za-z]{2,}|[\s，。！？；：、,;:]*[\u3400-\u9fff]|[，。！？；：、]\s*$)/.test(body) &&
    !/[\\^_={}]/.test(body)
  );
}

export function completeMathPrefix(source: string) {
  for (let i = 0; i < source.length; i++) {
    if (source.startsWith("\\$", i)) {
      i++;
      continue;
    }
    const pair = pairAt(source, i);
    if (!pair) continue;
    const from = i + pair[0].length;
    const end = closing(source, from, pair[1]);
    if (end >= from && !(pair[0] === "$" && priceWithProse(source.slice(from, end)))) {
      i = end + pair[1].length - 1;
    } else if (
      pair[0] !== "$" ||
      !/^\d[\d,.]*(?:$|\s|[\u3400-\u9fff，。！？；：、;:])/.test(source.slice(from))
    ) {
      return source.slice(0, i);
    }
  }
  return source;
}

export function tokenizeMath(source: string, bare = true): MathToken[] {
  const result: MathToken[] = [];
  let plain = "";
  function flush() {
    if (plain) {
      if (bare) result.push(...tokenizeBareMath(plain));
      else result.push({ kind: "text", value: plain, display: false });
    }
    plain = "";
  }
  for (let i = 0; i < source.length; ) {
    if (source.startsWith("\\$", i)) {
      plain += "$";
      i += 2;
      continue;
    }
    const pair = pairAt(source, i);
    if (pair) {
      const from = i + pair[0].length;
      const end = closing(source, from, pair[1]);
      if (
        end > from &&
        source.slice(from, end).trim() &&
        !(pair[0] === "$" && priceWithProse(source.slice(from, end)))
      ) {
        flush();
        result.push({
          kind: "math",
          value: source.slice(from, end),
          display: pair[0] === "$$" || pair[0] === "\\[",
        });
        i = end + pair[1].length;
        continue;
      }
    }
    plain += source[i++];
  }
  flush();
  return result;
}
