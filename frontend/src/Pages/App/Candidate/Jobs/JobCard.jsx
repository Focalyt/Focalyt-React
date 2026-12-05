import React from 'react';
import { Link } from 'react-router-dom';
import { BriefcaseBusiness, Building2, Check, Clock, Eye, GraduationCap, IndianRupee, MapPin, Send, Share2 } from 'lucide-react';
import { ListingCover } from '../Partials/CandidateExplore';
import { resolveMediaUrl } from '../../../../utils/resolveMediaUrl';

const defaultJobThumbnail = '/Assets/public_assets/images/newjoblisting/course_img.jpg';
const jobPlayImage = '/Assets/public_assets/images/newjoblisting/play.svg';
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const itemName = item => typeof item === 'string' ? item : item?.name;
const first = item => Array.isArray(item) ? item[0] : item;
const formatDate = value => value && Number.isFinite(new Date(value).getTime()) ? date.format(new Date(value)) : '';
const formatMoney = value => value !== '' && value != null && Number.isFinite(Number(value)) ? money.format(Number(value)) : '';

export function JobCard({ job, bucketUrl, onPlayVideo, onShare, applied = false, applicationActions, children }) {
  const company = first(job._company);
  const companyName = job.displayCompanyName || itemName(company) || 'Company';
  const logo = resolveMediaUrl(bucketUrl, company?.logo);
  const location = [itemName(first(job.city)), itemName(first(job.state))].filter(Boolean).join(', ');
  const salary = job.isFixed ? formatMoney(job.amount) : [formatMoney(job.min), formatMoney(job.max)].filter(Boolean).join(' – ');
  const years = Number(job.experience) || 0;
  const months = Number(job.experienceMonths) || 0;
  const experience = [years ? `${years} yr` : '', months ? `${months} mo` : ''].filter(Boolean).join(' ') || 'Fresher';
  const qualifications = (Array.isArray(job.qualifications) ? job.qualifications : [job.qualifications]).map(itemName).filter(Boolean);
  const skills = (Array.isArray(job._techSkills) ? job._techSkills : [job._techSkills]).map(itemName)
    .filter(name => name && !/^[a-f\d]{24}$/i.test(name));
  const industry = itemName(first(job.industry));
  const title = job.title || 'Job opening';
  const thumbnail = resolveMediaUrl(bucketUrl, job.jobVideoThumbnail);
  const thumbnailFallbacks = [resolveMediaUrl(bucketUrl, job.thumbnail), logo, defaultJobThumbnail];
  const video = job.jobVideo?.trim();
  const employment = job.jobType || job.work;
  const posted = formatDate(job.createdAt);
  const deadline = formatDate(job.validity);
  const fields = [
    [MapPin, 'Location', location],
    [IndianRupee, 'Salary', salary],
    [Clock, 'Experience', experience],
    [GraduationCap, 'Qualification', qualifications.join(', ') || itemName(first(job._qualification))],
  ];
  const path = '/candidate/job/' + job._id;

  return (
    <article className="candidate-listing-card candidate-job-card">
      <ListingCover title={title} badge={job.courseType === 'coursejob' ? 'Course + Jobs' : 'Jobs'}
        image={thumbnail} fallback={thumbnailFallbacks} icon={BriefcaseBusiness} verified={job.verified}
        playImage={jobPlayImage} onPlay={video ? () => onPlayVideo(video) : undefined} />

      <div className="candidate-listing-body">
        <div>
          <h2 className="candidate-listing-title">{title}</h2>
          <p className="candidate-listing-sector">
            <span className="candidate-explore-logo candidate-job-company-logo" aria-hidden="true">
              {logo && <img src={logo} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true; }} />}
              <Building2 size={16} />
            </span>
            {companyName}
          </p>
        </div>

        {(employment || applied) && <div className="candidate-listing-card-tags">
          {employment && <span className="candidate-listing-mode"><BriefcaseBusiness size={16} aria-hidden="true" />{employment}</span>}
          {applied && <span className="candidate-listing-price candidate-listing-price--free"><Check size={16} aria-hidden="true" />Applied</span>}
        </div>}

        <dl className="candidate-listing-meta">
          {fields.map(([Icon, label, value]) => (
            <div key={label}>
              <Icon size={21} aria-hidden="true" />
              <dt>{label}</dt>
              <dd>{value || 'Not specified'}</dd>
            </div>
          ))}
        </dl>

        {industry && <p className="candidate-listing-deadline"><strong>Industry</strong> {industry}</p>}
        {skills.length > 0 && <p className="candidate-listing-deadline"><strong>Skills</strong> {skills.join(', ')}</p>}
        {(posted || deadline) && (
          <div className="candidate-job-dates">
            {posted && <span>Posted {posted}</span>}
            {deadline && <span>Apply by {deadline}</span>}
          </div>
        )}

        {children}

        <div className={`candidate-listing-actions${applied ? ' candidate-job-application-actions' : ''}`}>
          <Link className="candidate-listing-btn candidate-listing-btn-outline" to={path}><Eye size={16} aria-hidden="true" />View Detail</Link>
          {applied ? applicationActions : <Link className="candidate-listing-btn candidate-listing-btn-fill" to={path + '?apply=1'}><Send size={16} aria-hidden="true" />Apply</Link>}
          {onShare && <button className="candidate-listing-btn candidate-listing-btn-outline" type="button" onClick={() => onShare(job._id, job.title, companyName)}>
            <Share2 size={16} aria-hidden="true" />Share
          </button>}
        </div>
      </div>
    </article>
  );
}
