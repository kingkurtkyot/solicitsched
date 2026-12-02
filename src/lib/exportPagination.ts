export interface PaperDimensions {
  widthPx: number;
  heightPx: number;
  widthPt: number;
  heightPt: number;
  headerHeightPx: number;
  footerHeightPx: number;
  paddingPx: number;
  gutterPx: number;
}

export const PAPER_SPECS: Record<"a4" | "letter", PaperDimensions> = {
  a4: {
    widthPx: 794,
    heightPx: 1123,
    widthPt: 595.28,
    heightPt: 841.89,
    headerHeightPx: 64,
    footerHeightPx: 40,
    paddingPx: 32,
    gutterPx: 14,
  },
  letter: {
    widthPx: 816,
    heightPx: 1056,
    widthPt: 612,
    heightPt: 792,
    headerHeightPx: 64,
    footerHeightPx: 40,
    paddingPx: 32,
    gutterPx: 14,
  },
};

export function getUsableBodyHeight(paper: PaperDimensions): number {
  return (
    paper.heightPx -
    paper.paddingPx * 2 -
    paper.headerHeightPx -
    paper.footerHeightPx
  );
}

export interface MeasuredSection {
  id: string;
  heightPx: number;
}

export interface MeasuredCard {
  recordId: string;
  totalHeightPx: number;
  headerHeightPx: number;
  sections: MeasuredSection[];
}

export interface PageSlotItem {
  recordId: string;
  continued: boolean;
  /** If undefined/null, render all sections of the card; otherwise render only these section IDs. */
  sectionIds: string[] | null;
}

export interface ExportPagePlan {
  pageIndex: number;
  items: PageSlotItem[];
}

/**
 * Pure pagination engine:
 * - Never splits a card across pages unless totalHeightPx > usableHeightPx.
 * - When a single card is taller than usableHeightPx, splits strictly at section boundaries
 *   and marks subsequent slices with `continued: true`.
 * - Accounts for consistent `gutterPx` between cards on the same page.
 */
export function paginateMeasuredCards(
  cards: MeasuredCard[],
  usableHeightPx: number,
  gutterPx: number,
  onePerPage = false
): ExportPagePlan[] {
  if (cards.length === 0) return [];

  const pages: ExportPagePlan[] = [];
  let currentItems: PageSlotItem[] = [];
  let usedHeight = 0;

  const flushPage = () => {
    if (currentItems.length > 0) {
      pages.push({
        pageIndex: pages.length,
        items: currentItems,
      });
      currentItems = [];
      usedHeight = 0;
    }
  };

  for (const card of cards) {
    if (onePerPage && currentItems.length > 0) {
      flushPage();
    }

    if (card.totalHeightPx <= usableHeightPx) {
      const needed =
        currentItems.length === 0
          ? card.totalHeightPx
          : card.totalHeightPx + gutterPx;

      if (usedHeight + needed > usableHeightPx && currentItems.length > 0) {
        flushPage();
      }

      currentItems.push({
        recordId: card.recordId,
        continued: false,
        sectionIds: null,
      });
      usedHeight +=
        currentItems.length === 1 ? card.totalHeightPx : card.totalHeightPx + gutterPx;
      continue;
    }

    // Card is taller than a single page: flush current page so the tall card starts fresh
    if (currentItems.length > 0) {
      flushPage();
    }

    // Split strictly at section boundaries (accounting for card padding 28px + border 2px + gap 10px)
    const CARD_CHROME_PX = 40;
    const SEC_GAP_PX = 10;
    let sliceSections: string[] = [];
    let sliceHeight = card.headerHeightPx + CARD_CHROME_PX;
    let isFirstSlice = true;

    const pushSlice = () => {
      if (sliceSections.length === 0) return;
      pages.push({
        pageIndex: pages.length,
        items: [
          {
            recordId: card.recordId,
            continued: !isFirstSlice,
            sectionIds: sliceSections,
          },
        ],
      });
      isFirstSlice = false;
      sliceSections = [];
      sliceHeight = card.headerHeightPx + CARD_CHROME_PX;
    };

    for (const sec of card.sections) {
      const gap = sliceSections.length > 0 ? SEC_GAP_PX : 0;
      const secCost = sec.heightPx + gap;
      if (sliceSections.length > 0 && sliceHeight + secCost > usableHeightPx) {
        pushSlice();
      }
      const postGap = sliceSections.length > 0 ? SEC_GAP_PX : 0;
      sliceSections.push(sec.id);
      sliceHeight += sec.heightPx + postGap;
    }

    if (sliceSections.length > 0) {
      pushSlice();
    } else {
      // Edge case: no sections, still emit the card header
      pages.push({
        pageIndex: pages.length,
        items: [{ recordId: card.recordId, continued: false, sectionIds: null }],
      });
    }
  }

  flushPage();
  return pages;
}
