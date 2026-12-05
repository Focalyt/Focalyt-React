import { useEffect, useState } from 'react';
import axios from 'axios';
import { clubCmsApi } from '../../../../services/club/clubCmsApi';

const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL || '';

function requestDashboardData(path, token, signal) {
  return axios.get(backendUrl + '/candidate/' + path, {
    headers: { 'x-auth': token },
    signal,
  }).then(response => response.data);
}

export function useCandidateDashboardData(refreshVersion, showAllJobs) {
  const [data, setData] = useState({});
  const [firstJobPage, setFirstJobPage] = useState();
  const [additionalJobs, setAdditionalJobs] = useState(null);
  const extra = additionalJobs?.source === firstJobPage ? additionalJobs : null;
  const nextPage = (extra?.page ?? 1) + 1;
  const hasMoreJobs = nextPage <= firstJobPage?.totalPages;

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    const controller = new AbortController();
    const request = path => requestDashboardData(path, token, controller.signal);
    const display = (key, promise) => {
      const update = (rows) => {
        if (!controller.signal.aborted) {
          setData(previous => ({ ...previous, [key]: Array.isArray(rows) ? rows : null }));
        }
      };
      promise.then(update, () => update(null));
    };

    display('enrolled', request('enrolledCourses').then(payload => payload.data?.courses));
    display('courses', request('searchcourses').then(payload => payload.courses));
    const updateFirstJobPage = payload => {
      if (!controller.signal.aborted) {
        setFirstJobPage(Array.isArray(payload?.jobs) ? { jobs: payload.jobs, totalPages: payload.totalPages } : null);
      }
    };
    request('searchjob?page=1').then(updateFirstJobPage, () => updateFirstJobPage(null));
    display('events', request('event').then(payload => payload.events));
    display('clubs', clubCmsApi.bootstrap().then(payload => payload.status ? payload.clubs : null));
    return () => controller.abort();
  }, [refreshVersion]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token || !showAllJobs || !hasMoreJobs || extra?.error) return;
    const controller = new AbortController();
    const previous = { source: firstJobPage, page: nextPage - 1, rows: extra?.rows || [] };

    requestDashboardData('searchjob?page=' + nextPage, token, controller.signal).then(payload => {
      if (!Array.isArray(payload?.jobs)) throw new Error('Jobs unavailable');
      if (!controller.signal.aborted) {
        setAdditionalJobs({ ...previous, page: nextPage, rows: previous.rows.concat(payload.jobs) });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setAdditionalJobs({ ...previous, error: true });
    });
    return () => controller.abort();
  }, [showAllJobs, hasMoreJobs, extra, firstJobPage, nextPage]);

  const jobs = firstJobPage && extra?.rows.length
    ? [...new Map(firstJobPage.jobs.concat(extra.rows).filter(job => job?._id).map(job => [job._id, job])).values()]
    : firstJobPage?.jobs ?? firstJobPage;
  return {
    ...data, jobs, hasMoreJobs, jobsError: extra?.error,
    retryMoreJobs: () => setAdditionalJobs(previous => ({ ...previous, error: false })),
  };
}
