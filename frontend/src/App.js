
import React, { lazy, Suspense, useEffect } from 'react';
import { HelmetProvider } from 'react-helmet-async';

import Websocket from './utils/websocket'
import { WhatsAppProvider } from './contexts/WhatsAppContext';
import { PublicApplyProvider } from './Component/PublicApplyModal/PublicApplyModal';

import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import "./App.css";


const HomePage = lazy(() => import('./Pages/Front/HomePage/HomePage'));
const About = lazy(() => import('./Pages/Front/About/About'));
const Labs = lazy(() => import('./Pages/Front/Labs/Labs'));
const Result = lazy(() => import('./Pages/Front/Result/Result'));
const Course = lazy(() => import('./Pages/Front/Courses/Course'));
const Jobs = lazy(() => import('./Pages/Front/Jobs/Jobs'));
const JobDetails = lazy(() => import('./Pages/Front/Jobs/JobDetails'));
const Contact = lazy(() => import('./Pages/Front/Contact/Contact'));
const Marketing = lazy(() => import('./Pages/Front/Marketing/Marketing'));
const LandingPage = lazy(() => import('./Pages/Front/Marketing/LandingPage'));
const CourseDetails = lazy(() => import('./Pages/Front/CourseDetails/CourseDetails'));
const EmployersTermsofService = lazy(() => import('./Pages/Front/EmpTerms/EmpTerms'));
const UserAgreement = lazy(() => import('./Pages/Front/UserAgreement/UserAgreement'));
const Community = lazy(() => import('./Pages/Front/Community/Community'));
const SocialImpact = lazy(() => import('./Pages/Front/SocialImpact/SocialImpact'));
const StuLabs = lazy(() => import('./Pages/Front/Labs/StuLabs'));
const Event = lazy(() => import('./Pages/Front/Event/Event'));
const Opportunities = lazy(() => import('./Pages/Front/Opportunities/Opportunities'));
const CompanyPartners = lazy(() => import('./Pages/Front/CompanyPartners/CompanyPartners'));
const CandidateReview = lazy(() => import('./Pages/Front/CandidateReview/CandidateReview'));
const Certificate = lazy(() => import('./Pages/Front/Certificate/certificate'));
const Certificates = lazy(() => import('./Pages/Front/Certificate/certificates'));
const Application = lazy(() => import('./Pages/Front/StudentRegistration/Application'));
const Registration = lazy(() => import('./Pages/Front/StudentRegistration/Registration'));
const LrpLead = lazy(() => import('./Pages/Front/LrpLead/LrpLead'));
const ResumeTest = lazy(() => import('./Pages/Front/Resume/Resume'));


const MyAchievement = lazy(() => import('./Pages/App/Candidate/Earning/MyAchievement'));
const Whatsapp = lazy(() => import('./Pages/App/College/B2B/WhatsApp'));
const CandidateLayout = lazy(() => import('./Component/Layouts/App/Candidates'));
const CandidateProfile = lazy(() => import('./Pages/App/Candidate/Profile/CandidateProfile'));
const Resume = lazy(() => import('./Pages/App/Candidate/Profile/Resume'));
const CandidatesDocuments = lazy(() => import('./Pages/App/Candidate/Documents/CandidateDocumets'));
const SearchCourses = lazy(() => import('./Pages/App/Candidate/Courses/SearchCourses'));
const AppliedCourses = lazy(() => import('./Pages/App/Candidate/Courses/AppliedCourses'));
const CandidatesJobs = lazy(() => import('./Pages/App/Candidate/Jobs/CandidatesJobs'));
const NearbyJobs = lazy(() => import('./Pages/App/Candidate/Jobs/NearByJobs'));
const CandidateAppliedJobs = lazy(() => import('./Pages/App/Candidate/Jobs/CandidateAppliesJobs'));
const SearchCourseDetail = lazy(() => import('./Pages/App/Candidate/Courses/SearchCourseDetail'));
const CandidateWallet = lazy(() => import('./Pages/App/Candidate/Wallet/CandidateWallet'));
const CandidateEarning = lazy(() => import('./Pages/App/Candidate/Earning/CandidateEarning'));
const ReferAndEarn = lazy(() => import('./Pages/App/Candidate/Earning/ReferAndEarn'));
const CoinsPage = lazy(() => import('./Pages/App/Candidate/Earning/CoinsPage'));
const LoanApplicationPage = lazy(() => import('./Pages/App/Candidate/Earning/LoanApplicationPage'));
const WatchVideosPage = lazy(() => import('./Pages/App/Candidate/Video/WatchVideosPage'));
const CandidateShare = lazy(() => import('./Pages/App/Candidate/Share/CandidateShare'));
const CandidateNotification = lazy(() => import('./Pages/App/Candidate/Notification/CandidateNotification'));
const RegisterForInterview = lazy(() => import('./Pages/App/Candidate/Jobs/RegisterForInterview'));
const Shortlisting = lazy(() => import('./Pages/App/Candidate/Jobs/Shortlisting'));
const CandidateLogin = lazy(() => import('./Pages/App/Candidate/Login/CandidateLogin'));
const CandidateViewJobs = lazy(() => import('./Pages/App/Candidate/Jobs/CandidateViewJobs'));
const RequiredDocuments = lazy(() => import('./Pages/App/Candidate/RequiredDocuments/RequiredDocuments'));
const JobRequiredDocuments = lazy(() => import('./Pages/App/Candidate/Jobs/JobRequiredDocuments'));
const PaymentDetails = lazy(() => import('./Pages/App/Candidate/PaymentsDetails/PaymentDetails'));
const CandidatesEvents = lazy(() => import('./Pages/App/Candidate/Events/CandidatesEvents'));
const EnrolledCourses = lazy(() => import('./Pages/App/Candidate/EnrolledCourses/EnrolledCourses'));
const NewEnrolledCourses = lazy(() => import('./Pages/App/Candidate/EnrolledCourses/NewEnrolledCourses'));
const Curriculums = lazy(() => import('./Pages/App/Candidate/EnrolledCourses/Curriculums'));
const Assignments = lazy(() => import('./Pages/App/Candidate/Assignment/Assignment'));
const JobOffer = lazy(() => import('./Pages/App/Candidate/JobOffer/jobOffer'));
const AppliedEvents = lazy(() => import('./Pages/App/Candidate/Events/AppliedEvents'));

