import { type CSSProperties, type RefObject, useEffect, useState } from "react";

/** Scrolls a single-line container with the mouse wheel and fades the edges that have hidden content. */
export function useHorizontalScrollFade(containerRef: RefObject<HTMLElement | null>, itemCount: number): CSSProperties {
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    function updateFade() {
      if (!container) return;
      setCanScrollLeft(itemCount > 0 && container.scrollLeft > 1);
      setCanScrollRight(itemCount > 0 && container.scrollLeft < container.scrollWidth - container.clientWidth - 1);
    }
    updateFade();
    container.addEventListener("scroll", updateFade, { passive: true });
    return () => container.removeEventListener("scroll", updateFade);
  }, [containerRef, itemCount]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    function handleWheel(event: WheelEvent) {
      if (event.deltaY === 0 || !container) return;
      const maxScrollLeft = container.scrollWidth - container.clientWidth;
      const nextScrollLeft = container.scrollLeft + event.deltaY;
      if (maxScrollLeft <= 0 || nextScrollLeft < 0 || nextScrollLeft > maxScrollLeft) return;
      event.preventDefault();
      container.scrollLeft = nextScrollLeft;
    }
    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  }, [containerRef]);

  const maskImage = `linear-gradient(to right, ${canScrollLeft ? "transparent" : "black"} 0, black 12px, black calc(100% - 12px), ${canScrollRight ? "transparent" : "black"} 100%)`;
  return { maskImage, WebkitMaskImage: maskImage };
}
