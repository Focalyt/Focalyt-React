import React, { useState } from 'react';
import moment from 'moment';
import { resolveMediaUrl } from '../../../utils/resolveMediaUrl';
import { buildJobApplyTarget, usePublicApply } from '../../../Component/PublicApplyModal/PublicApplyModal';
import LazyJobDetailsModal from './LazyJobDetailsModal';
import OptimizedImage from './OptimizedImage';

const THUMB_FALLBACK = '/Assets/public_assets/images/newjoblisting/course_img.jpg';
const CARD_THUMB_W = 640;
const CARD_THUMB_H = 360;

function formatInr(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return '';
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function formatJobSalary(job) {
  if (!job) return 'N/A';
  if (job.isFixed) {
    const amount = formatInr(job.amount);
    return amount || 'N/A';
  }
  const min = formatInr(job.min);
  const max = formatInr(job.max);
  if (min && max) return `${min} – ${max}`;
  if (min || max) return min || max;
  return 'N/A';
}

export function formatJobExperience(job) {
  if ((job.experience === 0 && job.experienceMonths === 0) || (job.experience === 0 && !job.experienceMonths)) {
    return 'Fresher';
  }
  const parts = [];
  if (job.experience > 0) parts.push(`${job.experience} ${job.experience === 1 ? 'Year' : 'Years'}`);
  if (job.experienceMonths > 0) parts.push(`${job.experienceMonths} ${job.experienceMonths === 1 ? 'Month' : 'Months'}`);
  return parts.join(' ') || 'N/A';
}

export function resolveJobVideoUrl(bucketUrl, job) {
  if (!job?.jobVideo) return '';
  const v = String(job.jobVideo);
  if (v.startsWith('http://') || v.startsWith('https://')) return v;
  return resolveMediaUrl(bucketUrl, job.jobVideo) || v;
}

export function JobCard({ job, thumbUrl, bucketUrl, onPlayVideo, onShare, onLearnMore, onRequestCallback, callbackLabel = 'Call' }) {
  const { openApply } = usePublicApply();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const loc = job?.city ? `(${job.city.name}, ${job.state?.name || 'NA'})` : 'NA';
  const lastDate = job?.validity
    ? moment(job.validity).utcOffset('+05:30').format('DD MMM YYYY')
    : 'NA';
  const videoUrl = resolveJobVideoUrl(bucketUrl, job);
  const expLabel = formatJobExperience(job);
  const salaryLabel = formatJobSalary(job);
  const thumb = thumbUrl || THUMB_FALLBACK;
  const thumbImg = (
    <OptimizedImage
      src={thumb}
      alt={job.title || 'Job'}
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
    <div className="course-card">
      <div className="course-thumb">
        {videoUrl ? (
          <button
            type="button"
            className="course-thumb-media"
            data-bs-toggle="modal"
            data-bs-target="#videoModal"
            onClick={() => onPlayVideo(videoUrl)}
            aria-label={`Play video for ${job.title || 'job'}`}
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
        <div className="verified-badge-container">
          <span className="wave-ring wave-1" />
          <span className="wave-ring wave-2" />
          <span className="wave-ring wave-3" />
          <OptimizedImage
            src="/Assets/public_assets/images/verified.png"
            alt=""
            className="verified-badge"
            width={28}
            height={28}
            loading="lazy"
            decoding="async"
            preferWebp
          />
        </div>
      </div>

      <div className="job-card-body">
        {job.displayCompanyName ? (
          <div className="job-card-title" title={job.displayCompanyName}>
            {job.displayCompanyName}
          </div>
        ) : null}
        <div className="job-card-company" title={job.title || 'Job'}>
          ({job.title || 'Job'})
        </div>

        <div className="job-card-details">
          <div className="job-detail-cell job-detail-cell--wide">
            <OptimizedImage src="/Assets/public_assets/images/purple/reg_fee.png" alt="" className="job-detail-icon" width={18} height={18} loading="lazy" decoding="async" preferWebp={false} />
            <span title={`Salary ${salaryLabel}`}>Salary {salaryLabel}</span>
          </div>
          <div className="job-detail-cell">
            <OptimizedImage src="/Assets/public_assets/images/newjoblisting/qualification.png" alt="" className="job-detail-icon" width={18} height={18} loading="lazy" decoding="async" preferWebp />
            <span title={job._qualification?.name || 'N/A'}>{job._qualification?.name || 'N/A'}</span>
          </div>
          <div className="job-detail-cell">
            <OptimizedImage src="/Assets/public_assets/images/newjoblisting/fresher.png" alt="" className="job-detail-icon" width={18} height={18} loading="lazy" decoding="async" preferWebp={false} />
            <span title={expLabel}>{expLabel}</span>
          </div>
          <div className="job-detail-cell">
            <OptimizedImage src="/Assets/public_assets/images/icons/location-pin.png" alt="" className="job-detail-icon" width={18} height={18} loading="lazy" decoding="async" preferWebp={false} />
            <span title={loc}>{loc}</span>
          </div>
          <div className="job-detail-cell">
            <OptimizedImage src="/Assets/public_assets/images/newjoblisting/onsite.png" alt="" className="job-detail-icon" width={18} height={18} loading="lazy" decoding="async" preferWebp />
            <span title={job.work || 'N/A'}>{job.work || 'N/A'}</span>
          </div>
        </div>

        <div className="job-card-deadline">
          <span className="job-card-deadline__label">Last Date for apply</span>
          <span className="job-card-deadline__date">{lastDate}</span>
        </div>

        <div className="course-action-btns">
          <button
            type="button"
            className="btn cta-callnow btn-bg-color shr--width"
            onClick={() => openApply(buildJobApplyTarget(job, bucketUrl))}
          >
            Apply Now
          </button>
          <button
            type="button"
            className="btn cta-callnow shr--width"
            onClick={() => onShare(job._id, job.title || job.name, job.jobVideoThumbnail)}
          >
            Share
          </button>
          {onRequestCallback ? (
            <button
              type="button"
              className="btn cta-callnow course-callback-btn"
              data-bs-toggle="modal"
              data-bs-target="#callbackModal"
              onClick={() => onRequestCallback(job)}
            >
              {callbackLabel}
            </button>
          ) : null}
        </div>
      </div>

      <div className="course_card_footer">
        <button
          type="button"
          className="course-learn-more"
          onClick={() => (onLearnMore ? onLearnMore(job) : setDetailsOpen(true))}
        >
          <span className="learnn">Learn More</span>
          <OptimizedImage src="/Assets/public_assets/images/link.png" alt="" className="course-learn-more__icon" width={16} height={16} loading="lazy" decoding="async" preferWebp={false} />
        </button>
      </div>
      {detailsOpen ? (
        <LazyJobDetailsModal
          jobId={job._id}
          previewJob={job}
          bucketUrl={bucketUrl}
          onClose={() => setDetailsOpen(false)}
        />
      ) : null}
    </div>
  );
}

export default JobCard;
