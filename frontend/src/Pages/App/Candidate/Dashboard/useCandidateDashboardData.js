import { useEffect, useState } from 'react';
import axios from 'axios';
import { clubCmsApi } from '../../../../services/club/clubCmsApi';

const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL || '';

export function useCandidateDashboardData() {
  const [data, setData] = useState({});

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    const controller = new AbortController();
    const request = (path) => axios.get(backendUrl + '/candidate/' + path, {
      headers: { 'x-auth': token },
      signal: controller.signal,
    }).then(response => response.data);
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
    display('jobs', request('searchjob?page=1').then(payload => payload.jobs));
    display('events', request('event').then(payload => payload.events));
    display('clubs', clubCmsApi.bootstrap().then(payload => payload.status ? payload.clubs : null));
    return () => controller.abort();
  }, []);

  return data;
}
