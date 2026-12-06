import { template } from "@/shared/solid-web";

describe("solid template helper", () => {
  it("parses HTML templates and returns independent clones", () => {
    const make = template('<div class="x"><span>hi</span></div>');
    const first = make() as HTMLDivElement;
    const second = make() as HTMLDivElement;

    expect(first).not.toBe(second);
    expect(first).toBeInstanceOf(HTMLDivElement);
    expect(first.querySelector("span")?.textContent).toBe("hi");
  });

  it("returns the SVG child for compiler-wrapped SVG templates", () => {
    const make = template('<svg><path d="M0 0"></path></svg>', false, true);
    const node = make() as SVGPathElement;

    expect(node.tagName.toLowerCase()).toBe("path");
    expect(node.namespaceURI).toBe("http://www.w3.org/2000/svg");
  });

  it("imports templates when the compiler marks a custom element", () => {
    const make = template("<div></div>", true);

    expect(make()).toBeInstanceOf(HTMLDivElement);
  });
});
