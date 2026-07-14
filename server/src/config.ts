import path from "node:path";

/** Container defaults per architecture.md §10; dev overrides via server/.env. */
export function contentPacksPath(): string {
  return path.resolve(process.env.CONTENT_PACKS_PATH ?? "/content-packs");
}

export function dataPath(): string {
  return path.resolve(process.env.DATA_PATH ?? "/data");
}
