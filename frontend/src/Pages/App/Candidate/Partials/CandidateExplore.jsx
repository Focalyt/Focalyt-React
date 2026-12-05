import React, { useState } from 'react';
import { GraduationCap, Play } from 'lucide-react';

export function ListingMedia({ src, fallback, alt = '', className = '', icon: Icon = GraduationCap }) {
  const [failed, setFailed] = useState([]);
  const fallbackUrls = Array.isArray(fallback) ? fallback : [fallback];
  const source = [src, ...fallbackUrls].find(url => url && !failed.includes(url));

  if (!source) {
    return <span className={`candidate-media-placeholder ${className}`} role={alt ? 'img' : undefined} aria-label={alt || undefined}>
      <Icon size={32} aria-hidden="true" />
    </span>;
  }

  return <img className={className} src={source} alt={alt} onError={() => setFailed(previous => [...previous, source])} />;
}

export function ListingCover({ title, badge, image, fallback, icon: Icon = GraduationCap, onPlay, modalTarget, playImage, verified }) {
  const artwork = <ListingMedia src={image} fallback={fallback} icon={Icon} />;
  return (
    <div className="candidate-listing-thumb">
      {onPlay ? (
        <button type="button" className="candidate-listing-thumb-media"
          data-bs-toggle={modalTarget ? 'modal' : undefined} data-bs-target={modalTarget}
          onClick={onPlay} aria-label={'Play video for ' + title}>
          {artwork}
          {playImage ? <img className="candidate-listing-play candidate-listing-play-image" src={playImage} alt="" />
            : <Play className="candidate-listing-play" aria-hidden="true" />}
        </button>
      ) : artwork}
      <span className="candidate-listing-badge"><Icon size={19} aria-hidden="true" />{badge}</span>
      {verified && <img className="candidate-listing-verified" src="/Assets/public_assets/images/verified.png" alt="Verified listing" />}
    </div>
  );
}

export function SearchAndFilters({ label, value, onChange, children }) {
  return (
    <div className="candidate-explore-filters">
      <label>{label}
        <input type="search" value={value} onChange={event => onChange(event.target.value)} />
      </label>
      {children}
    </div>
  );
}

export function EmptyState({ title, children }) {
  return <div className="candidate-explore-empty" role="status"><h2>{title}</h2>{children && <p>{children}</p>}</div>;
}

export function SkeletonLoader({ label = 'Loading results' }) {
  return (
    <div className="candidate-explore-grid" role="status" aria-label={label}>
      {[0, 1, 2].map(index => <div key={index} className="candidate-explore-card candidate-skeleton" aria-hidden="true" />)}
    </div>
  );
}
