import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { CategoryCover } from "./CategoryCover";

describe("foto do círculo da categoria", () => {
  it("foto escolhida pelo lojista aparece na hora, sem a escolha automática", () => {
    const { container } = render(
      <CategoryCover
        chosen="https://x/escolhida.jpg"
        sources={["https://x/outra.jpg"]}
        fallback={<i />}
      />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://x/escolhida.jpg");
  });
});
