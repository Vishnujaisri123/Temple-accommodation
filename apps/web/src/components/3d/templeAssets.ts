export const getAssetUrl = (relativePath: string): string => {
  const base = import.meta.env.BASE_URL || '/';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
  return `${cleanBase}${cleanPath}`;
};

export const TEMPLE_MODEL_PATH = getAssetUrl('models/temple.glb');
export const SWAMY_MODEL_PATH = getAssetUrl('models/swamy.glb');
export const FALLBACK_HERO_IMAGE = getAssetUrl('hero-bg.jpg');
