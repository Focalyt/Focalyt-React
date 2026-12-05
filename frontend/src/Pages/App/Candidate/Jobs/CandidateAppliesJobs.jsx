import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { FileUp, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CandidateDialog } from '../../../../Component/Layouts/App/Candidates/CandidatePortalViews';
import { useCandidateView } from '../../../../Component/Layouts/App/Candidates/CandidateViewContext';
import { resolveMediaUrl } from '../../../../utils/resolveMediaUrl';
import { EmptyState, SkeletonLoader } from '../Partials/CandidateExplore';
import { JobCard } from './JobCard';

const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;
const bucketUrl = process.env.REACT_APP_MIPIE_BUCKET_URL;

function documentPreviewUrl(fileUrl) {
  const local = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
  const backend = String(backendUrl || 'http://localhost:8080').replace(/\/$/, '');
  return resolveMediaUrl(local ? backend + '/api/upload' : bucketUrl, fileUrl);
}

function requiredDocuments(application) {
  const required = Array.isArray(application.vacancy?.docsRequired) ? application.vacancy.docsRequired : [];
  const saved = Array.isArray(application.documents) ? application.documents : [];

  return required.filter(doc => doc && doc.status !== false && (doc.Name || doc.name)).map(doc => {
    const name = doc.Name || doc.name;
    const match = saved.find(item => (
      (doc._id && String(item?.key) === String(doc._id)) ||
      String(item?.name || '').trim().toLowerCase() === name.trim().toLowerCase()
    ));
    return { id: doc._id || name, name, mandatory: doc.mandatory, fileUrl: match?.fileUrl };
  });
}

function AppliedJobCard({ application, onPlayVideo }) {
  const { vacancy, _company, qualifications, city, state, industry } = application;
  const job = { ...vacancy, _company, qualifications, city, state, industry };
  const documents = requiredDocuments(application);

  return (
    <JobCard job={job} bucketUrl={bucketUrl} onPlayVideo={onPlayVideo} applied
      applicationActions={
        <>
          {documents.length > 0 && (
            <Link className="candidate-listing-btn candidate-listing-btn-fill" to={'/candidate/jobDocs/' + vacancy._id}>
              <FileUp size={16} aria-hidden="true" />Upload Documents
            </Link>
          )}
          {vacancy.isContact === true && vacancy.phoneNumberof && (
            <a className="candidate-listing-btn candidate-listing-btn-outline" href={'tel:' + vacancy.phoneNumberof}>
              <Phone size={16} aria-hidden="true" />Call
            </a>
          )}
        </>
      }>
      {documents.length > 0 && (
        <details className="candidate-job-document-summary">
          <summary>Documents Required <span>{documents.filter(doc => doc.fileUrl).length}/{documents.length} uploaded</span></summary>
          <ul>
            {documents.map(doc => (
              <li key={doc.id}>
                <span>{doc.name}{doc.mandatory && <span aria-label="required"> *</span>}</span>
                <span>
                  {doc.fileUrl ? 'Uploaded' : 'Pending'}
                  {doc.fileUrl && <a href={documentPreviewUrl(doc.fileUrl)} target="_blank" rel="noreferrer">Preview</a>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </JobCard>
  );
}

function AppliedJobs() {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ page: 0, jobs: [], totalPages: 1 });
  const [video, setVideo] = useState('');
  const [videoError, setVideoError] = useState(false);
  const { refreshVersion } = useCandidateView();
  const { jobs, totalPages, error } = result;

  useEffect(() => {
    const controller = new AbortController();
    axios.get(backendUrl + '/candidate/appliedJobs', {
      params: { page },
      headers: { 'x-auth': localStorage.getItem('token') },
      signal: controller.signal,
    }).then(({ data }) => {
      if (!Array.isArray(data?.jobs)) throw new Error('Applied jobs unavailable');
      if (!controller.signal.aborted) {
        setResult({ page, jobs: data.jobs.filter(job => job.vacancy?._id), totalPages: data.totalPages || 1 });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ page, jobs: [], totalPages: 1, error: true });
    });
    return () => controller.abort();
  }, [page, refreshVersion]);

  function playVideo(url) {
    setVideoError(false);
    setVideo(resolveMediaUrl(bucketUrl, url));
  }

  const firstPage = totalPages > 4 && page > 1 ? page - 1 : 1;
  const lastPage = totalPages > 4 && page > 1 ? Math.min(totalPages, page + 1) : Math.min(totalPages, 4);
  const visiblePages = Array.from({ length: lastPage - firstPage + 1 }, (_, index) => firstPage + index);

  return (
    <>
      <section className="candidate-job-list" aria-label="Applied Jobs">
        {result.page !== page ? <SkeletonLoader label="Loading applied jobs" /> :
          error ? <EmptyState title="Applied jobs are temporarily unavailable" /> :
            jobs.length === 0 ? <EmptyState title="No applied jobs" /> : (
              <div className="candidate-listing-grid">
                {jobs.map(application => (
                  <AppliedJobCard key={application._id || application.vacancy._id} application={application} onPlayVideo={playVideo} />
                ))}
              </div>
            )}
        {totalPages > 1 && (
          <nav aria-label="Applied jobs pages">
            <ul className="pagination justify-content-end flex-wrap mt-3">
              {firstPage > 1 && <li className="page-item"><button type="button" className="page-link" onClick={() => setPage(1)}>First</button></li>}
              {visiblePages.map(number => (
                <li key={number} className={'page-item' + (number === page ? ' active' : '')}>
                  <button type="button" className="page-link" aria-current={number === page ? 'page' : undefined}
                    onClick={() => setPage(number)}>{number}</button>
                </li>
              ))}
              {totalPages > lastPage && (
                <>
                  <li className="page-item"><button type="button" className="page-link" aria-label="More pages" onClick={() => setPage(lastPage + 1)}>…</button></li>
                  <li className="page-item"><button type="button" className="page-link" onClick={() => setPage(totalPages)}>Last</button></li>
                </>
              )}
            </ul>
          </nav>
        )}
      </section>
      <CandidateDialog open={Boolean(video)} title="Job video" onClose={() => setVideo('')}>
        {video && !videoError && <video src={video} className="candidate-job-video" controls autoPlay playsInline onError={() => setVideoError(true)} />}
        {video && videoError && <p role="alert">This video could not be played.</p>}
      </CandidateDialog>
    </>
  );
}

export default AppliedJobs;
