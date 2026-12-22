import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { SectionListItem } from "@/shared/schemas";
import { SectionStatus } from "./SectionStatus";

const section = (capacity: number | null, activeCount: number) =>
  ({ gradeName: "الصف الأول", name: "أ", capacity, activeCount }) as SectionListItem;

describe("<SectionStatus>", () => {
  it("warns that a full section is full, without blocking", () => {
    render(<SectionStatus section={section(1, 1)} />);
    expect(screen.getByText("الشعبة ممتلئة")).toBeInTheDocument();
  });

  it("shows what is left in a section with room", () => {
    render(<SectionStatus section={section(10, 4)} />);
    expect(screen.queryByText("الشعبة ممتلئة")).not.toBeInTheDocument();
    expect(screen.getByText(/متبقي/)).toBeInTheDocument();
  });
});
