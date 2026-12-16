import { describe, expect, it } from "vitest";
import { cleanImages, MAX_IMAGES, speakable } from "./types";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("cleanImages", () => {
  it("keeps only picture data URLs, at most MAX_IMAGES", () => {
    const out = cleanImages([PNG, "https://evil.example/x.png", "data:text/html;base64,PGI+", 5, PNG, PNG, PNG]);
    expect(out).toHaveLength(MAX_IMAGES);
    expect(out.every((s) => s === PNG)).toBe(true);
  });
  it("answers nothing for a non-array", () => {
    expect(cleanImages("x")).toEqual([]);
  });
});

describe("speakable", () => {
  it("drops emoji, markdown and links", () => {
    expect(speakable("✅ **Done** — see https://x.y/z 🎉")).toBe("Done — see link");
  });
  it("drops list dashes", () => {
    expect(speakable("- one\n- two")).toBe("one two");
  });
});