const Regitrationsold = lazy(() => import('./Pages/App/College/Course/Registrationsold'));
const CollegeLayout = lazy(() => import('./Component/Layouts/App/College'));
const CollegeLogin = lazy(() => import('./Pages/App/College/Login/CollegeLogin'));
const CollegeRegister = lazy(() => import('./Pages/App/College/Register/CollegeRegister'));
const Dashboard = lazy(() => import('./Pages/App/College/Dashboard/Dashboard'));
const DashboardB2B = lazy(() => import('./Pages/App/College/B2B/DashboardB2B'));
const B2BFollowUp = lazy(() => import('./Pages/App/College/B2B/B2BFollowUp'));
const DashboardPlacements = lazy(() => import('./Pages/App/College/Placements/DashboardPlacements'));
const Placements = lazy(() => import('./Pages/App/College/Placements/Placements'));
const PlacementFollowUp = lazy(() => import('./Pages/App/College/Placements/PlacementFollowUp'));
const StatusPlacements = lazy(() => import('./Pages/App/College/Status/Placements'));
const Profile = lazy(() => import('./Pages/App/College/Profile/Profile'));
const UploadCandidates = lazy(() => import('./Pages/App/College/UploadCandidates/UploadCandidates'));
const UploadTemplates = lazy(() => import('./Pages/App/College/UploadTemplates/UploadTemplates'));
const MyStudents = lazy(() => import('./Pages/App/College/MyStudents/MyStudents'));
const AvailableJobs = lazy(() => import('./Pages/App/College/AvailableJobs/AvailableJobs'));
const AddJob = lazy(() => import('./Pages/App/College/Job/AddJob'));
const ViewJob = lazy(() => import('./Pages/App/College/Job/ViewJob'));
const EditJob = lazy(() => import('./Pages/App/College/Job/EditJob'));
const CandidateManagementPortal = lazy(() => import('./Pages/App/College/CandidateManagementPortal/CandidateManagementPortal'));
const NewTrainingCenters = lazy(() => import('./Pages/App/College/ProjectMangement/NewTrainingCenters'));
const NewTrainingCourses = lazy(() => import('./Pages/App/College/ProjectMangement/NewTrainingCourses'));
const NewTrainingBatches = lazy(() => import('./Pages/App/College/ProjectMangement/NewTrainingBatches'));
const AssignTeam = lazy(() => import('./Pages/App/College/Course/AssignTeam'));
const BatchMonitoring = lazy(() => import('./Pages/App/College/ProjectMangement/BatchMonitoring'));
const AttendanceConfiguration = lazy(() => import('./Pages/App/College/ProjectMangement/AttendanceConfiguration'));
const CandidateManagementPortal_old = lazy(() => import('./Pages/App/College/CandidateManagementPortal/CandidateManagementPortal_copy'));
const AddCoursecopy = lazy(() => import('./Pages/App/College/Course/AddCoursecopy'));
const Registrations = lazy(() => import('./Pages/App/College/Course/Registrations'));
const AdmissionPost = lazy(() => import('./Pages/App/College/Course/AdmissionPost'));
const AccessManagement = lazy(() => import('./Pages/App/College/Settings/AccessManagement'));
const ApprovalManagement = lazy(() => import('./Pages/App/College/ApprovalManagement/ApprovalManagement'));
const Status = lazy(() => import('./Pages/App/College/Status/status'));
const PreVerification = lazy(() => import('./Pages/App/College/PreVerification/PreVerification'));
const AICounsellor = lazy(() => import('./Pages/App/College/AICounsellor/AICounsellor'));
const LeadCompare = lazy(() => import('./Pages/App/College/Lead/Lead'));
const MyFollowup = lazy(() => import('./Pages/App/College/MyFollowupB2C/MyFollowupB2C'));
const MyFollowupB2B = lazy(() => import('./Pages/App/College/MyFollowupB2B/MyFollowupB2B'));
const MyFollowups = lazy(() => import('./Pages/App/College/HR/MyFollowups'));
const AddLeads = lazy(() => import('./Pages/App/College/Course/AddLeads'));
const TypeB2b = lazy(() => import('./Pages/App/College/Settings/TypeOfB2B/TypeB2b'));
const B2BProject = lazy(() => import('./Pages/App/College/Settings/B2BProject/B2BProject'));
const B2BDepartment = lazy(() => import('./Pages/App/College/Settings/B2BDepartment/B2BDepartment'));
const QualificationCourse = lazy(() => import('./Pages/App/College/qualificationSetting/course'));
const QualificationSetting = lazy(() => import('./Pages/App/College/qualificationSetting/qualification'));
const QualificationStream = lazy(() => import('./Pages/App/College/qualificationSetting/stream'));
const TypeCategory = lazy(() => import('./Pages/App/College/Settings/TypeOfCategory/TypeCategory'));
const Target = lazy(() => import('./Pages/App/College/Target/Target'));
const Lrp = lazy(() => import('./Pages/App/College/LRP/Lrp'));
const LrpView = lazy(() => import('./Pages/App/College/LRP/LrpView'));
const VideoTimestamp = lazy(() => import('./Pages/App/College/VideoTimestamp/VideoTimestamp'));
const AcademicCoordinator = lazy(() => import('./Pages/App/College/Training/AcademicCoordinatorModule'));
const HrLeads = lazy(() => import('./Pages/App/College/HR/HrLeads'));
const HrStatus = lazy(() => import('./Pages/App/College/Status/HrStatus'));
const Ranking = lazy(() => import('./Pages/App/College/Settings/LeadRanking/Ranking'));
const JobsCard = lazy(() => import('./Pages/App/College/HR/jobs'));
const Batch = lazy(() => import('./Component/Layouts/App/College/ProjectManagement/Student'));
const RegistrationCards = lazy(() => import('./Component/Layouts/App/College/RegistrationCards/RegistrationCards'));
const Whatapp = lazy(() => import('./Pages/App/College/Whatapp/Whatapp'));
const WhatappTemplate = lazy(() => import('./Pages/App/College/Whatapp/WhatappTemplate'));
const B2BSales = lazy(() => import('./Pages/App/College/B2B/B2BSales'));
const B2BSalesCopy = lazy(() => import('./Pages/App/College/B2B/B2BSales_copy'));
const StatusB2C = lazy(() => import('./Pages/App/College/Status/statusB2C'));
const MilestoneB2C = lazy(() => import('./Pages/App/College/Status/milestoneB2C'));
const MilestoneB2B = lazy(() => import('./Pages/App/College/Status/milestoneB2B'));
const PrivacyPolicy = lazy(() => import('./Pages/App/College/Register/privacyPolicy'));
const PrivacyPolicyPage = lazy(() => import('./Pages/App/College/Register/privacyPolicyPage'));
const DataDeletion = lazy(() => import('./Pages/App/College/Register/dataDeletion'));
const TermsOfService = lazy(() => import('./Pages/App/College/Register/termsOfService'));
const Attendance = lazy(() => import('./Pages/App/College/Attendance/Attendance'));
const CalenderFolowupB2C = lazy(() => import('./Pages/App/College/Course/CalenderFolowupB2C'));
const Source = lazy(() => import('./Pages/App/College/Settings/Source/Source'));
const MetaLeadAds = lazy(() => import('./Pages/App/College/MetaLeadAds/MetaLeadAds'));
const Partners = lazy(() => import('./Pages/App/College/Settings/Partners/Partners'));
const MisReport = lazy(() => import('./Pages/App/College/MisReport/MisReport'));
const DripMarketing = lazy(() => import('./Pages/App/College/DripMarketing/Dripmarketing'));
const DripMarketingB2B = lazy(() => import('./Pages/App/College/DripMarketing/DripmarketingB2B'));
const ReEnquire = lazy(() => import('./Pages/App/College/Course/ReEnquire'));
const TrainerManagement = lazy(() => import('./Pages/App/College/Settings/TrainerManagement/TrainerManagement'));
const WhatsappChat = lazy(() => import('./Pages/App/College/Whatapp/WhatsappChat'));
const WhatsappWallet = lazy(() => import('./Pages/App/College/whatsappWallet/WhatsappWallet'));
const EmailTemplate = lazy(() => import('./Pages/App/College/Email/EmailTemplate'));
const TrainerModule = lazy(() => import('./Pages/App/College/Course/TrainerModule'));
const DtrSettings = lazy(() => import('./Pages/App/College/Course/DtrSettings'));
const DailyReportPage = lazy(() => import('./Pages/App/College/Course/DailyReportPage'));
const AcademicCoordinatorModule = lazy(() => import('./Pages/App/College/Training/AcademicCoordinatorModule'));
const SeniorTrainerModule = lazy(() => import('./Pages/App/College/Training/SeniorTrainerModule'));
const Editcoursecopy = lazy(() => import('./Pages/App/College/Course/EditCoursecopy'));
const Viewcoursecopy = lazy(() => import('./Pages/App/College/Course/ViewCoursecopy'));
const LeadRanking = lazy(() => import('./Pages/App/College/Settings/LeadRanking/LeadRanking'));

