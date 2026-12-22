import React, { useMemo, useState } from 'react';
import webpManifest from '../../../assets/webp-manifest.json';

/**
 * Front-facing image helper for Core Web Vitals:
 * - lazy / eager + fetchPriority
 * - decoding="async"
 * - optional width/height (CLS)
 * - WebP <picture> only when a sibling was generated (manifest)
 * - fallback src on error (preserves existing URL contract)
 */
const WEBP_SET = new Set(Array.isArray(webpManifest) ? webpManifest : []);

function toWebpPath(src) {
  if (!src || typeof src !== 'string') return '';
  if (!src.startsWith('/Assets/')) return '';
  if (/\.svg($|\?)/i.test(src) || /\.webp($|\?)/i.test(src) || /\.avif($|\?)/i.test(src)) {
    return '';
  }
  return src.replace(/\.(png|jpe?g|gif)($|\?)/i, '.webp$2');
}

export default function OptimizedImage({
  src,
  alt = '',
  className,
  style,
  width,
  height,
  sizes,
  srcSet,
  loading = 'lazy',
  decoding = 'async',
  fetchPriority,
  fallbackSrc,
  preferWebp = true,
  onClick,
  onError,
  draggable,
  title,
}) {
  const [failed, setFailed] = useState(false);

  const activeSrc = failed && fallbackSrc ? fallbackSrc : src;
  const webpSrc = useMemo(() => {
    if (!preferWebp || failed) return '';
    const candidate = toWebpPath(activeSrc);
    return candidate && WEBP_SET.has(candidate) ? candidate : '';
  }, [preferWebp, failed, activeSrc]);

  const imgProps = {
    src: activeSrc || fallbackSrc || '',
    alt,
    className,
    style,
    width,
    height,
    sizes,
    srcSet,
    loading,
    decoding,
    onClick,
    draggable,
    title,
    onError: (event) => {
      if (!failed && fallbackSrc && activeSrc !== fallbackSrc) {
        setFailed(true);
      }
      if (typeof onError === 'function') onError(event);
    },
  };

  if (fetchPriority) {
    imgProps.fetchPriority = fetchPriority;
  }

  if (webpSrc && webpSrc !== activeSrc) {
    return (
      <picture>
        <source type="image/webp" srcSet={webpSrc} sizes={sizes} />
        <img {...imgProps} alt={alt} />
      </picture>
    );
  }

  return <img {...imgProps} alt={alt} />;
}
