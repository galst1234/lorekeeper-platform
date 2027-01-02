import assert from "node:assert/strict";
import test from "node:test";
import { createMapClickHandlers } from "../src/components/map/common/map-click-handlers.ts";

const position = { lat: 100, lng: 200 };

test("a popup dismissed on preclick consumes the following click", () => {
  let popupOpen = true;
  const created: (typeof position)[] = [];
  const handlers = createMapClickHandlers({
    isEditing: true,
    hasSelection: false,
    closePopup: () => {
      const wasOpen = popupOpen;
      popupOpen = false;
      return wasOpen;
    },
    onDeselect: () => assert.fail("No selection to dismiss"),
    onCreate: (position) => created.push(position),
  });

  handlers.preclick();
  assert.equal(popupOpen, false);
  handlers.click({ latlng: position });
  assert.deepEqual(created, []);

  handlers.preclick();
  handlers.click({ latlng: position });
  assert.deepEqual(created, [position]);
});

test("deselecting a pin consumes the click without creating a pin", () => {
  let deselected = false;
  const handlers = createMapClickHandlers({
    isEditing: true,
    hasSelection: true,
    closePopup: () => false,
    onDeselect: () => {
      deselected = true;
    },
    onCreate: () => assert.fail("Deselecting must not create a pin"),
  });

  handlers.preclick();
  handlers.click({ latlng: position });
  assert.equal(deselected, true);
});

test("view mode never creates pins", () => {
  const handlers = createMapClickHandlers({
    isEditing: false,
    hasSelection: false,
    closePopup: () => false,
    onDeselect: () => assert.fail("No selection to dismiss"),
    onCreate: () => assert.fail("View mode must not create a pin"),
  });

  handlers.preclick();
  handlers.click({ latlng: position });
});

test("a selection update between preclick and click still consumes the click", () => {
  const consumedClick = { current: false };
  const options = {
    isEditing: true,
    hasSelection: true,
    closePopup: () => false,
    onDeselect: () => {},
    onCreate: () => assert.fail("The click must remain consumed after a selection update"),
  };
  createMapClickHandlers(options, consumedClick).preclick();
  createMapClickHandlers({ ...options, hasSelection: false }, consumedClick).click({ latlng: position });
});
