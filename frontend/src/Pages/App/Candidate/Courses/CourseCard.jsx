import React from 'react';
import { Link } from 'react-router-dom';
import { Award, CalendarDays, Clock, Eye, GraduationCap, HeartPulse, House, IndianRupee, Layers3, MapPin, Monitor, Receipt, Send, Share2, Upload } from 'lucide-react';
import moment from 'moment';
import { ListingCover } from '../Partials/CandidateExplore';
import { resolveMediaUrl } from '../../../../utils/resolveMediaUrl';

const COURSE_THUMB = '/Assets/public_assets/images/newjoblisting/course_img.svg';
const YOGA_WELLNESS_COVER = '/Assets/course-yoga-wellness.jpg';

function courseSectorLabel(course) {
  const names = (course?.sectors || []).map((sector) => sector?.name).filter(Boolean);
  return names.join(", ");
}

function formatCourseDate(value) {
  if (!value) return '';
  const date = moment(value, [moment.ISO_8601, 'DD MMM YYYY', 'DD-MM-YYYY'], true);
  return date.isValid() ? date.format('DD MMM YYYY') : '';
}

export function CourseCard({ course, application, variant, bucketUrl, onPlayVideo, onShare, videoModalTarget }) {
  const title = course.name || 'Course';
  const thumbnail = resolveMediaUrl(bucketUrl, course.thumbnail);
  const coverFallback = title.trim().toLowerCase() === 'yoga wellness trainer' ? YOGA_WELLNESS_COVER : COURSE_THUMB;
  const video = course.videos?.[0];
  const sector = courseSectorLabel(course);
  const SectorIcon = /^health/i.test(sector) ? HeartPulse : Layers3;
  const enrolled = variant === 'enrolled';
  const pending = variant === 'pending';
  const feeAmount = (enrolled || pending ? course.registrationCharges : '') || course.cutPrice;
  const fee = application && feeAmount
    ? (/^free$/i.test(feeAmount) ? 'Free' : '₹ ' + feeAmount)
    : course.courseFeeType;
  const mode = (course.trainingMode || (enrolled ? application?.batch?.mode : ''))?.trim();
  const ModeIcon = mode?.toLowerCase() === 'offline' ? House : Monitor;
  const deadline = enrolled ? '' : formatCourseDate(course.lastDateForApply);
  const registration = [Receipt, 'Registration status', application?.registrationFee === 'Paid' ? 'Paid' : 'Unpaid'];
  const details = enrolled ? [
    [IndianRupee, 'Course fee', fee || 'Not specified'],
    [CalendarDays, 'Batch', application?.batch?.name || 'Not specified'],
    [MapPin, 'Training centre', application?._center?.name || 'Not specified'],
    registration,
  ] : application ? [
    [IndianRupee, 'Course fee', fee || 'Not specified'],
    [Award, 'Course level', course.courseLevel || 'Not specified'],
    [GraduationCap, 'Course agency', course.certifyingAgency || 'Not specified'],
    registration,
  ] : [
    [GraduationCap, 'Eligibility', course.qualification || 'Not specified'],
    [Clock, 'Duration', course.duration || 'Not specified'],
    [MapPin, 'Location', [course.city, course.state].filter(Boolean).join(', ') || 'Not specified'],
    [CalendarDays, 'Start date', formatCourseDate(course.startDate) || 'Not announced'],
  ];
  const path = (enrolled ? '/candidate/enrolledCourses/' : '/candidate/course/') + course._id;
  return (
    <article className="candidate-listing-card">
      <ListingCover title={title} badge={course.courseType === 'coursejob' ? 'Course + Jobs' : 'Course'}
        image={thumbnail} fallback={coverFallback} onPlay={video && onPlayVideo ? () => onPlayVideo(video) : undefined}
        modalTarget={videoModalTarget} />

      <div className="candidate-listing-body">
        <div className="candidate-listing-card-heading">
          <h2 className="candidate-listing-title">{title}</h2>
          {sector && <p className="candidate-listing-sector"><SectorIcon size={18} aria-hidden="true" />{sector}</p>}
        </div>

        {(mode || (!application && fee)) && (
          <div className="candidate-listing-card-tags">
            {!application && fee && <span className={'candidate-listing-price' + (fee.toLowerCase() === 'free' ? ' candidate-listing-price--free' : '')}>{fee}</span>}
            {mode && <span className="candidate-listing-mode"><ModeIcon size={16} aria-hidden="true" />{mode} course</span>}
          </div>
        )}

        <dl className="candidate-listing-meta">
          {details.map(([Icon, label, value]) => (
            <div key={label}>
              <Icon size={21} aria-hidden="true" />
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        {deadline && <p className="candidate-listing-deadline">Apply by {deadline}</p>}

        {course._id && (
          <div className={'candidate-listing-actions' + (application ? ' candidate-listing-actions--documents' : '')}>
            <Link className={'candidate-listing-btn ' + (pending ? 'candidate-listing-btn-fill' : 'candidate-listing-btn-outline')} to={path}>
              <Eye size={16} aria-hidden="true" />{enrolled ? 'View Course' : pending ? 'Complete Registration' : 'View Detail'}
            </Link>
            {application ? (
              <Link className={'candidate-listing-btn ' + (pending ? 'candidate-listing-btn-outline' : 'candidate-listing-btn-fill')}
                to={'/candidate/reqDocs/' + course._id}>
                <Upload size={16} aria-hidden="true" />Upload Documents
              </Link>
            ) : (
              <>
                <Link className="candidate-listing-btn candidate-listing-btn-fill" to={path + '?apply=1'}>
                  <Send size={16} aria-hidden="true" />Apply
                </Link>
                <button type="button" className="candidate-listing-btn candidate-listing-btn-outline" onClick={() => onShare(course)}>
                  <Share2 size={16} aria-hidden="true" />Share
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
