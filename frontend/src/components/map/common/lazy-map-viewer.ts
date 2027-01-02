import { lazy } from "react";

export const LazyMapViewer = lazy(() => import("../map-viewer").then((module) => ({ default: module.MapViewer })));
