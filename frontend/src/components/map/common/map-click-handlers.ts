interface MapClickOptions {
  isEditing: boolean;
  hasSelection: boolean;
  closePopup: () => boolean;
  onDeselect: () => void;
  onCreate: (position: { lat: number; lng: number }) => void;
}

export function createMapClickHandlers(
  { isEditing, hasSelection, closePopup, onDeselect, onCreate }: MapClickOptions,
  consumed = { current: false }
) {
  return {
    preclick: () => {
      consumed.current = closePopup();
      if (hasSelection) {
        consumed.current = true;
        onDeselect();
      }
    },
    click: (event: { latlng: { lat: number; lng: number } }) => {
      if (!consumed.current && isEditing) onCreate(event.latlng);
      consumed.current = false;
    },
  };
}
