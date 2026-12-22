import { describe, expect, it } from "vitest";
import { visitPlace } from "./visitPlace";

const place = (h: Record<string, string>) => visitPlace(new Headers(h));

describe("visitPlace", () => {
  it("cidade e UF no Brasil, só Exterior fora, nada sem cabeçalho", () => {
    expect(
      place({
        "x-vercel-ip-country": "BR",
        "x-vercel-ip-country-region": "SP",
        "x-vercel-ip-city": "S%C3%A3o%20Paulo",
      }),
    ).toEqual({ city: "São Paulo", region: "SP" });
    expect(place({ "x-vercel-ip-country": "PT", "x-vercel-ip-city": "Lisboa" })).toEqual({
      city: null,
      region: "Exterior",
    });
    expect(place({})).toEqual({ city: null, region: null });
    expect(
      place({
        "x-vercel-ip-country": "BR",
        "x-vercel-ip-country-region": "CE",
        "x-vercel-ip-city": "%E0%A4%A",
      }),
    ).toEqual({ city: null, region: "CE" });
  });
});
