import React, { lazy, Suspense } from 'react';

const JobDetailsModal = lazy(() => import('../Jobs/JobDetailsModal'));

export default function LazyJobDetailsModal(props) {
  return (
    <Suspense fallback={null}>
      <JobDetailsModal {...props} />
    </Suspense>
  );
}
