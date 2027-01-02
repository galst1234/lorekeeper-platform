import { Link } from "@tanstack/react-router";
import L from "leaflet";
import { Map as MapIcon, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ImageOverlay, MapContainer } from "react-leaflet";
import type { MapDetailResponse } from "@/api/generated";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, getErrorMessage } from "@/lib/utils";
import { type ImageDimensions, pinToLatLng } from "./common/coordinates";
import { MapInteractions } from "./common/map-interactions";
import { MapPinMarker } from "./common/map-pin-marker";
import { PinEditor } from "./common/pin-editor";
import { usePinMutations } from "./common/use-pin-mutations";
import "leaflet/dist/leaflet.css";
import "./common/map.css";

interface MapViewerProps {
  map: MapDetailResponse;
  campaignSlug: string;
  isEditing: boolean;
  readOnly?: boolean;
  heightClassName?: string;
}

function MapImage({ map, campaignSlug, isEditing, imageUrl, heightClassName }: MapViewerProps & { imageUrl: string }) {
  const [dimensions, setDimensions] = useState<ImageDimensions | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const { path, createPin, updatePin } = usePinMutations(campaignSlug, map.slug);

  useEffect(() => {
    if (!isEditing && selectedPinId !== null) setSelectedPinId(null);
  }, [isEditing, selectedPinId]);

  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      if (image.naturalWidth && image.naturalHeight) {
        setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
      } else {
        setImageFailed(true);
      }
    };
    image.onerror = () => setImageFailed(true);
    image.src = imageUrl;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [imageUrl]);

  const selectedPin = isEditing ? map.pins.find((pin) => pin.id === selectedPinId) : undefined;
  const error = createPin.error ?? updatePin.error;
  if (!dimensions) {
    return (
      <p
        role={imageFailed ? "alert" : "status"}
        className={cn("flex items-center justify-center text-muted-foreground", heightClassName)}
      >
        {imageFailed ? "Could not load the map image. Refresh to try again." : "Loading map image…"}
      </p>
    );
  }

  return (
    <>
      {error && (
        <p role="alert" className="p-3 text-sm text-destructive">
          {getErrorMessage(error, "Could not save pin. Please try again.")}
        </p>
      )}
      <div className="relative w-full">
        <MapContainer
          crs={L.CRS.Simple}
          bounds={[
            [0, 0],
            [dimensions.height, dimensions.width],
          ]}
          minZoom={-20}
          maxZoom={20}
          zoomSnap={0}
          maxBounds={L.latLngBounds([0, 0], [dimensions.height, dimensions.width]).pad(0.25)}
          maxBoundsViscosity={1}
          closePopupOnClick={false}
          scrollWheelZoom
          dragging
          attributionControl={false}
          className={cn("campaign-map relative z-0 w-full rounded-lg", heightClassName)}
          aria-label={map.name}
        >
          <ImageOverlay
            url={imageUrl}
            bounds={[
              [0, 0],
              [dimensions.height, dimensions.width],
            ]}
            alt={map.name}
          />
          <MapInteractions
            dimensions={dimensions}
            isEditing={isEditing && !createPin.isPending}
            hasSelection={Boolean(selectedPin)}
            onDeselect={() => setSelectedPinId(null)}
            onCreate={(position) => {
              createPin.mutate({ path, body: position }, { onSuccess: (pin) => setSelectedPinId(pin.id) });
            }}
          />
          {map.pins.map((pin) => (
            <MapPinMarker
              key={pin.id}
              pin={pin}
              dimensions={dimensions}
              campaignSlug={campaignSlug}
              isEditing={isEditing}
              isDraggable={isEditing && !updatePin.isPending}
              isSelected={selectedPin?.id === pin.id}
              onSelect={() => setSelectedPinId(pin.id)}
              onMove={(movedPin, position, marker) => {
                marker.setLatLng(pinToLatLng(position, dimensions));
                updatePin.mutate(
                  { path: { ...path, pin_id: movedPin.id }, body: position },
                  {
                    onError: () => marker.setLatLng(pinToLatLng(movedPin, dimensions)),
                  }
                );
              }}
            />
          ))}
        </MapContainer>
        {selectedPin && (
          <Card className="absolute inset-x-3 bottom-3 z-10 flex max-h-[calc(100%_-_1.5rem)] flex-col overflow-hidden shadow-lg md:inset-x-auto md:top-3 md:right-3 md:bottom-auto md:w-80">
            <CardHeader className="flex-row items-center justify-between space-y-0 p-4">
              <CardTitle className="text-lg">Edit pin</CardTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label="Close editor"
                onClick={() => setSelectedPinId(null)}
              >
                <X className="size-4" />
              </Button>
            </CardHeader>
            <CardContent className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">
              <PinEditor
                key={selectedPin.id}
                pin={selectedPin}
                campaignSlug={campaignSlug}
                mapSlug={map.slug}
                onSave={() => setSelectedPinId((current) => (current === selectedPin.id ? null : current))}
                onDelete={() => setSelectedPinId((current) => (current === selectedPin.id ? null : current))}
              />
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}

export function MapViewer({
  map,
  campaignSlug,
  isEditing,
  readOnly = false,
  heightClassName = "h-[70vh] min-h-80",
}: MapViewerProps) {
  return (
    <div className="w-full">
      {map.image_url ? (
        <MapImage
          key={`${map.id}-${map.image_url}`}
          map={map}
          campaignSlug={campaignSlug}
          isEditing={isEditing}
          imageUrl={map.image_url}
          heightClassName={heightClassName}
        />
      ) : (
        <div className="flex min-h-80 flex-col items-center justify-center gap-4 rounded-lg border border-dashed bg-muted p-8 text-center">
          <MapIcon className="h-12 w-12 text-muted-foreground" />
          <p className="text-muted-foreground">
            {readOnly ? "No map image yet." : "No map image yet. Upload an image from the edit page."}
          </p>
          {!readOnly && (
            <Button variant="outline" asChild>
              <Link to="/campaigns/$slug/maps/$mapSlug/edit" params={{ slug: campaignSlug, mapSlug: map.slug }}>
                Edit Map
              </Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
