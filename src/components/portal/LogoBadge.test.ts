import { describe, expect, it } from "vitest";
import { backdropFor, logoBrightness } from "./LogoBadge";

const px = (...rgba: number[][]) => new Uint8ClampedArray(rgba.flat());

describe("moldura do logo", () => {
  it("logo escuro ganha fundo claro; logo branco ganha fundo escuro", () => {
    expect(backdropFor(logoBrightness(px([60, 40, 30, 255], [0, 0, 0, 0])))).toBe("light");
    expect(backdropFor(logoBrightness(px([255, 255, 255, 255], [0, 0, 0, 0])))).toBe("dark");
  });
  it("só pixels transparentes ou sem leitura: fundo claro", () => {
    expect(logoBrightness(px([255, 255, 255, 0]))).toBeNull();
    expect(backdropFor(null)).toBe("light");
  });
});
