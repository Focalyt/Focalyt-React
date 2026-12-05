import React from 'react';
import { CandidateBottomNavigation } from '../CandidatePortalNavigation';

function CandidateFooter() {
  return (
    <>
      <footer className="candidate-footer">© {new Date().getFullYear()} Focalyt. All rights reserved.</footer>
      <CandidateBottomNavigation />
    </>
  );
}

export default CandidateFooter;
