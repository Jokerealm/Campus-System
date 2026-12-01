// Word imports can store each run of one subscript or superscript as a separate group.
// Keep the inner groups so adjacent TeX commands and letters stay distinct.
export function normalizeImportedMath(source: string) {
  return source
    .replace(/([_^])\{([^{}]*)\}((?:\1\{[^{}]*\})+)/g, (_all, script: string, first: string, rest: string) =>
      script + "{{" + first + "}" + rest.split(script + "{").join("{") + "}")
    .replace(/(\d)%/g, "$1\\%");
}
