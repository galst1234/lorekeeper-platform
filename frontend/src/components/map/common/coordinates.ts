import type { LatLng, LatLngTuple } from "leaflet";

export interface ImageDimensions {
  width: number;
  height: number;
}

export function pinToLatLng(pin: { x: number; y: number }, dimensions: ImageDimensions): LatLngTuple {
  return [(1 - pin.y) * dimensions.height, pin.x * dimensions.width];
}

export function latLngToPin(position: Pick<LatLng, "lat" | "lng">, dimensions: ImageDimensions) {
  return {
    x: Math.max(0, Math.min(1, position.lng / dimensions.width)),
    y: Math.max(0, Math.min(1, 1 - position.lat / dimensions.height)),
  };
}
