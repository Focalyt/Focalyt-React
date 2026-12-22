import React from 'react';
import moment from 'moment';
import { resolveMediaUrl } from '../../../utils/resolveMediaUrl';
import OptimizedImage from './OptimizedImage';

const THUMB_FALLBACK = '/Assets/public_assets/images/newjoblisting/course_img.jpg';
const CARD_THUMB_W = 640;
const CARD_THUMB_H = 360;

export function EventCard({ event, bucketUrl, closed, onPlayVideo, onRequestCallback, callbackLabel = 'Call' }) {
  const dateFrom = event?.timing?.from ? moment(event.timing.from).format('DD-MM-YYYY') : 'NA';
  const dateTo = event?.timing?.to ? moment(event.timing.to).format('DD-MM-YYYY') : 'NA';
  const timeFrom = event?.timing?.from ? moment(event.timing.from).format('hh:mm A') : 'NA';
  const timeTo = event?.timing?.to ? moment(event.timing.to).format('hh:mm A') : 'NA';
  const loc = event?.location?.city ? `${event.location.city}, ${event.location.state}` : 'NA';
  const mode = event?.eventMode ?? 'NA';
  const thumb = resolveMediaUrl(bucketUrl, event?.thumbnail) || THUMB_FALLBACK;
  const hasVideo = Boolean(event?.video);
  const thumbImg = (
    <OptimizedImage
      src={thumb}
      alt={event?.name ?? 'Event'}
      width={CARD_THUMB_W}
      height={CARD_THUMB_H}
      sizes="(max-width: 768px) 90vw, 320px"
      loading="lazy"
      decoding="async"
      fallbackSrc={THUMB_FALLBACK}
      preferWebp={String(thumb).startsWith('/Assets/')}
    />
  );

  return (
    <article className="event-card">
      <div className="event-thumb-wrap">
        {hasVideo ? (
          <button
            type="button"
            className="event-thumb"
            data-bs-toggle="modal"
            data-bs-target="#videoModal"
            onClick={() => onPlayVideo(resolveMediaUrl(bucketUrl, event.video))}
            aria-label={`Play video for ${event?.name ?? 'event'}`}
          >
            {thumbImg}
            <span className="event-play">
              <OptimizedImage
                src="/Assets/public_assets/images/newjoblisting/play.svg"
                alt=""
                width={40}
                height={40}
                loading="lazy"
                decoding="async"
                preferWebp={false}
              />
            </span>
          </button>
        ) : (
          <div className="event-thumb event-thumb--static">
            {thumbImg}
          </div>
        )}
        <span className={`event-status ${closed ? 'closed' : 'open'}`}>
          {closed ? 'Registration Closed' : 'Registration Open'}
        </span>
      </div>

      <div className="event-body">
        <div className="event-title" title={event?.eventTitle ?? event?.name}>
          {event?.name ?? 'Event'}
        </div>
        {event?.eventTitle ? (
          <div className="event-subtitle" title={event.eventTitle}>
            {event.eventTitle}
          </div>
        ) : null}

        <div className="event-meta">
          <div className="m">
            <strong>Date</strong>
            <span>
              {dateFrom} → {dateTo}
            </span>
          </div>
          <div className="m">
            <strong>Time</strong>
            <span>
              {timeFrom} → {timeTo}
            </span>
          </div>
          <div className="m">
            <strong>Location</strong>
            <span title={loc}>{loc}</span>
          </div>
          <div className="m">
            <strong>Mode</strong>
            <span>{mode}</span>
          </div>
        </div>

        <div className="event-actions">
          <a
            className={`btn-primary${closed ? ' disabled' : ''}`}
            href="/candidate/login?returnUrl=/candidate/candidateevent"
            onClick={(e) => {
              if (closed) e.preventDefault();
            }}
          >
            Apply Now →
          </a>
          {event?.guidelines ? (
            <a
              className="btn-secondary btn-guidelines"
              href={resolveMediaUrl(bucketUrl, event.guidelines) || event.guidelines}
              target="_blank"
              rel="noopener noreferrer"
              download
              title="Download Guidelines"
            >
              Download
            </a>
          ) : (
            <button
              type="button"
              className="btn-secondary btn-guidelines disabled"
              disabled
              title="Guidelines not available"
            >
              Download
            </button>
          )}
          {onRequestCallback ? (
            <button
              type="button"
              className="btn cta-callnow course-callback-btn"
              data-bs-toggle="modal"
              data-bs-target="#callbackModal"
              onClick={() => onRequestCallback(event)}
            >
              {callbackLabel}
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export default EventCard;
