import { useEffect, useState } from "react";

type IconLibrary = typeof import("lucide-react/dynamic");
type IconName = keyof IconLibrary["dynamicIconImports"];
export type PinIconData = Awaited<ReturnType<IconLibrary["dynamicIconImports"][IconName]>>["__iconData"];

let libraryPromise: Promise<IconLibrary> | undefined;
const iconCache = new Map<string, Promise<PinIconData | null>>();

export function loadPinIconLibrary() {
  libraryPromise ??= import("lucide-react/dynamic").catch((error) => {
    libraryPromise = undefined;
    throw error;
  });
  return libraryPromise;
}

export function loadPinIcon(name: string): Promise<PinIconData | null> {
  const cached = iconCache.get(name);
  if (cached) return cached;
  const loading = loadPinIconLibrary()
    .then(async ({ dynamicIconImports }) => {
      if (!Object.hasOwn(dynamicIconImports, name)) return null;
      return (await dynamicIconImports[name as IconName]()).__iconData ?? null;
    })
    .catch(() => {
      iconCache.delete(name);
      return null;
    });
  iconCache.set(name, loading);
  return loading;
}

export function usePinIcon(name: string | null) {
  const [loaded, setLoaded] = useState<{ name: string; data: PinIconData | null } | null>(null);
  useEffect(() => {
    let active = true;
    if (name) {
      loadPinIcon(name).then((data) => {
        if (active) setLoaded({ name, data });
      });
    }
    return () => {
      active = false;
    };
  }, [name]);
  return loaded?.name === name ? loaded.data : null;
}
