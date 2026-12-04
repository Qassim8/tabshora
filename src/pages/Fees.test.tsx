import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import Fees from "./Fees";

describe("Fees page", () => {
  it("shows the finance title", () => {
    render(
      <MemoryRouter>
        <Fees />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("heading", { name: "المالية" }),
    ).toBeInTheDocument();
  });
});
