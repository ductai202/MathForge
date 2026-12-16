import { describe, expect, it } from "vitest";
import { parseNumeric, shortAnswerMatches } from "../src/index";

describe("parseNumeric", () => {
  it("parses Vietnamese-style numbers", () => {
    expect(parseNumeric("1,5")).toEqual({ num: 3n, den: 2n });
    expect(parseNumeric("−3")).toEqual({ num: -3n, den: 1n });
    expect(parseNumeric("–3")).toEqual({ num: -3n, den: 1n });
    expect(parseNumeric("- 3")).toEqual({ num: -3n, den: 1n });
    expect(parseNumeric("4/6")).toEqual({ num: 2n, den: 3n });
    expect(parseNumeric("−1,5")).toEqual({ num: -3n, den: 2n });
    expect(parseNumeric("1.5")).toEqual({ num: 3n, den: 2n });
  });
  it("rejects non-numeric / invalid input", () => {
    expect(parseNumeric("abc")).toBeNull();
    expect(parseNumeric("1/0")).toBeNull();
    expect(parseNumeric("")).toBeNull();
    expect(parseNumeric("  ")).toBeNull();
    expect(parseNumeric("1.5.2")).toBeNull();
    expect(parseNumeric("--3")).toBeNull();
    expect(parseNumeric("1/2/3")).toBeNull();
    expect(parseNumeric("x=2")).toBeNull();
    expect(parseNumeric("-")).toBeNull();
    expect(parseNumeric("1,")).toBeNull();
  });
  it("accepts leading plus", () => {
    expect(parseNumeric("+3")).toEqual({ num: 3n, den: 1n });
  });
  it("treats inner spaces as ignorable (documented: '1 000' = 1000)", () => {
    expect(parseNumeric("1 000")).toEqual({ num: 1000n, den: 1n });
  });
  it("normalizes zero and signs", () => {
    expect(parseNumeric("0/5")).toEqual({ num: 0n, den: 1n });
    expect(parseNumeric("-0")).toEqual({ num: 0n, den: 1n });
    expect(parseNumeric("1/-2")).toEqual({ num: -1n, den: 2n });
    expect(parseNumeric("-1/-2")).toEqual({ num: 1n, den: 2n });
  });
  it("handles numbers beyond 2^53 exactly", () => {
    expect(parseNumeric("9007199254740993")).toEqual({ num: 9007199254740993n, den: 1n });
    expect(parseNumeric("123456789012345678901234567890/2")).toEqual({ num: 61728394506172839450617283945n, den: 1n });
  });
});

describe("shortAnswerMatches", () => {
  it("matches by value", () => {
    expect(shortAnswerMatches("8/6", "4/3")).toBe(true);
    expect(shortAnswerMatches("−0,5", "-1/2")).toBe(true);
    expect(shortAnswerMatches("2", "3")).toBe(false);
  });
  it("uses accept list", () => {
    expect(shortAnswerMatches("1,33", "4/3", ["1,33"])).toBe(true);
    expect(shortAnswerMatches("1.34", "4/3", ["1,33"])).toBe(false);
    expect(shortAnswerMatches("1.33", "4/3", ["1,33"])).toBe(true);
  });
  it("compares non-numeric text after normalization", () => {
    expect(shortAnswerMatches(" x=2 ", "X=2")).toBe(true);
    expect(shortAnswerMatches("x = 2", "x=2")).toBe(true);
    expect(shortAnswerMatches("x=3", "x=2")).toBe(false);
    expect(shortAnswerMatches("(1;2)", "(1; 2)")).toBe(true);
    expect(shortAnswerMatches("x=2", "x=2", ["y"])).toBe(true);
    expect(shortAnswerMatches("y", "x=2", ["Y"])).toBe(true);
  });
  it("empty response never matches", () => {
    expect(shortAnswerMatches("", "2")).toBe(false);
    expect(shortAnswerMatches("  ", "2")).toBe(false);
  });
  it("numeric response does not match non-numeric answer", () => {
    expect(shortAnswerMatches("2", "x=2")).toBe(false);
  });
});