const CompanyLayout = lazy(() => import('./Component/Layouts/App/Company'));
const CompanyLogin = lazy(() => import('./Pages/App/Company/CompanyLogin/CompanyLogin'));
const CompanyRegister = lazy(() => import('./Pages/App/Company/CompanyRegister/CompanyRegister'));
const CompanyDashboard = lazy(() => import('./Pages/App/Company/CompanyDashboard/CompanyDashboard'));
const CompanyProfile = lazy(() => import('./Pages/App/Company/CompanyProfile/CompanyProfile'));
const Notification = lazy(() => import('./Pages/App/Company/Notification/Notification'));
const AllJd = lazy(() => import('./Pages/App/Company/Jobs/AllJd'));
const OngoingHiring = lazy(() => import('./Pages/App/Company/Hirings/OnGoingHiring'));
const ShortListedCandidate = lazy(() => import('./Pages/App/Company/Candidate/ShortListedCandidate'));
const AddJd = lazy(() => import('./Pages/App/Company/Jobs/AddJd'));
const Coins = lazy(() => import('./Pages/App/Company/Coins/MyPieCoins'));
const CompanyAccessManagement = lazy(() => import('./Pages/App/Company/AccessManagement/AccessManagement'));
const ViewJd = lazy(() => import('./Pages/App/Company/Jobs/ViewJd'));
const IntCandiate = lazy(() => import('./Pages/App/Company/Candidate/IntrestedCandidates'));
const ListCandidate = lazy(() => import('./Pages/App/Company/Candidate/ListCandidate'));
const NearByCandidate = lazy(() => import('./Pages/App/Company/Candidate/NearByCandidate'));

