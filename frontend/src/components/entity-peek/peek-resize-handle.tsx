import { useState } from "react";
import { clampPeekWidth, DEFAULT_PEEK_WIDTH } from "@/lib/entity-peek-width";
import { cn } from "@/lib/utils";

const KEYBOARD_STEP = 32;

interface PeekResizeHandleProps {
  width: number;
  onResize: (width: number) => void;
}

export function PeekResizeHandle({ width, onResize }: PeekResizeHandleProps) {
  const [dragging, setDragging] = useState(false);

  function resizeTo(nextWidth: number) {
    onResize(clampPeekWidth(nextWidth, window.innerWidth));
  }

  return (
    <button
      type="button"
      aria-label="Resize drawer"
      title="Drag to resize, double-click to reset"
      className={cn(
        "absolute inset-y-0 left-0 hidden w-2 -translate-x-1/2 cursor-col-resize touch-none transition-colors hover:bg-primary/40 focus-visible:bg-primary/40 focus-visible:outline-none sm:block",
        dragging && "bg-primary/40"
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => {
        if (dragging) resizeTo(window.innerWidth - event.clientX);
      }}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={() => resizeTo(DEFAULT_PEEK_WIDTH)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        resizeTo(width + (event.key === "ArrowLeft" ? KEYBOARD_STEP : -KEYBOARD_STEP));
      }}
    />
  );
}
