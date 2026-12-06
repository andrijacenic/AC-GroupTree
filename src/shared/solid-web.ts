import { untrack } from "solid-js";

// Re-export the DOM renderer so compiled JSX can keep importing every helper
// from this module.
export * from "solid-js/web";

type TemplateFn = (() => Node) & { cloneNode: () => Node };

/**
 * Solid's default template helper assigns compiler-generated markup through
 * `template.innerHTML`. addons.mozilla.org flags that as an unsafe dynamic
 * assignment even though every template is a compile-time constant.
 *
 * Parse the same markup with DOMParser instead, preserving the runtime's
 * HTML, SVG, import-node, and cloning behavior.
 */
export function template(
  html: string,
  isImportNode?: boolean,
  isSVG?: boolean,
  isMathML?: boolean,
): TemplateFn {
  let node: Node | undefined;

  const create = (): Node => {
    const doc = new DOMParser().parseFromString(
      `<template>${html}</template>`,
      "text/html",
    );
    const template = doc.querySelector("template");
    const first = template?.content.firstChild;
    if (!first) {
      throw new Error("Unable to parse a Solid template");
    }
    // isSVG templates are wrapped in a synthetic <svg> root by the compiler,
    // so the requested node is its first child. MathML templates start with
    // the MathML root itself.
    return isSVG ? (first.firstChild ?? first) : first;
  };

  const clone = isImportNode
    ? () => untrack(() => document.importNode(node ?? (node = create()), true))
    : () => (node ?? (node = create())).cloneNode(true);

  return Object.assign(clone, { cloneNode: clone });
}