const TrainerLayout = lazy(() => import('./Component/Layouts/App/Trainer'));
const TrainerLogin = lazy(() => import('./Pages/App/Trainer/TrainerLogin/TrainerLogin'));
const TrainerProfile = lazy(() => import('./Pages/App/Trainer/TrainerProfile/TrainerProfile'));
const MyCourses = lazy(() => import('./Pages/App/Trainer/CourseManagement/MyCourses'));
const StudyMaterial = lazy(() => import('./Pages/App/Trainer/CourseManagement/StudyMaterial'));
const ViewTrainerCourses = lazy(() => import('./Pages/App/Trainer/CourseManagement/ViewCourses'));
const TrainerDashboard = lazy(() => import('./Pages/App/Trainer/Dashboard/Dashboard'));
const BatchMangement = lazy(() => import('./Pages/App/Trainer/BatchManagement/BatchMangement'));
const TimeTable = lazy(() => import('./Pages/App/Trainer/TimeTable/Timetable'));
const LiveClassRoom = lazy(() => import('./Pages/App/Trainer/LiveClassRoom/LiveClassRoom'));
const Students = lazy(() => import('./Pages/App/Trainer/Students/Students'));
const DailyDiary = lazy(() => import('./Pages/App/Trainer/DailyDiary/DailyDiary'));
const Center = lazy(() => import('./Pages/App/Trainer/Center/Center'));
const Assignment = lazy(() => import('./Pages/App/Trainer/Assignment/Assignment'));
const CreateAssignment = lazy(() => import('./Pages/App/Trainer/Assignment/CreateAssignment'));
const StartLiveClass = lazy(() => import('./Pages/App/Trainer/LiveClass/StartLiveClass'));

