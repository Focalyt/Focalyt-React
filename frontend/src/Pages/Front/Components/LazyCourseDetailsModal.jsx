import React, { lazy, Suspense } from 'react';

const CourseDetailsModal = lazy(() => import('../Courses/CourseDetailsModal'));

export default function LazyCourseDetailsModal(props) {
  return (
    <Suspense fallback={null}>
      <CourseDetailsModal {...props} />
    </Suspense>
  );
}
