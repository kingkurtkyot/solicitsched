import { describe, expect, it } from "vitest";
import {
  paginateMeasuredCards,
  type MeasuredCard,
} from "@/lib/exportPagination";

describe("Export Pagination Engine", () => {
  it("packs cards without splitting when they fit within usable height", () => {
    const cards: MeasuredCard[] = [
      { recordId: "c1", totalHeightPx: 400, headerHeightPx: 60, sections: [] },
      { recordId: "c2", totalHeightPx: 400, headerHeightPx: 60, sections: [] },
      { recordId: "c3", totalHeightPx: 400, headerHeightPx: 60, sections: [] },
    ];

    // Usable height = 900, gutter = 14 -> c1 (400) + gutter (14) + c2 (400) = 814 <= 900; c3 goes to page 2
    const pages = paginateMeasuredCards(cards, 900, 14, false);
    expect(pages).toHaveLength(2);
    expect(pages[0].items.map((i) => i.recordId)).toEqual(["c1", "c2"]);
    expect(pages[1].items.map((i) => i.recordId)).toEqual(["c3"]);
    expect(pages[0].items.every((i) => !i.continued)).toBe(true);
  });

  it("splits an oversized card strictly at section boundaries with continued flag", () => {
    const tallCard: MeasuredCard = {
      recordId: "tall1",
      totalHeightPx: 1400,
      headerHeightPx: 80,
      sections: [
        { id: "summary", heightPx: 300 },
        { id: "schedule_location", heightPx: 300 },
        { id: "agenda", heightPx: 450 },
        { id: "notes", heightPx: 350 },
      ],
    };

    const pages = paginateMeasuredCards([tallCard], 850, 14, false);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages[0].items[0].continued).toBe(false);
    expect(pages[0].items[0].sectionIds).toEqual(["summary", "schedule_location"]);
    expect(pages[1].items[0].continued).toBe(true);
    expect(pages[1].items[0].sectionIds).toEqual(["agenda"]);
    expect(pages[2].items[0].continued).toBe(true);
    expect(pages[2].items[0].sectionIds).toEqual(["notes"]);
  });

  it("respects onePerPage mode and scales cleanly for 50 records", () => {
    const cards: MeasuredCard[] = Array.from({ length: 50 }, (_, idx) => ({
      recordId: `rec-${idx + 1}`,
      totalHeightPx: 260,
      headerHeightPx: 50,
      sections: [{ id: "summary", heightPx: 100 }],
    }));

    const packed = paginateMeasuredCards(cards, 900, 14, false);
    const allIds = packed.flatMap((p) => p.items.map((i) => i.recordId));
    expect(allIds).toHaveLength(50);
    expect(new Set(allIds).size).toBe(50);

    const perPage = paginateMeasuredCards(cards, 900, 14, true);
    expect(perPage).toHaveLength(50);
  });
});
