import L from "leaflet";
import { useMemo, useRef } from "react";
import { Marker, Popup } from "react-leaflet";
import type { MapPinResponse } from "@/api/generated";
import { EntityPeekLink } from "@/components/entity-peek/common/entity-peek-link";
import { cn } from "@/lib/utils";
import { type ImageDimensions, latLngToPin, pinToLatLng } from "./coordinates";
import { pinForeground } from "./pin-color";
import { escapeSvgAttribute, pinIconSvg } from "./pin-icon-svg";
import { type PinIconData, usePinIcon } from "./pin-icons";

const createPinIcon = (isSelected: boolean, color: string | null, data: PinIconData | null) => {
  const width = isSelected ? 35 : 28;
  const height = isSelected ? 45 : 36;
  const outlineWidth = isSelected ? 3 : 1.5;
  const shape = "M14 34S3 22 3 14a11 11 0 0 1 22 0c0 8-11 20-11 20Z";
  const glyph = data ? pinIconSvg(data) : '<circle cx="14" cy="14" r="3.5" fill="currentColor"/>';
  return L.divIcon({
    html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 36" aria-hidden="true" style="color:${escapeSvgAttribute(pinForeground(color))}"><path d="${shape}" fill="${escapeSvgAttribute(color ?? "var(--primary)")}" stroke="var(--background)" stroke-width="${outlineWidth + 2}" stroke-linejoin="round"/><path d="${shape}" fill="${escapeSvgAttribute(color ?? "var(--primary)")}" stroke="var(--foreground)" stroke-width="${outlineWidth}" stroke-linejoin="round"/>${glyph}</svg>`,
    className: cn("map-pin-icon", isSelected && "map-pin-icon-selected"),
    iconSize: [width, height],
    iconAnchor: [width / 2, (height * 34) / 36],
    popupAnchor: [0, (-height * 32) / 36],
  });
};

export function MapPinMarker({
  pin,
  dimensions,
  campaignSlug,
  isEditing,
  isDraggable,
  isSelected,
  onSelect,
  onMove,
}: {
  pin: MapPinResponse;
  dimensions: ImageDimensions;
  campaignSlug: string;
  isEditing: boolean;
  isDraggable: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onMove: (pin: MapPinResponse, position: { x: number; y: number }, marker: L.Marker) => void;
}) {
  const marker = useRef<L.Marker>(null);
  const iconData = usePinIcon(pin.icon);
  const icon = useMemo(() => createPinIcon(isSelected, pin.color, iconData), [isSelected, pin.color, iconData]);
  const position = useMemo(() => pinToLatLng({ x: pin.x, y: pin.y }, dimensions), [pin.x, pin.y, dimensions]);

  return (
    <Marker
      ref={marker}
      position={position}
      icon={icon}
      title={pin.label || pin.location?.name || "Unlabeled pin"}
      draggable={isDraggable}
      bubblingMouseEvents={false}
      eventHandlers={{
        click: () => {
          if (isEditing) onSelect();
        },
        dragstart: () => onSelect(),
        dragend: () => {
          if (marker.current) onMove(pin, latLngToPin(marker.current.getLatLng(), dimensions), marker.current);
        },
      }}
    >
      {!isEditing && (
        <Popup>
          <div className="text-sm">
            {pin.label || !pin.location ? <strong>{pin.label || "Unlabeled pin"}</strong> : null}
            {pin.location && (
              <EntityPeekLink
                entityType="location"
                entitySlug={pin.location.slug}
                campaignSlug={campaignSlug}
                className={cn("block text-primary hover:underline", pin.label ? "mt-1" : "font-bold")}
              >
                {pin.location.name}
              </EntityPeekLink>
            )}
          </div>
        </Popup>
      )}
    </Marker>
  );
}
