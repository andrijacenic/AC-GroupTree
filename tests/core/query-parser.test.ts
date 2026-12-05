import { describe, expect, it } from "vitest";
import {
  getFreeText,
  isEmptyQuery,
  parseQuery,
  querySummary,
  tokenize,
} from "@/core/query-parser";

describe("query tokenization", () => {
  it("keeps quoted phrases together", () => {
    expect(tokenize('foo "read later" bar')).toEqual([
      "foo",
      '"read later"',
      "bar",
    ]);
  });

  it("handles an unterminated quote", () => {
    expect(tokenize('foo "read later')).toEqual(["foo", '"read later']);
  });
});

describe("parseQuery", () => {
  it("parses tags, groups, sites, flags, and free text", () => {
    const parsed = parseQuery(
      '"read later" @work tag:urgent group:"Research" site:example.com is:pinned',
    );
    expect(parsed.text).toEqual(["read later"]);
    expect(parsed.tags).toEqual(["work", "urgent"]);
    expect(parsed.groups).toEqual(["research"]);
    expect(parsed.sites).toEqual(["example.com"]);
    expect(parsed.flags).toEqual(["pinned"]);
    expect(parsed.types).toEqual([]);
  });

  it("parses exclusions", () => {
    const parsed = parseQuery("firefox -@done -site:old.test -is:group -cooking");
    expect(parsed.text).toEqual(["firefox"]);
    expect(parsed.exclude.tags).toEqual(["done"]);
    expect(parsed.exclude.sites).toEqual(["old.test"]);
    expect(parsed.exclude.types).toEqual(["group"]);
    expect(parsed.exclude.text).toEqual(["cooking"]);
  });

  it("parses @tag shorthand", () => {
    const parsed = parseQuery("@work -@done tag:urgent");
    expect(parsed.tags).toEqual(["work", "urgent"]);
    expect(parsed.exclude.tags).toEqual(["done"]);
  });

  it("does not treat # as a tag prefix", () => {
    const parsed = parseQuery("#work");
    expect(parsed.tags).toEqual([]);
    expect(parsed.text).toEqual(["#work"]);
  });

  it("parses type filters", () => {
    const parsed = parseQuery("is:tab is:group");
    expect(parsed.types).toEqual(["tab", "group"]);
    expect(isEmptyQuery(parsed)).toBe(false);
  });

  it("treats unknown is: values as text", () => {
    const parsed = parseQuery("is:weird");
    expect(parsed.flags).toEqual([]);
    expect(parsed.text).toEqual(["is:weird"]);
  });

  it("recognizes an empty query", () => {
    const parsed = parseQuery("   ");
    expect(isEmptyQuery(parsed)).toBe(true);
    expect(getFreeText(parsed)).toBe("");
  });

  it("summarizes a query", () => {
    const parsed = parseQuery("firefox @read site:mozilla.org is:pinned");
    expect(querySummary(parsed)).toBe(
      "firefox @read site:mozilla.org is:pinned",
    );
  });
});
