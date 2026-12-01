import assert from "node:assert/strict";
import test from "node:test";
import katex from "katex";
import { completeMathPrefix, tokenizeMath } from "../src/math-tokens.ts";
import { normalizeImportedMath } from "../src/math-notation.ts";

const formulas = (source) => tokenizeMath(source).filter((token) => token.kind === "math");

test("typeset imported equations, keeping question blanks and adjacent delimiters distinct", () => {
  assert.deepEqual(
    formulas("函数y=\\sqrt{x-1}的自变量范围是 ____").map((t) => t.value),
    ["y=\\sqrt{x-1}"],
  );
  assert.deepEqual(
    formulas("$\\frac{1}{2025}$$-\\frac{1}{2025}$").map((t) => t.value),
    ["\\frac{1}{2025}", "-\\frac{1}{2025}"],
  );
  assert.equal(formulas("$\\frac{x}{2}-$1")[0].value, "\\frac{x}{2}-");
  for (const source of ["\\begin{cases} 30%x=15 \\\\ y=2 \\end{cases}", "$S_{△}_{ABC}$"]) {
    const equation = formulas(source);
    assert.equal(equation.length, 1);
    assert.doesNotThrow(() =>
      katex.renderToString(normalizeImportedMath(equation[0].value), { trust: false }),
    );
  }
});

test("keep prices, identifiers and incomplete streamed formulas distinct", () => {
  for (const text of [
    "价格 $5 和 $10",
    "/api/assets/question_one.png",
    "![题图_q002_img04](assets/题图_q002_img04.png)",
  ]) {
    assert.equal(formulas(text).length, 0);
  }
  assert.deepEqual(tokenizeMath("共 \\$5"), [{ kind: "text", value: "共 $5", display: false }]);
  assert.equal(completeMathPrefix("价格 $5，答案为 \\[\\frac{1}"), "价格 $5，答案为 ");
  assert.equal(completeMathPrefix("价格 $5；$x$2"), "价格 $5；$x$2");
  assert.deepEqual(
    formulas("价格 $5；$x$2").map((t) => t.value),
    ["x"],
  );
  assert.deepEqual(
    formulas("\\(x\\) 和 \\[x^2\\]").map((t) => t.display),
    [false, true],
  );
  assert.equal(formulas("$$a\n+b$$")[0].display, true);
});