const ClubApp = lazy(() => import('./Pages/App/Club/ClubApp'));
const ClubPublicRedirect = lazy(() =>
  import('./Pages/App/Club/ClubApp').then((m) => ({ default: m.ClubPublicRedirect }))
);

const FrontRouteFallback = () => (
  <div
    className="foc-route-fallback"
    aria-busy="true"
    aria-live="polite"
    aria-label="Loading Focalyt"
  >
    <img
      src="/Assets/images/logo/focalyt_new_logo.png"
      alt="Focalyt"
      className="foc-route-fallback__logo"
      width={180}
      height={72}
      decoding="async"
    />
  </div>
);

const RedirectEditCourseCopy = () => {
  const { id } = useParams();
  return <Navigate to={`/institute/courses/edit/${id}`} replace />;
};

const Layout = () => {
  const location = useLocation();
  useEffect(() => {
    const getCookie = (name) => {
      const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
      return match ? match[2] : null;
    };
  
    const getFbclid = () => {
      const params = new URLSearchParams(window.location.search);
      return params.get('fbclid');
    };
  
    const fbp = getCookie('_fbp');
    const fbcCookie = getCookie('_fbc');
    const fbclid = getFbclid();
  
    const fbcGenerated = fbclid ? `fb.1.${Date.now()}.${fbclid}` : null;
  
    if (fbp && !sessionStorage.getItem('_fbp')) {
      sessionStorage.setItem('_fbp', fbp);
    }
  
    if ((fbcCookie || fbcGenerated) && !sessionStorage.getItem('_fbc')) {
      sessionStorage.setItem('_fbc', fbcCookie || fbcGenerated);
    }
  }, []);

  

  return (
    <PublicApplyProvider>
    <>
      {/* <FrontHeader /> */}
      <Suspense fallback={<FrontRouteFallback />}>
      <Routes>

        <Route exact path="/" element={<HomePage />} />
        <Route exact path="/about" element={<About />} />
        <Route exact path="/company-partners" element={<CompanyPartners />} />
        <Route exact path="/candidate-review" element={<CandidateReview />} />
        {/* <Route exact path="/about_us" element={<About />} /> */}
        <Route exact path="/certificate" element={<Certificate />} />
        <Route exact path="/certificates" element={<Certificates />} />
        <Route exact path="/labs" element={<Labs />} />
        <Route exact path="/results" element={<Result />} />
        <Route exact path="/courses" element={<Course />} />
        <Route exact path="/joblisting" element={<Jobs />} />
        <Route exact path="/jobdetailsmore/:jobId" element={<JobDetails />} />
        <Route exact path="/contact" element={<Contact />} />
        <Route exact path="/marketing" element={<Marketing />} />
        <Route exact path="/landing" element={<LandingPage />} />
        <Route exact path="/jobs" element={<LandingPage mode="jobs" />} />
        <Route exact path="/coursedetails/:courseId" element={<CourseDetails />} />
        <Route exact path="/cmp/login" element={<CompanyLogin />} />
        <Route exact path="/community" element={<Community />} />
        <Route path="/socialimpact" element={<SocialImpact />} />
        <Route path="/stulabs" element={<StuLabs />} />
        <Route path="/events" element={<Event />} />
        <Route path="/opportunities" element={<Opportunities />} />
        <Route path="/studentRegistration" element={<Registration />} />
        <Route path="/lrp-lead" element={<LrpLead />} />
        <Route path="/application" element={<Application />} />
        <Route path="/Resumetest" element={<ResumeTest/>}/>
        <Route path="/employersTermsofService" element={<EmployersTermsofService/>}/>
        <Route path="/userAgreement" element={<UserAgreement/>}/>

        {/* Candidate Parent Route */}
        <Route path="/candidate/login" element={<CandidateLogin />} />
        <Route path="/live-class/:id" element={<LiveClassRoom />} />
        <Route path="/candidate" element={<CandidateLayout />}>

          <Route path="dashboard" element={null} />
          <Route path="myprofile" element={<CandidateProfile />} />
          <Route path="document" element={<CandidatesDocuments />} />
          <Route path="resume" element={<Resume />} />
          <Route path="searchcourses" element={<SearchCourses />} />
          <Route path="appliedCourses" element={<AppliedCourses />} />
          <Route path="searchjob" element={<CandidatesJobs />} />
          <Route path="nearbyJobs" element={<NearbyJobs />} />
          <Route path="appliedJobs" element={<CandidateAppliedJobs />} />
          <Route path="cashback" element={<CandidateWallet />} />
          <Route path="myEarnings" element={<CandidateEarning />} />
          <Route path="myAchievement" element={<MyAchievement />} />
          <Route path="referral" element={<ReferAndEarn />} />
          <Route path="Coins" element={<CoinsPage />} />
          <Route path="requestLoan" element={<LoanApplicationPage />} />
          <Route path="watchVideos" element={<WatchVideosPage />} />
          <Route path="shareCV" element={<CandidateShare />} />
          <Route path="notifications" element={<CandidateNotification />} />
          <Route path="registerInterviewsList" element={<RegisterForInterview />} />
          <Route path='InterestedCompanies' element={<Shortlisting />} />
          {/* <Route path="course" element={<CourseDetail/>}/> */}
          <Route path="course/:courseId" element={<SearchCourseDetail />} />
          <Route path="job/:JobId" element={<CandidateViewJobs />} />
          <Route path="reqDocs/:courseId" element={<RequiredDocuments />} />
          <Route path="jobDocs/:jobId" element={<JobRequiredDocuments />} />
          <Route path="pendingFee" element={<PaymentDetails />} />
          <Route path='candidateevent' element={<CandidatesEvents />} />
          <Route path='appliedevents' element={<AppliedEvents/>}/>
          <Route path='enrolledCourses' element={<EnrolledCourses/>}/>
          <Route path='enrolledCourses/:courseId' element={<Curriculums/>}/>
          <Route path='assignments' element={<Assignments/>}/>
          <Route path='jobOffer' element={<JobOffer/>}/>
          <Route path='newEnrolledCourses' element={<NewEnrolledCourses/>}/>
          <Route path='newEnrolledCourses/:courseId' element={<NewEnrolledCourses/>}/>
          <Route path='club/*' element={<ClubApp mode="student" basePath="/candidate/club" />}/>
        </Route>
      

       

        {/*  college views  */}

        <Route path="/institute/login" element={<CollegeLogin />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/privacypolicy" element={<PrivacyPolicyPage />} />
        <Route path="/data-deletion" element={<DataDeletion />} />
        <Route path="/terms-of-service" element={<TermsOfService />} />
        <Route path="/institute/register" element={<CollegeRegister />} />
        {/* CollegeLayout will wrap only protected pages */}
        <Route path="/institute" element={<CollegeLayout  />}>
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="dashboardplacements" element={<DashboardPlacements />} />
          <Route path="dashboardb2b" element={<DashboardB2B />} />
          <Route path="b2bfollowup" element={<B2BFollowUp />} />
          <Route path="placements" element={<Placements />} />
          <Route path="placementfollowup" element={<PlacementFollowUp />} />
          <Route path="statusplacements" element={<StatusPlacements />} />
          <Route path="myprofile" element={<Profile/>}/>
          <Route path="uploadCandidates" element={<UploadCandidates/>}/>
          <Route path="uploadTemplates" element={<UploadTemplates/>}/>
          <Route path="myStudents" element={<MyStudents/>}/>
          <Route path="availablejobs" element={<AvailableJobs/>}/>
          <Route path="addjob" element={<AddJob/>}/>
          <Route path="addjob/:id" element={<AddJob/>}/>
          <Route path="viewjob" element={<ViewJob/>}/>
          <Route path="job/:id" element={<EditJob readOnly />}/>
          <Route path="editjob/:id" element={<EditJob/>}/>
          <Route path="candidatemanagment" element={<CandidateManagementPortal/>}/>
          <Route path="new-training/centers" element={<NewTrainingCenters/>}/>
          <Route path="new-training/courses" element={<NewTrainingCourses/>}/>
          <Route path="new-training/batches" element={<NewTrainingBatches/>}/>
          <Route path="new-training/assign-team" element={<AssignTeam/>}/>
          <Route path="new-training/batch-monitoring" element={<BatchMonitoring/>}/>
          <Route path="new-training/attendance-configuration" element={<AttendanceConfiguration/>}/>
          <Route path="assign-team" element={<Navigate to="/institute/new-training/assign-team" replace />}/>
          <Route path='addcourse' element={<AddCoursecopy/>}/>
          <Route path='addcoursecopy' element={<Navigate to="/institute/addcourse" replace />}/>
          <Route path='editcoursecopy/:id' element={<RedirectEditCourseCopy />}/>
          <Route path='viewcoursecopy' element={<Navigate to="/institute/viewcourse" replace />}/>
          <Route path='viewcourse' element={<Viewcoursecopy/>}/>
          <Route path='registrationold' element={<Registrations/>}/>
          <Route path='admissionpost' element={<AdmissionPost/>}/>
          {/* <Route path='editcourse' element={<Editcoursecopy/>}/> */}
          <Route path='whatsapp' element={<Whatsapp/>}/>
          <Route path="institute/courses/edit/:id" element={<Editcoursecopy />} />
          <Route path="courses/edit/:id" element={<Editcoursecopy />} />
          <Route path='accessManagement' element={<AccessManagement/>}/>
          <Route path='dtr-settings' element={<DtrSettings/>}/>
          <Route path='projectmanagment' element={<CandidateManagementPortal/>}/>
          <Route path='candidatemanagment_old' element={<CandidateManagementPortal_old/>}/>
          <Route path='approvalManagement' element={<ApprovalManagement/>}/>
          <Route path='statusdesign' element={<Status/>}/>
          <Route path='preverification' element={<PreVerification />} />
          <Route path='ai-counsellor' element={<AICounsellor />} />
          <Route path='lead' element={<LeadCompare />} />
          <Route path = 'myfollowup' element={<MyFollowup/>}/>
          <Route path = 'myfollowupb2b' element={<MyFollowupB2B/>}/>
          <Route path='registrationcards' element={<RegistrationCards/>}/>
          {/* <Route path = 'addleads' element={<AddLeads/>}/> */}
          <Route path="/institute/viewcourse/:courseId/candidate/addleads" element={<AddLeads />} />
          <Route path='batch' element={<Batch/>}/>
          <Route path='attendance' element={<Attendance/>}/>
          <Route path='whatapp' element={<Whatapp/>}/>
          <Route path='whatappTemplate' element={<WhatappTemplate/>}/>
          <Route path='sales' element={<B2BSales/>}/>
          <Route path='sales_copy' element={<B2BSalesCopy/>}/>
          <Route path='statusdesignb2c' element={<StatusB2C/>}/>
          <Route path='milestonedesignb2c' element={<MilestoneB2C/>}/>
          <Route path='milestonedesignb2b' element={<MilestoneB2B/>}/>
          <Route path='typeOfB2b' element={<TypeB2b/>}/>
          <Route path='b2bProject' element={<B2BProject/>}/>
          <Route path='b2bDepartment' element={<B2BDepartment/>}/>
          <Route path='qualificationCourse' element={<QualificationCourse/>}/>
          <Route path='qualification' element={<QualificationSetting/>}/>
          <Route path='qualificationStream' element={<QualificationStream/>}/>
          <Route path='ranking' element={<LeadRanking/>}/>
          <Route path='rank' element={<Ranking/>}/>
          <Route path='leadRanking' element={<LeadRanking/>}/>
          <Route path='typeOfCategory' element={<TypeCategory/>}/>
          <Route path='calenderb2c' element={<CalenderFolowupB2C/>}/>
          <Route path='source' element={<Source/>}/>
          <Route path='meta-lead-ads' element={<MetaLeadAds />} />
          <Route path='partners' element={<Partners/>}/>
          <Route path='misreport/:batchId' element={<MisReport/>}/>
          <Route path='dripmarketing' element={<DripMarketing/>}/>
          <Route path='dripmarketing-b2b' element={<DripMarketingB2B/>}/>
          <Route path='re-enquire' element={<ReEnquire/>}/>
          <Route path='trainerManagement' element={<TrainerManagement/>}/>
          <Route path='whatsappChat' element={<WhatsappChat/>}/>
          <Route path='whatsappWallet' element={<WhatsappWallet/>}/>
          <Route path='emailTemplate' element={<EmailTemplate/>}/>
          <Route path='target' element={<Target/>}/>
          <Route path='lrp' element={<Lrp/>}/>
          <Route path='lrp-view' element={<LrpView/>}/>
          <Route path='video-timestamp' element={<VideoTimestamp/>}/>
          <Route path='training' element={<TrainerModule/>}/>
          <Route path='daily-report' element={<DailyReportPage/>}/>
          <Route path='training/academic-coordinator' element={<AcademicCoordinatorModule/>}/>
          <Route path='training/senior-trainer' element={<SeniorTrainerModule/>}/>
          <Route path='registration' element={<Regitrationsold/>}/>
          <Route path='hr' element={<HrLeads/>}/>
          <Route path='statusdesignhr' element={<HrStatus/>}/>
          <Route path='academicCoordinator' element={<AcademicCoordinator/>}/>
          <Route path='seniorTrainer' element={<SeniorTrainerModule/>}/>
          <Route path='myfollow' element={<MyFollowups/>}/>
          <Route path='jobs' element={<JobsCard/>}/>
          <Route path='club/*' element={<ClubApp mode="admin" basePath="/institute/club" />}/>
        </Route>

        {/* company  */}

        <Route path="/cmp/login" element={<CompanyLogin />} />
        <Route path="/cmp/register" element={<CompanyRegister />} />
        <Route path="/company/login" element={<CompanyLogin />} />
        <Route path="/company/register" element={<CompanyRegister />} />
       
        <Route path="/cmp" element={<CompanyLayout />}>
        <Route path="dashboard" element={<CompanyDashboard />} />
        <Route path="myProfile" element={<CompanyProfile />} /> 
        <Route path="list/jobs" element={<AllJd />} />
        <Route path="shortlisted" element={<ShortListedCandidate />} />
        <Route path="onGoingHiring" element={<OngoingHiring />} />
        <Route path="candidate/:candidateId" element={<CandidateProfile />} />
        
        <Route path="addjobs" element={<AddJd />} />
        {/* <Route path="editJob/:jobId" element={<editJob />} /> */}
        <Route path="viewJob/:jobId" element={<ViewJd />} />
        <Route path="interested-candidates" element ={<IntCandiate/>}/>
        <Route path='notifications' element={<Notification/>}/>
        <Route path="list-candidates" element={<ListCandidate/>}/>
        <Route path="nearbyCandidates" element={<NearByCandidate/>}/>
        <Route path="Coins" element={<Coins/>}/>
        <Route path="accessManagement" element={<CompanyAccessManagement />} />
        <Route path="club/*" element={<ClubApp mode="company" basePath="/cmp/club" />}/>

        </Route>

        <Route path="/company" element={<CompanyLayout />}>
        <Route path="dashboard" element={<CompanyDashboard />} />
        <Route path="myProfile" element={<CompanyProfile />} />
        <Route path="list/jobs" element={<AllJd />} />
        <Route path="shortlisted" element={<ShortListedCandidate />} />
        <Route path="onGoingHiring" element={<OngoingHiring />} />
        <Route path="candidate/:candidateId" element={<CandidateProfile />} />
        <Route path="addjobs" element={<AddJd />} />
        <Route path="viewJob/:jobId" element={<ViewJd />} />
        <Route path="interested-candidates" element={<IntCandiate />} />
        <Route path="notifications" element={<Notification />} />
        <Route path="list-candidates" element={<ListCandidate />} />
        <Route path="nearbyCandidates" element={<NearByCandidate />} />
        <Route path="Coins" element={<Coins />} />
        <Route path="accessManagement" element={<CompanyAccessManagement />} />
        <Route path="club/*" element={<ClubApp mode="company" basePath="/company/club" />} />
        </Route>

        {/* Legacy Club URLs redirect into Candidate / Institute portals */}
        <Route path="/club/login" element={<Navigate to="/candidate/login?returnUrl=/candidate/club/discover" replace />} />
        <Route path="/club/register" element={<Navigate to="/candidate/login?returnUrl=/candidate/club/discover" replace />} />
        <Route path="/club-admin/login" element={<Navigate to="/institute/login?returnUrl=/institute/club/dashboard" replace />} />
        <Route path="/club-admin/register" element={<Navigate to="/institute/login?returnUrl=/institute/club/dashboard" replace />} />
        <Route path="/club-admin/*" element={<Navigate to="/institute/club/dashboard" replace />} />
        <Route path="/club" element={<ClubPublicRedirect />} />
        <Route path="/club/*" element={<ClubPublicRedirect />} />

        {/* Training Module  */}
        <Route path='/trainer/login' element={<TrainerLogin />}/>
        <Route path="/trainer" element={<TrainerLayout />}>
        <Route path='dashboard' element={<TrainerDashboard/>}/>
        <Route path='profile' element={<TrainerProfile/>}/>
        <Route path='mycourses' element={<MyCourses/>}/>
        <Route path='viewcourses' element={<ViewTrainerCourses/>}/>
        {/* <Route path='addcoursecontent' element={<AddCourseContent/>}/> */}
        <Route path='addcoursecontent' element={<TimeTable/>}/>
        <Route path='studymaterial' element={<StudyMaterial/>}/>
        <Route path='batchmanagement' element={<BatchMangement/>}/>
        {/* <Route path='timetable' element={<TimeTable/>}/> */}
        <Route path='students' element={<Students/>}/>
        <Route path='dailydiary' element={<DailyDiary/>}/>
        <Route path='center' element={<Center/>}/>
        <Route path='assignment' element={<Assignment/>}/>
        <Route path='createassignment' element={<CreateAssignment/>}/>
        <Route path='live-class' element={<StartLiveClass/>}/>
        <Route path='live-class/room' element={<StartLiveClass/>}/>
        </Route>



      </Routes>
      </Suspense>

    </>
    </PublicApplyProvider>
  );
};



const App = () => {
  return (
    <HelmetProvider>
      <WhatsAppProvider>
        <Router>
          <Layout />
        </Router>
      </WhatsAppProvider>
    </HelmetProvider>
  );
};

export default App;
