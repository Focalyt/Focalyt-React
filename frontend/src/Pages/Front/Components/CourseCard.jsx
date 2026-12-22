import React, { useState } from 'react';
import moment from 'moment';
import { resolveMediaUrl } from '../../../utils/resolveMediaUrl';
import { buildCourseApplyTarget, usePublicApply } from '../../../Component/PublicApplyModal/PublicApplyModal';
import LazyCourseDetailsModal from './LazyCourseDetailsModal';
import OptimizedImage from './OptimizedImage';

const THUMB_FALLBACK = '/Assets/public_assets/images/newjoblisting/course_img.jpg';
const CARD_THUMB_W = 640;
const CARD_THUMB_H = 360;

export function CourseCard({ course, bucketUrl, onPlayVideo, onShare, onRequestCallback, onLearnMore, callbackLabel = 'Call' }) {
  const { openApply } = usePublicApply();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const thumb = resolveMediaUrl(bucketUrl, course?.thumbnail) || THUMB_FALLBACK;
  const videoUrl =
    course?.videos?.[0] ? resolveMediaUrl(bucketUrl, course.videos[0]) : '';
  const loc = course?.city ? `${course.city}, ${course.state}` : 'NA';
  const lastDate = course?.lastDateForApply
    ? moment(course.lastDateForApply).utcOffset('+05:30').format('MMM DD, YYYY')
    : 'NA';
  const sectorLabel = Array.isArray(course?.sectorNames)
    ? course.sectorNames.join(', ')
    : '';

  const thumbImg = (
    <OptimizedImage
      src={thumb}
      alt={course?.name ?? 'Course'}
      width={CARD_THUMB_W}
      height={CARD_THUMB_H}
      sizes="(max-width: 768px) 90vw, 320px"
      loading="lazy"
      decoding="async"
      fallbackSrc={THUMB_FALLBACK}
      preferWebp={thumb.startsWith('/Assets/')}
    />
  );

  return (
    <div className="course-card">
      <div className="course-thumb">
        {videoUrl ? (
          <button
            type="button"
            className="course-thumb-media"
            data-bs-toggle="modal"
            data-bs-target="#videoModal"
            onClick={() => onPlayVideo(videoUrl)}
            aria-label={`Play video for ${course?.name ?? 'course'}`}
          >
            {thumbImg}
            <OptimizedImage
              src="/Assets/public_assets/images/newjoblisting/play.svg"
              alt=""
              className="course-thumb-play"
              width={52}
              height={52}
              loading="lazy"
              decoding="async"
              preferWebp={false}
            />
          </button>
        ) : (
          thumbImg
        )}
        {course?.courseFeeType ? (
          <div className={`course-fee course-fee--${course.courseFeeType.toLowerCase()}`}>
            {course.courseFeeType}
          </div>
        ) : null}
      </div>

      <div className="course-body">
        <div className="course-title" title={course?.name}>
          {course?.name ?? 'Course'}
        </div>
        {sectorLabel ? (
          <div className="course-sector" title={sectorLabel}>
            {sectorLabel}
          </div>
        ) : null}

        <div className="course-meta">
          <div className="m">
            <strong>Eligibility</strong>
            <span title={course?.qualification || 'N/A'}>{course?.qualification || 'N/A'}</span>
          </div>
          <div className="m">
            <strong>Duration</strong>
            <span>{course?.duration || 'N/A'}</span>
          </div>
          <div className="m">
            <strong>Location</strong>
            <span title={loc}>{loc}</span>
          </div>
          <div className="m">
            <strong>Mode</strong>
            <span>{course?.trainingMode || 'N/A'}</span>
          </div>
          <div className="m m--wide">
            <strong>Last Date to Apply</strong>
            <span>{lastDate}</span>
          </div>
        </div>

        <div className="course-action-btns">
          <button
            type="button"
            className="btn cta-callnow btn-bg-color shr--width"
            onClick={() => openApply(buildCourseApplyTarget(course, bucketUrl))}
          >
            Apply Now
          </button>
          <button
            type="button"
            className="btn cta-callnow shr--width"
            onClick={() => onShare(course)}
          >
            Share
          </button>
          <button
            type="button"
            className="btn cta-callnow course-callback-btn"
            data-bs-toggle="modal"
            data-bs-target="#callbackModal"
            onClick={() => onRequestCallback(course)}
          >
            {callbackLabel}
          </button>
        </div>
      </div>

      <div className="course_card_footer">
        <button
          type="button"
          className="course-learn-more"
          onClick={() => (onLearnMore ? onLearnMore(course) : setDetailsOpen(true))}
        >
          <span className="learnn">Learn More</span>
          <OptimizedImage
            src="/Assets/public_assets/images/link.png"
            alt=""
            className="course-learn-more__icon"
            width={16}
            height={16}
            loading="lazy"
            decoding="async"
            preferWebp={false}
          />
        </button>
      </div>
      {detailsOpen ? (
        <LazyCourseDetailsModal
          courseId={course._id}
          previewCourse={course}
          bucketUrl={bucketUrl}
          onClose={() => setDetailsOpen(false)}
        />
      ) : null}
    </div>
  );
}

export default CourseCard;
