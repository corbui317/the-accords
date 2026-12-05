import type { Page } from '@playwright/test';

// A real tap on the Map: finds where a Province's marker is on screen, scrolls it into view
// (inside the Map and on the page), and clicks that point with the mouse.
export async function tapProvince(page: Page, id: string) {
  const point = await page.evaluate((province) => {
    const path = document.querySelector<SVGPathElement>(`path[data-province="${province}"]`);
    if (!path?.ownerSVGElement) throw new Error(`No Province ${province}`);
    const svg = path.ownerSVGElement;
    const scroller = svg.parentElement as HTMLElement;
    const locate = () => {
      const p = svg.createSVGPoint();
      p.x = Number(path.dataset.tapX);
      p.y = Number(path.dataset.tapY);
      const q = p.matrixTransform(svg.getScreenCTM() as DOMMatrix);
      return { x: q.x, y: q.y };
    };
    let at = locate();
    const box = scroller.getBoundingClientRect();
    scroller.scrollBy(at.x - (box.left + box.width / 2), at.y - (box.top + box.height / 2));
    at = locate();
    if (at.y < 0 || at.y > window.innerHeight) {
      window.scrollBy(0, at.y - window.innerHeight / 2);
      at = locate();
    }
    return at;
  }, id);
  await page.mouse.click(point.x, point.y);
}
