import "@tanstack/history";

declare module "@tanstack/history" {
  interface HistoryState {
    imageUploadFailed?: boolean;
    peekDepth?: number;
  }
}
