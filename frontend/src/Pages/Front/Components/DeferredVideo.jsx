import React from 'react';

/**
 * Modal / on-demand video: never preloads bytes until a source is provided.
 * Clears network use when src is empty.
 */
export default function DeferredVideo({
  src = '',
  poster,
  className,
  id,
  controls = true,
  preload = 'none',
  children,
}) {
  if (!src) {
    return (
      <video
        id={id}
        className={className}
        controls={controls}
        preload="none"
        poster={poster || undefined}
        playsInline
      >
        {children}
      </video>
    );
  }

  return (
    <video
      key={src}
      id={id}
      className={className}
      controls={controls}
      preload={preload}
      poster={poster || undefined}
      playsInline
    >
      <source src={src} type="video/mp4" />
      {children || 'Your browser does not support the video tag.'}
    </video>
  );
}
