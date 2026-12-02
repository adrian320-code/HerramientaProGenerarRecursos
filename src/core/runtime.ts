import type { Object3D } from "three";

export type RenderTarget = "web" | "mobile";

export function getRecommendedPixelRatio(
  target: RenderTarget,
  devicePixelRatio?: number
): number {
  const maximum = target === "mobile" ? 1.5 : 2;
  const currentRatio = devicePixelRatio ?? globalThis.devicePixelRatio ?? 1;
  if (!Number.isFinite(currentRatio) || currentRatio <= 0) return 1;
  return Math.min(currentRatio, maximum);
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * dt);
}

interface Disposable {
  dispose(): void;
}

function isDisposable(value: unknown): value is Disposable {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "dispose") === "function";
  } catch {
    return false;
  }
}

function disposeSafely(resource: Disposable): void {
  try {
    resource.dispose();
  } catch {
    // Continue releasing the remaining GPU resources.
  }
}

function disposeMaterialTextures(material: object): void {
  const visited = new Set<object>();
  const visit = (value: unknown): void => {
    if (typeof value !== "object" || value === null || visited.has(value)) return;
    visited.add(value);

    try {
      if (Reflect.get(value, "isTexture") === true && isDisposable(value)) {
        disposeSafely(value);
        return;
      }
    } catch {
      return;
    }

    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }

    let keys: string[];
    try {
      keys = Object.keys(value);
    } catch {
      return;
    }

    for (const key of keys) {
      try {
        visit(Reflect.get(value, key));
      } catch {
        continue;
      }
    }
  };

  visit(material);
}

export function disposeSceneResources(root: Object3D): void {
  try {
    root.traverse((object) => {
      let geometry: unknown;
      let materialValue: unknown;
      try {
        geometry = Reflect.get(object, "geometry");
        materialValue = Reflect.get(object, "material");
      } catch {
        return;
      }

      if (isDisposable(geometry)) disposeSafely(geometry);
      if (!materialValue) return;
      const materials: unknown[] = Array.isArray(materialValue) ? materialValue : [materialValue];
      for (const material of materials) {
        if (!isDisposable(material)) continue;
        disposeMaterialTextures(material);
        disposeSafely(material);
      }
    });
  } catch {
    // Disposal is best-effort so an unexpected node cannot block the rest of the teardown.
  }
}
