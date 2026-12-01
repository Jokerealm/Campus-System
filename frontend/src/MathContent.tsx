import { createElement, Fragment, useMemo, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { tokenizeMath } from "./math-tokens";
import "./math-content.css";
import { normalizeImportedMath } from "./math-notation";

export { tokenizeMath, tokenizeBareMath, completeMathPrefix } from "./math-tokens";

export function MathFormula({ tex, display = false }: { tex: string; display?: boolean }) {
  const rendered = useMemo(() => {
    try {
      if (tex.length > 16000) return null;
      return katex.renderToString(normalizeImportedMath(tex), {
        displayMode: display,
        output: "htmlAndMathml",
        trust: false,
        throwOnError: true,
        strict: "ignore",
        maxSize: 12,
        maxExpand: 700,
      });
    } catch {
      return null;
    }
  }, [tex, display]);
  // Only KaTeX's untrusted-mode output reaches this sink. The fallback is an escaped React text node.
  return rendered ? (
    <span
      className={display ? "formula-display" : "formula-inline"}
      dangerouslySetInnerHTML={{ __html: rendered }}
    />
  ) : (
    <span>{tex}</span>
  );
}

function mathText(value: string, inline: boolean) {
  return tokenizeMath(value).map((token, i) =>
    token.kind === "math" ? (
      <MathFormula key={i} tex={token.value} display={!inline && token.display} />
    ) : (
      token.value
    ),
  );
}

const inlineTags = new Set("span strong b em i u del s mark small sub sup kbd".split(" "));
const blockTags = new Set(
  "p div section h1 h2 h3 h4 h5 h6 blockquote ul ol li figure figcaption table thead tbody tfoot tr th td caption".split(
    " ",
  ),
);
const omit = new Set(
  "script style template iframe object embed form input textarea select button noscript svg math link base meta audio video".split(
    " ",
  ),
);

function safeUrl(value: string, assetBase: string, image: boolean) {
  if (!value) return;
  if (image && /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(value)) return value;
  try {
    const url = new URL(value, document.baseURI);
    if (!["http:", "https:"].includes(url.protocol) && !(url.protocol === "mailto:" && !image)) return;
    if (assetBase && value.startsWith("/api/assets/")) return new URL(value, assetBase).href;
    return url.href;
  } catch {
    return;
  }
}

function richContent(html: string, inline: boolean, preview: boolean, assetBase: string) {
  // A template is inert. Rebuild permitted elements and individual attributes rather than mounting source HTML.
  const template = document.createElement("template");
  template.innerHTML = html;
  function children(parent: ParentNode): ReactNode[] {
    const result: ReactNode[] = [];
    let run = "";
    function flush() {
      if (run) result.push(<Fragment key={result.length}>{mathText(run, preview)}</Fragment>);
      run = "";
    }
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        const value = node.textContent || "";
        // Source indentation between paragraphs, list items or table rows is not a line of content.
        if (
          !value.trim() &&
          [node.previousSibling, node.nextSibling].some(
            (sibling) => sibling instanceof Element && blockTags.has(sibling.localName),
          )
        )
          continue;
        run += value;
        continue;
      }
      if (!(node instanceof Element)) continue;
      const tag = node.localName.toLowerCase();
      if (omit.has(tag) || node.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
      if (tag === "br") {
        run += preview ? " " : "\n";
        continue;
      }
      flush();
      const key = result.length;
      if (tag === "img") {
        const alt = node.getAttribute("alt") || "题图";
        const src = safeUrl(node.getAttribute("src") || "", assetBase, true);
        if (src) result.push(preview ? alt : <img key={key} src={src} alt={alt} loading="lazy" />);
      } else if (tag === "pre" || tag === "code") {
        result.push(createElement(inline ? "code" : tag, { key }, node.textContent));
      } else if (tag === "a") {
        const href = safeUrl(node.getAttribute("href") || "", assetBase, false);
        result.push(
          createElement(
            href && !preview ? "a" : "span",
            href && !preview ? { key, href } : { key },
            children(node),
          ),
        );
      } else if (inlineTags.has(tag) || blockTags.has(tag)) {
        const block = blockTags.has(tag);
        const element = inline && block ? "span" : tag;
        const props: {
          key: number;
          className?: string;
          rowSpan?: number;
          colSpan?: number;
          type?: string;
          start?: number;
          reversed?: boolean;
          value?: number;
          "data-label"?: string;
        } = { key };
        // These structural classes are produced by this app's Markdown/table/image formatter.
        const classes = Array.from(node.classList).filter((c) =>
          /^(?:render-(?:table-wrap|gap|image-grid|inline-image)|math-blank|muted-text|source-paper)$/.test(
            c,
          ),
        );
        if (classes.length) props.className = classes.join(" ");
        if (element === "td" || element === "th") {
          for (const name of ["rowSpan", "colSpan"] as const) {
            const n = Number(node.getAttribute(name));
            if (Number.isInteger(n) && n >= 1 && n <= 100) props[name] = n;
          }
        }
        if (element === "ol") {
          const type = node.getAttribute("type") || "";
          if (/^[aAiI1]$/.test(type)) props.type = type;
          const start = node.getAttribute("start");
          if (start && /^-?\d{1,8}$/.test(start)) props.start = Number(start);
          if (node.hasAttribute("reversed")) props.reversed = true;
        }
        if (tag === "li") {
          const label = node.getAttribute("data-label") || "";
          if (/^[A-Ha-h]$/.test(label)) {
            props["data-label"] = label;
            if (preview) result.push(label + ". ");
          }
          const value = node.getAttribute("value");
          if (element === "li" && value && /^-?\d{1,8}$/.test(value)) props.value = Number(value);
        }
        result.push(createElement(element, props, children(node)));
        if (block && inline) result.push(" ");
      } else {
        result.push(<Fragment key={key}>{children(node)}</Fragment>);
      }
    }
    flush();
    return result;
  }
  return children(template.content);
}

type Props = {
  text?: string;
  html?: string;
  as?: "div" | "span" | "p";
  className?: string;
  preview?: boolean;
  assetBase?: string;
};

export function MathContent({
  text = "",
  html,
  as: Tag = "div",
  className = "",
  preview = false,
  assetBase = "",
}: Props) {
  const inline = Tag !== "div" || preview;
  const content = useMemo(
    () => (html === undefined ? mathText(text, preview) : richContent(html, inline, preview, assetBase)),
    [text, html, inline, preview, assetBase],
  );
  return (
    <Tag className={["math-content", preview ? "math-preview" : "", className].filter(Boolean).join(" ")}>
      {content}
    </Tag>
  );
}
