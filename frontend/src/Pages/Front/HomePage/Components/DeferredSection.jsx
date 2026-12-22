import React, { useEffect, useRef, useState } from 'react';

/**
 * Mounts children once near/in viewport (or when force is true).
 * Outer wrapper keeps layout space to limit CLS; section ids should live on a parent.
 * Optional onVisible fires once when the section becomes active (for deferred data loads).
 */
export default function DeferredSection({
  children,
  force = false,
  rootMargin = '280px 0px',
  minHeight = 320,
  className,
  onVisible,
}) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(Boolean(force));
  const onVisibleRef = useRef(onVisible);
  const notifiedRef = useRef(false);

  useEffect(() => {
    onVisibleRef.current = onVisible;
  }, [onVisible]);

  useEffect(() => {
    if (force) setVisible(true);
  }, [force]);

  useEffect(() => {
    if (visible) return undefined;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin, threshold: 0.01 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible, rootMargin]);

  useEffect(() => {
    if (!visible || notifiedRef.current) return;
    notifiedRef.current = true;
    if (typeof onVisibleRef.current === 'function') {
      onVisibleRef.current();
    }
  }, [visible]);

  return (
    <div
      ref={ref}
      className={className}
      style={visible ? undefined : { minHeight }}
      aria-busy={!visible}
    >
      {visible ? children : null}
    </div>
  );
}
