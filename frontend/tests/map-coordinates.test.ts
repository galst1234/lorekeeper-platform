import assert from "node:assert/strict";
import test from "node:test";
import { latLngToPin, pinToLatLng } from "../src/components/map/common/coordinates.ts";

const dimensions = { width: 2000, height: 1000 };

test("map coordinates use a top-left origin with independent image dimensions", () => {
  assert.deepEqual(pinToLatLng({ x: 0, y: 0 }, dimensions), [1000, 0]);
  assert.deepEqual(pinToLatLng({ x: 1, y: 1 }, dimensions), [0, 2000]);
  assert.deepEqual(pinToLatLng({ x: 0.25, y: 0.75 }, dimensions), [250, 500]);
});

test("pin positions round-trip between normalized and map coordinates", () => {
  for (const pin of [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
    { x: 0.25, y: 0.75 },
  ]) {
    const [latitude, longitude] = pinToLatLng(pin, dimensions);
    assert.deepEqual(latLngToPin({ lat: latitude, lng: longitude }, dimensions), pin);
  }
});

test("positions outside the image clamp to its edges before saving", () => {
  assert.deepEqual(latLngToPin({ lat: -100, lng: 2500 }, dimensions), { x: 1, y: 1 });
  assert.deepEqual(latLngToPin({ lat: 1500, lng: -100 }, dimensions), { x: 0, y: 0 });
});
