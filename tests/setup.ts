import "@testing-library/jest-dom/vitest";
import { cleanup } from "@solidjs/testing-library";
import { afterEach } from "vitest";

// happy-dom inserts form proxies into the parent instead of the form instance,
// so the built-in nextSibling getter cannot find itself in the parent's children.
const nextSiblingDescriptor = Object.getOwnPropertyDescriptor(
  Node.prototype,
  "nextSibling",
);
if (nextSiblingDescriptor?.get) {
  Object.defineProperty(Node.prototype, "nextSibling", {
    configurable: true,
    enumerable: nextSiblingDescriptor.enumerable,
    get(this: Node) {
      const parent = this.parentNode;
      if (!parent) return null;
      const children = Array.from(parent.childNodes);
      let node: Node = this;
      if (!children.some((child) => child === node)) {
        const proxySymbol = Object.getOwnPropertySymbols(node).find(
          (symbol) => symbol.description === "proxy",
        );
        const proxy = proxySymbol ? Reflect.get(node, proxySymbol) : null;
        if (proxy instanceof Node) node = proxy;
      }
      const index = children.findIndex((child) => child === node);
      return index > -1 && index + 1 < children.length
        ? children[index + 1]
        : null;
    },
  });
}

afterEach(() => {
  cleanup();
});
