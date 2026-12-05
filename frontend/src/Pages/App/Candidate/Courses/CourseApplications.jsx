import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { CandidateDialog } from '../../../../Component/Layouts/App/Candidates/CandidatePortalViews';
import { useCandidateView } from '../../../../Component/Layouts/App/Candidates/CandidateViewContext';
import { resolveMediaUrl } from '../../../../utils/resolveMediaUrl';
import { EmptyState, SkeletonLoader } from '../Partials/CandidateExplore';
import { CourseCard } from './CourseCard';

const views = {
  applied: { title: 'Applied Courses', path: 'appliedCourses', source: 'appliedCourses' },
  enrolled: { title: 'Enrolled Courses', path: 'enrolledCourses', source: 'enrolledCourses' },
  pending: { title: 'Pending Fees', path: 'pendingFee', source: 'appliedCourses' },
};
const courseTabs = [['Search Courses', 'searchcourses'], ...Object.values(views).map(view => [view.title, view.path])];

function hasPendingFee(application) {
  return application.registrationFee !== 'Paid' &&
    Number(String(application._course?.registrationCharges || '').replace(/,/g, '')) > 0;
}

export function CourseApplications({ variant }) {
  const [result, setResult] = useState({ status: 'loading', courses: [] });
  const [video, setVideo] = useState('');
  const { inDashboard, refreshVersion } = useCandidateView();
  const { title, path, source } = views[variant];
  const paymentRevision = variant === 'pending' ? refreshVersion : undefined;
  const bucketUrl = process.env.REACT_APP_MIPIE_BUCKET_URL;
  const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;

  useEffect(() => {
    const controller = new AbortController();
    const loadPage = async page => {
      const { data } = await axios.get(backendUrl + '/candidate/' + source, {
        headers: { 'x-auth': localStorage.getItem('token') },
        params: { page },
        signal: controller.signal,
      });
      if (data?.status === 'failure' || data?.status === false) throw new Error('Course list unavailable');
      return data;
    };

    const load = async () => {
      try {
        const first = await loadPage(1);
        let courses = first?.data?.courses || first?.courses || [];
        if (variant === 'pending') {
          for (let page = 2; page <= (first?.totalPages || 1) && !controller.signal.aborted; page += 1) {
            const response = await loadPage(page);
            courses = courses.concat(response?.courses || []);
          }
          courses = courses.filter(hasPendingFee);
        }
        if (!controller.signal.aborted) setResult({ status: 'ready', courses });
      } catch {
        if (!controller.signal.aborted) setResult({ status: 'error', courses: [] });
      }
    };

    load();
    return () => controller.abort();
  }, [backendUrl, source, variant, paymentRevision]);

  return (
    <>
      <div className="content-header row d-none d-lg-block">
        <div className="col-12 mb-2">
          <h3 className="content-header-title float-left mb-0">{title}</h3>
          <div className="breadcrumb-wrapper">
            <ol className="breadcrumb">
              <li className="breadcrumb-item"><Link to="/candidate/dashboard">Home</Link></li>
              <li className="breadcrumb-item active">{title}</li>
            </ol>
          </div>
        </div>
      </div>

      {!inDashboard && (
        <nav className="nav nav-tabs justify-content-center d-md-none mb-3" aria-label="Course pages">
          {courseTabs.map(([label, tabPath]) => (
            <Link key={tabPath} className={'nav-link' + (tabPath === path ? ' active' : '')}
              aria-current={tabPath === path ? 'page' : undefined} to={'/candidate/' + tabPath}>{label}</Link>
          ))}
        </nav>
      )}

      <section className="csc-page" aria-label={title}>
        {result.status === 'loading' ? <SkeletonLoader label={'Loading ' + title.toLowerCase()} /> :
          result.status === 'error' ? <EmptyState title={title + ' are temporarily unavailable'} /> :
            result.courses.length === 0 ? <EmptyState title={'No ' + title.toLowerCase()} /> : (
              <div className="candidate-listing-grid">
                {result.courses.map((application, index) => (
                  <CourseCard key={application._id || application._course?._id || index}
                    course={application._course || { name: 'Course unavailable' }} application={application}
                    variant={variant} bucketUrl={bucketUrl}
                    onPlayVideo={url => setVideo(resolveMediaUrl(bucketUrl, url))} />
                ))}
              </div>
            )}
      </section>

      <CandidateDialog open={Boolean(video)} title="Course video" onClose={() => setVideo('')}>
        {video && <video src={video} className="candidate-applied-course-video" controls autoPlay playsInline />}
      </CandidateDialog>
    </>
  );
}
