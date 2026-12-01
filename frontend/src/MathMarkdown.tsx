import { Fragment, useMemo, type ReactNode } from "react";
import { completeMathPrefix, MathFormula, tokenizeBareMath, tokenizeMath } from "./MathContent";
import "./math-markdown.css";

type Options = { imageUrl?: (path: string) => string; hideImages?: boolean };

// Keep math and code intact while splitting Markdown into paragraphs, rows and cells.
function protectExpressions(text: string) {
  let marker = "\uFFFC";
  while (text.includes(marker)) marker += "\uFFFC";
  const nodes: ReactNode[] = [];
  const hold = (node: ReactNode) => marker + (nodes.push(node) - 1) + marker;
  const math = (source: string) => tokenizeMath(source, false).map(token => {
    if (token.kind === "text") return token.value;
    const slot = hold(<MathFormula tex={token.value} display={token.display}/>);
    return token.display ? "\n\n" + slot + "\n\n" : slot;
  }).join("");
  let body = "", offset = 0;
  for (const match of text.matchAll(/^```([^\n]*)\n([\s\S]*?)^```[ \t]*$|`([^`\n]+)`/gm)) {
    body += math(text.slice(offset, match.index));
    if (match[3] !== undefined) body += hold(<code>{match[3]}</code>);
    else if (/^(?:math|latex|tex)$/i.test(match[1].trim())) {
      const source = match[2].trim();
      const tokens = tokenizeMath(source);
      const tex = tokens.length === 1 && tokens[0].kind === "math" ? tokens[0].value : source;
      body += "\n\n" + hold(<MathFormula tex={tex} display/>) + "\n\n";
    } else body += "\n\n" + hold(<pre><code>{match[2].trimEnd()}</code></pre>) + "\n\n";
    offset = match.index! + match[0].length;
  }
  body += math(text.slice(offset));
  const slots = new RegExp(marker + "(\\d+)" + marker);
  const restore = (s: string) => s.split(slots).map((part, i) =>
    <Fragment key={i}>{i % 2 ? nodes[Number(part)] : tokenizeBareMath(part).map((token, j) =>
      token.kind === "math" ? <MathFormula key={j} tex={token.value}/> : token.value)}</Fragment>);
  const inline = (s: string) => s.split(/\*\*([^*]+)\*\*/).map((part, i) =>
    i % 2 ? <strong key={i}>{restore(part)}</strong> : <Fragment key={i}>{restore(part)}</Fragment>);
  return { body, inline, slot: new RegExp("^" + slots.source + "$") };
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
const tableSeparator = (row: string) => cells(row).every(cell => /^:?-{3,}:?$/.test(cell));
const listItem = /^\s*(?:([-*+])|(\d+)\.)\s+(.+)$/;
const imageLine = /^!\[([^\]]*)\]\(([^)]+)\)$/;

function renderText(text: string, { imageUrl, hideImages }: Options) {
  const { body, inline, slot } = protectExpressions(text.replace(/\r\n?/g, "\n"));
  const lines = body.split("\n");
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const heading = line.match(/^#{1,6}\s+(.+)/);
    const image = line.match(imageLine);
    const item = line.match(listItem);
    if (image && (hideImages || imageUrl)) {
      if (!hideImages && imageUrl) blocks.push(<figure key={i} className="render-inline-image">
        <img src={imageUrl(image[2])} alt={image[1] || "题图"}/><figcaption>{image[1] || "题图"}</figcaption>
      </figure>);
    } else if (heading) blocks.push(<h3 key={i}>{inline(heading[1])}</h3>);
    else if (/^-{3,}$/.test(line)) blocks.push(<hr key={i}/>);
    else if (slot.test(line)) blocks.push(<div key={i}>{inline(line)}</div>);
    else if (item) {
      const Tag = item[2] ? "ol" : "ul";
      const entries = [<li key={i}>{inline(item[3])}</li>];
      let next;
      while ((next = lines[i+1]?.match(listItem)) && Boolean(next[2]) === Boolean(item[2])) {
        entries.push(<li key={++i}>{inline(next[3])}</li>);
      }
      blocks.push(<Tag key={i} start={item[2] ? Number(item[2]) : undefined}>{entries}</Tag>);
    } else if (line.includes("|") && lines[i+1]?.includes("|") &&
      (tableSeparator(lines[i+1]) || (cells(line).length >= 3 && cells(lines[i+1]).length >= 3))) {
      const header = cells(line);
      const rows: string[][] = [];
      while (lines[i+1]?.includes("|")) {
        const next = lines[++i];
        if (!tableSeparator(next)) rows.push(cells(next));
      }
      blocks.push(<div key={i} className="render-table-wrap"><table><thead><tr>
        {header.map((cell, j) => <th key={j}>{inline(cell)}</th>)}</tr></thead><tbody>
        {rows.map((row, j) => <tr key={j}>{row.map((cell, k) => <td key={k}>{inline(cell)}</td>)}</tr>)}
      </tbody></table></div>);
    } else blocks.push(<p key={i}>{inline(line)}</p>);
  }
  return blocks;
}

export function MathMarkdown({ text, imageUrl, hideImages, streaming = false }: Options & { text: string; streaming?: boolean }) {
  const blocks = useMemo(() => renderText(streaming ? completeMathPrefix(text) : text, { imageUrl, hideImages }), [text, imageUrl, hideImages, streaming]);
  return <div className="math-markdown">{blocks}</div>;
}
