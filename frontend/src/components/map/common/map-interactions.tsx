import L from "leaflet";
import { useEffect, useRef } from "react";
import { useMapEvents } from "react-leaflet";
import { type ImageDimensions, latLngToPin } from "./coordinates";
import { createMapClickHandlers } from "./map-click-handlers";
import { getMaximumMapZoom } from "./map-zoom";

export function MapInteractions({
  dimensions,
  isEditing,
  hasSelection,
  onDeselect,
  onCreate,
}: {
  dimensions: ImageDimensions;
  isEditing: boolean;
  hasSelection: boolean;
  onDeselect: () => void;
  onCreate: (position: { x: number; y: number }) => void;
}) {
  const consumedClick = useRef(false);
  const map = useMapEvents(
    createMapClickHandlers(
      {
        isEditing,
        hasSelection,
        onDeselect,
        onCreate: (position) => onCreate(latLngToPin(position, dimensions)),
        closePopup: () => {
          let closed = false;
          map.eachLayer((layer) => {
            if (layer instanceof L.Popup && layer.isOpen()) {
              map.closePopup(layer);
              closed = true;
            }
          });
          return closed;
        },
      },
      consumedClick
    )
  );

  useEffect(() => {
    const bounds = L.latLngBounds([0, 0], [dimensions.height, dimensions.width]);
    const updateSize = (initial: boolean) => {
      if (!map.getContainer().clientWidth || !map.getContainer().clientHeight) return;
      map.invalidateSize();
      map.setMinZoom(Number.NEGATIVE_INFINITY);
      map.setMaxZoom(Number.POSITIVE_INFINITY);
      const fitZoom = map.getBoundsZoom(bounds);
      map.setMinZoom(fitZoom);
      map.setMaxZoom(getMaximumMapZoom(fitZoom));
      if (initial) map.fitBounds(bounds, { animate: false });
    };
    updateSize(true);
    const observer = new ResizeObserver(() => updateSize(false));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, dimensions]);

  return null;
}
