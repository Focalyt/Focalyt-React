import React, { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react'
import { useOutlet } from "react-router-dom";
import CandidateHeader from './CandidateHeader/CandidateHeader'
import CandidateFooter from './CandidateFooter/CandidateFooter'
import { useNavigate } from "react-router-dom";
import User from './StepContainer/User';
import axios from 'axios'
import { CandidatePortalNavigation } from './CandidatePortalNavigation';
import CandidateDashboard from '../../../../Pages/App/Candidate/Dashboard/CandidateDashboard';
import { CandidateViewContext } from './CandidateViewContext';
import { candidateSectionFor, CandidateWorkspaceViews, useDashboardSectionRoute } from './CandidatePortalViews';
import './CandidateLayout.css';

const desktopNavigationQuery = '(min-width: 1100px)';

function CandidateLayout() {
  const navigate = useNavigate();
  const [user, setUser] = useState();
  const [candidateProfile, setCandidateProfile] = useState(null);
  const [userCredit, setUserCredit] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refreshDashboard = useCallback(() => setRefreshVersion(version => version + 1), []);
  const preferences = useRef(new Map());
  const workspace = useRef(null);
  const { section, location, isHome } = useDashboardSectionRoute();
  const dashboardContext = { candidateName: user?.name, candidateProfile, userCredit };
  const outlet = useOutlet(dashboardContext);
  const inDashboard = Boolean(section);

  const followCandidateAnchor = (event) => {
    if ((!isHome && !inDashboard) || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const anchor = event.target.closest('a[href]');
    if (!anchor || anchor.target || anchor.hasAttribute('download')) return;
    const url = new URL(anchor.href, window.location.href);
    if (url.origin !== window.location.origin || !candidateSectionFor(url.pathname)) return;
    event.preventDefault();
    navigate(url.pathname + url.search + url.hash);
  };
  // popup model 
  const [showProfileForm, setShowProfileForm] = useState(false);
  const [isFirstLoad, setIsFirstLoad] = useState(true);
  // Backend URL
  const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;

  // Chatbot functionality
  // useEffect(() => {
  //   // Add external CSS and script dynamically
  //   const cssLink = document.createElement("link");
  //   cssLink.rel = "stylesheet";
  //   cssLink.href = "https://app.helloyubo.com/assets/focalyt_bot.bot.css";
  //   document.head.appendChild(cssLink);

  //   const script = document.createElement("script");
  //   script.src = "https://app.helloyubo.com/assets/focalyt_bot.bot.js";
  //   script.async = true;
  //   document.body.appendChild(script);

  //   // Wait for the script to load and then apply drag functionality
  //   script.onload = () => {
  //     // Wait a bit for the chatbot element to be created
  //     setTimeout(() => {
  //       const botContainer = document.getElementsByClassName("chat-start")[0];
  //       if (botContainer && window.dragElement) {
  //         window.dragElement(botContainer); // Apply drag to the container div
  //       }
  //     }, 1000); // Give time for the chatbot to initialize
  //   };

  //   return () => {
  //     // Cleanup CSS and script when component unmounts
  //     if (cssLink.parentNode) {
  //       document.head.removeChild(cssLink);
  //     }
  //     if (script.parentNode) {
  //       document.body.removeChild(script);
  //     }
  //   };
  // }, []);

  useEffect(() => {
    const controller = new AbortController();
    const fetchProfile = async () => {
      try {
        const token = localStorage.getItem('token');
        if (!token) {
          navigate('/candidate/login');
          return;
        }

        const response = await axios.get(`${backendUrl}/candidate/getProfile`, {
          headers: {
            'x-auth': token
          },
          signal: controller.signal
        });

        if (response.data.status) {
          console.log("Profile data fetched:", response.data.data);
          const data = response.data.data;
          const candidate = data.candidate;
          setCandidateProfile(candidate);
          if (refreshVersion > 0) return;

          // Check if candidate has resume uploaded
          const hasResume = Array.isArray(candidate.personalInfo?.resume) && candidate.personalInfo.resume.length > 0;
          
          // If resume exists, modal should not show (set showProfileForm = true)
          if (hasResume) {
            setShowProfileForm(true);
          } else if (candidate.showProfileForm !== undefined) {
            // Use backend value if available
            setShowProfileForm(candidate.showProfileForm);
          } else {
            // Default: show modal if no resume and no showProfileForm value
            setShowProfileForm(false);
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) console.error("Error fetching profile:", error);
      }
    };

    fetchProfile();
    return () => controller.abort();
  }, [backendUrl, refreshVersion]);

  useEffect(() => {
    const storedUser = sessionStorage.getItem('user');
    if (storedUser) {
      const parsed = JSON.parse(storedUser);
      setUser(parsed);
    } else {
      navigate('/candidate/login');
    }
  }, []);

  const [isMobile, setIsMobile] = useState(() => !window.matchMedia(desktopNavigationQuery).matches);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => !isMobile);
  const mobileNavigationOpen = isMobile && isSidebarOpen;

  useLayoutEffect(() => {
    workspace.current.toggleAttribute('inert', mobileNavigationOpen);
    if (!mobileNavigationOpen) return;
    const closeOnEscape = event => {
      if (event.key === 'Escape') {
        setIsSidebarOpen(false);
        requestAnimationFrame(() => document.querySelector('.candidate-header .menu-toggle')?.focus());
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [mobileNavigationOpen]);

  useEffect(() => {
    const desktopNavigation = window.matchMedia(desktopNavigationQuery);
    const handleBreakpointChange = ({ matches }) => {
      setIsMobile(!matches);
      setIsSidebarOpen(matches);
    };
    desktopNavigation.addEventListener('change', handleBreakpointChange);
    return () => desktopNavigation.removeEventListener('change', handleBreakpointChange);
  }, []);

  // Close sidebar on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        isMobile &&
        !e.target.closest(".candidate-navigation") &&
        !e.target.closest(".menu-toggle")
      ) {
        setIsSidebarOpen(false);
      }
    };
    document.addEventListener("click", handleClickOutside);
    return () => document.removeEventListener("click", handleClickOutside);
  }, [isMobile]);

  const handleSidebarToggle = () => {
    setIsSidebarOpen((prev) => !prev);
  };

  const handleSidebarClose = () => {
    if (isMobile) {
      setIsSidebarOpen(false);
    }
  }

  // Education form states (keeping existing form logic)
  const [currentStep, setCurrentStep] = useState(1);
  const educationList = [
    { _id: "1", name: "10th" },
    { _id: "2", name: "12th" },
    { _id: "3", name: "ITI" },
    { _id: "4", name: "Graduation/Diploma" },
    { _id: "5", name: "Masters/Post-Graduation" },
    { _id: "6", name: "Doctorate/PhD" }
  ];

  const sampleCourses = [
    { _id: "c1", name: "B.Tech" },
    { _id: "c2", name: "BCA" },
    { _id: "c3", name: "B.Sc" }
  ];

  const sampleSpecializations = [
    { _id: "s1", name: "Computer Science" },
    { _id: "s2", name: "Electronics" },
    { _id: "s3", name: "Mechanical" }
  ];

  const [educations, setEducations] = useState([{
    education: '',
    universityName: '',
    boardName: '',
    collegeName: '',
    schoolName: '',
    course: '',
    specialization: '',
    passingYear: '',
    marks: ''
  }]);

  const [formData, setFormData] = useState({
    basicDetails: { completed: false },
    education: { completed: false },
    lastStep: { completed: false }
  });

  const [boardSuggestions, setBoardSuggestions] = useState([]);
  const [suggestionIndex, setSuggestionIndex] = useState(null);
  const [coursesList, setCoursesList] = useState({});
  const [specializationsList, setSpecializationsList] = useState({});

  // Handle education change
  const handleEducationChange = (e, index) => {
    const educationId = e.target.value;
    const updated = [...educations];
    updated[index].education = educationId;
    updated[index].course = '';
    updated[index].specialization = '';
    setEducations(updated);

    if (educationId === "4" || educationId === "5") {
      setCoursesList(prev => ({
        ...prev,
        [index]: sampleCourses
      }));
    }

    if (educationId === "3") {
      setCoursesList(prev => ({
        ...prev,
        [index]: [{ _id: "iti1", name: "ITI Course" }]
      }));

      setSpecializationsList(prev => ({
        ...prev,
        [index]: [
          { _id: "itispec1", name: "Electrician" },
          { _id: "itispec2", name: "Plumber" },
          { _id: "itispec3", name: "Mechanic" }
        ]
      }));
    }
  };

  const handleCourseChange = (e, index) => {
    const courseId = e.target.value;
    const updated = [...educations];
    updated[index].course = courseId;
    updated[index].specialization = '';
    setEducations(updated);

    setSpecializationsList(prev => ({
      ...prev,
      [index]: sampleSpecializations
    }));
  };

  const handleBoardInputChange = (value, index) => {
    const updated = [...educations];
    updated[index].boardName = value;
    setEducations(updated);

    if (value.length >= 2) {
      setBoardSuggestions([
        { _id: "b1", name: "CBSE", type: "Central" },
        { _id: "b2", name: "ICSE", type: "Central" },
        { _id: "b3", name: "State Board", type: "State" }
      ]);
      setSuggestionIndex(index);
    } else {
      setBoardSuggestions([]);
    }
  };

  const handleSaveCV = async (profileData, skills, certificates, languages, projects, interests, experiences, isExperienced, educations = [], setShowProfileFormValue = undefined) => {
    try {
      const token = localStorage.getItem('token');
      const userData = JSON.parse(sessionStorage.getItem('user') || '{}');
      const monthNames = {
        "01": "January",
        "02": "February",
        "03": "March",
        "04": "April",
        "05": "May",
        "06": "June",
        "07": "July",
        "08": "August",
        "09": "September",
        "10": "October",
        "11": "November",
        "12": "December"
      };

      // Format the data to match what your API expects
      const cvPayload = {
        name: profileData.name || '',
        email: profileData?.email || '',
        mobile: profileData?.mobile || '',
        sex: profileData?.sex || '',
        dob: profileData?.dob || '',
        whatsapp: profileData?.whatsapp || '',
        showProfileForm: setShowProfileFormValue !== undefined ? setShowProfileFormValue : true,
        personalInfo: {
          professionalTitle: profileData?.personalInfo?.professionalTitle || '',
          professionalSummary: profileData?.personalInfo?.professionalSummary || '',
          currentAddress: profileData?.personalInfo?.currentAddress || {},
          permanentAddress: profileData?.personalInfo?.permanentAddress || {},
          image: userData.image || user.image || '',
          resume: userData.resume || user.resume || '',
          skills: skills.map(s => ({
            skillName: s.skillName || '',
            skillPercent: s.skillPercent || 0
          })),
          certifications: certificates.map(c => ({
            certificateName: c.certificateName || '',
            orgName: c.orgName || '',
            month: c.month ? monthNames[c.month] || c.month : '',
            year: c.year || '',
            orgLocation: c.orgLocation || {
              type: 'Point',
              coordinates: [0, 0],
              city: '',
              state: '',
              fullAddress: ''
            }
          })),
          languages: languages.map(l => ({
            name: l.name || '',
            level: l.level || 0
          })),
          projects: projects.map(p => ({
            projectName: p.projectName || '',
            proyear: p.proyear || '',
            proDescription: p.proDescription || ''
          })),
          interest: interests.filter(i => i.trim() !== ''),
        },
        experiences: experiences.map(e => ({
          jobTitle: e.jobTitle || '',
          companyName: e.companyName || '',
          from: e.from ? new Date(e.from) : null,
          to: e.to ? new Date(e.to) : null,
          jobDescription: e.jobDescription || '',
          currentlyWorking: e.currentlyWorking || false,
          location: e.location || {
            type: 'Point',
            coordinates: [0, 0],
            city: '',
            state: '',
            fullAddress: ''
          }
        })),
        isExperienced: isExperienced,
        qualifications: educations.map(edu => ({
          education: edu.education,
          boardName: edu.boardName,
          schoolName: edu.schoolName,
          collegeName: edu.collegeName,
          universityName: edu.universityName,
          passingYear: edu.passingYear,
          marks: edu.marks,
          course: edu.course,
          specialization: edu.specialization,
          universityLocation: edu.universityLocation || {
            type: 'Point',
            coordinates: [0, 0],
            city: '',
            state: '',
            fullAddress: ''
          },
          collegeLocation: edu.collegeLocation || {
            type: 'Point',
            coordinates: [0, 0],
            city: '',
            state: '',
            fullAddress: ''
          },
          schoolLocation: edu.schoolLocation || {
            type: 'Point',
            coordinates: [0, 0],
            city: '',
            state: '',
            fullAddress: ''
          }
        }))
      };

      console.log("📤 CV Payload being sent to backend:", cvPayload);

      const res = await axios.post(`${backendUrl}/candidate/saveProfile`, cvPayload, {
        headers: {
          'x-auth': token
        }
      });

      if (res.data.status) {
        refreshDashboard();
        alert('Profile saved successfully!');

      } else {
        alert('Failed to save CV!');
      }
    } catch (err) {
      console.error("Error saving CV:", err);
      alert("An error occurred while saving your CV");
    }
    finally{
      setShowProfileForm(!showProfileForm)
    }
  };

  const handleContinue = () => {
    if (currentStep === 1) {
      setFormData({
        ...formData,
        basicDetails: { completed: true }
      });
      setCurrentStep(2);
    } else if (currentStep === 2) {
      if (!educations[0].education) {
        alert('Please select your highest qualification');
        return;
      }

      setFormData({
        ...formData,
        education: { completed: true }
      });
      setCurrentStep(3);
    } else if (currentStep === 3) {
      setFormData(prev => ({ ...prev, certificates: { completed: true } }));
      setCurrentStep(4);
    } else if (currentStep === 4) {
      setFormData(prev => ({ ...prev, additional: { completed: true } }));
    }
  };

  const goToStep = (stepNumber) => {
    if (stepNumber === 1 ||
      (stepNumber === 2 && formData.basicDetails.completed) ||
      (stepNumber === 3 && formData.education.completed)) {
      setCurrentStep(stepNumber);
    }
  };

  const renderEducationFields = (edu, index) => {
    const educationName = educationList.find(q => q._id === edu.education)?.name || '';

    if (educationName === '10th') {
      return (
        <>
          <div className="form-group">
            <label className="form-label">Board</label>
            <div className="board-autocomplete-wrapper">
              <input
                type="text"
                className="form-input"
                value={edu.boardName || ''}
                onChange={(e) => handleBoardInputChange(e.target.value, index)}
              />
              {suggestionIndex === index && boardSuggestions.length > 0 && (
                <ul className="suggestion-list board-suggestion-list">
                  {boardSuggestions.map((b) => (
                    <li
                      key={b._id}
                      className='board-suggestion-item'
                      onClick={() => {
                        const updated = [...educations];
                        updated[index].boardName = b.name;
                        setEducations(updated);
                        setBoardSuggestions([]);
                        setSuggestionIndex(null);
                      }}
                    >
                      {b.name} ({b.type})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">School Name</label>
            <input
              type="text"
              className="form-input"
              value={edu.schoolName || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].schoolName = e.target.value;
                setEducations(updated);
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Passing Year</label>
            <input
              type="text"
              className="form-input"
              value={edu.passingYear || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].passingYear = e.target.value;
                setEducations(updated);
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Marks (%)</label>
            <input
              type="text"
              className="form-input"
              value={edu.marks || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].marks = e.target.value;
                setEducations(updated);
              }}
            />
          </div>
        </>
      );
    }

    else if (educationName === '12th') {
      return (
        <>
          <div className="form-group">
            <label className="form-label">Board</label>
            <div className="board-autocomplete-wrapper">
              <input
                type="text"
                className="form-input"
                value={edu.boardName || ''}
                onChange={(e) => handleBoardInputChange(e.target.value, index)}
              />
              {suggestionIndex === index && boardSuggestions.length > 0 && (
                <ul className="suggestion-list board-suggestion-list">
                  {boardSuggestions.map((b) => (
                    <li
                      key={b._id}
                      className='board-suggestion-item'
                      onClick={() => {
                        const updated = [...educations];
                        updated[index].boardName = b.name;
                        setEducations(updated);
                        setBoardSuggestions([]);
                        setSuggestionIndex(null);
                      }}
                    >
                      {b.name} ({b.type})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Specialization</label>
            <select
              className="form-input"
              value={edu.specialization || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].specialization = e.target.value;
                setEducations(updated);
              }}
            >
              <option value="">Select Specialization</option>
              <option value="Science (PCM)">Science (PCM)</option>
              <option value="Science (PCB)">Science (PCB)</option>
              <option value="Science (PCMB)">Science (PCMB)</option>
              <option value="Commerce">Commerce</option>
              <option value="Commerce with Maths">Commerce with Maths</option>
              <option value="Arts/Humanities">Arts/Humanities</option>
              <option value="Vocational">Vocational</option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">School Name</label>
            <input
              type="text"
              className="form-input"
              value={edu.schoolName || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].schoolName = e.target.value;
                setEducations(updated);
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Passing Year</label>
            <input
              type="text"
              className="form-input"
              value={edu.passingYear || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].passingYear = e.target.value;
                setEducations(updated);
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Marks (%)</label>
            <input
              type="text"
              className="form-input"
              value={edu.marks || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].marks = e.target.value;
                setEducations(updated);
              }}
            />
          </div>
        </>
      );
    }

    else if (educationName === 'ITI') {
      return (
        <>
          {specializationsList[index] && specializationsList[index].length > 0 && (
            <div className="form-group">
              <label className="form-label">Specialization</label>
              <select
                className="form-input"
                value={edu.specialization || ''}
                onChange={(e) => {
                  const updated = [...educations];
                  updated[index].specialization = e.target.value;
                  setEducations(updated);
                }}
              >
                <option value="">Select Specialization</option>
                {specializationsList[index].map((spec) => (
                  <option key={spec._id} value={spec.name}>{spec.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">ITI Name</label>
            <input
              type="text"
              className="form-input"
              value={edu.collegeName || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].collegeName = e.target.value;
                setEducations(updated);
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Passing Year</label>
            <input
              type="text"
              className="form-input"
              value={edu.passingYear || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].passingYear = e.target.value;
                setEducations(updated);
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Marks (%)</label>
            <input
              type="text"
              className="form-input"
              value={edu.marks || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].marks = e.target.value;
                setEducations(updated);
              }}
            />
          </div>
        </>
      );
    }

    else if (educationName === 'Graduation/Diploma' || educationName === 'Masters/Post-Graduation' || educationName === 'Doctorate/PhD') {
      return (
        <>
          {coursesList[index] && coursesList[index].length > 0 && (
            <div className="form-group">
              <label className="form-label">Course</label>
              <select
                className="form-input"
                value={edu.course || ''}
                onChange={(e) => handleCourseChange(e, index)}
              >
                <option value="">Select Course</option>
                {coursesList[index].map((course) => (
                  <option key={course._id} value={course._id}>{course.name}</option>
                ))}
              </select>
            </div>
          )}

          {specializationsList[index] && specializationsList[index].length > 0 && (
            <div className="form-group">
              <label className="form-label">Specialization</label>
              <select
                className="form-input"
                value={edu.specialization || ''}
                onChange={(e) => {
                  const updated = [...educations];
                  updated[index].specialization = e.target.value;
                  setEducations(updated);
                }}
              >
                <option value="">Select Specialization</option>
                {specializationsList[index].map((spec) => (
                  <option key={spec._id} value={spec.name}>{spec.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">University Name</label>
            <input
              type="text"
              className="form-input"
              placeholder="Enter university name"
              value={edu.universityName || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].universityName = e.target.value;
                setEducations(updated);
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">College Name</label>
            <input
              type="text"
              className="form-input"
              value={edu.collegeName || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].collegeName = e.target.value;
                setEducations(updated);
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Passing Year</label>
            <input
              type="text"
              className="form-input"
              value={edu.passingYear || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].passingYear = e.target.value;
                setEducations(updated);
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Marks (%)</label>
            <input
              type="text"
              className="form-input"
              value={edu.marks || ''}
              onChange={(e) => {
                const updated = [...educations];
                updated[index].marks = e.target.value;
                setEducations(updated);
              }}
            />
          </div>
        </>
      );
    }

    return null;
  };

  return (
    <CandidateViewContext.Provider value={{ preferences: inDashboard ? preferences.current : undefined, inDashboard, refreshDashboard, refreshVersion }}>
    <div className={'candidate-portal' + (!isSidebarOpen ? ' candidate-portal--compact' : '') +
      (mobileNavigationOpen ? ' candidate-portal--mobile-nav-open' : '')} onClick={followCandidateAnchor}>
      <main className="flex flex-1">

        <CandidatePortalNavigation open={isSidebarOpen} isMobile={isMobile} name={user?.name} onClose={handleSidebarClose} />

        {isMobile && (
          <button className="candidate-navigation-backdrop" type="button" aria-label="Close navigation"
            tabIndex={isSidebarOpen ? 0 : -1} onClick={handleSidebarClose} />
        )}

        <div ref={workspace} className="candidate-workspace vertical-layout vertical-menu-modern 2-columns navbar-floating footer-static"
          data-open="click" data-menu="vertical-menu-modern" data-col="2-columns" id="inner_job_page">

          <div className="candidate-content app-content content">
            <div className="content-overlay"></div>
            <div className="header-navbar-shadow"></div>
            <CandidateHeader toggleSidebar={handleSidebarToggle} isSideBarOpen={isSidebarOpen}
              profileImage={candidateProfile?.personalInfo?.image} onCreditLoad={setUserCredit} refreshVersion={refreshVersion} />
            <div className="content-wrapper">
              {!showProfileForm && (
                <div className="modal fade show popmodel"
                  style={{ display: 'block' }}
                  tabIndex="-1"
                  aria-modal="true"
                  role="dialog"
                  data-bs-backdrop="static"
                  data-bs-keyboard="false">
                  <div className="fade show"></div>
                  <div className="modal-dialog modal-dialog-centered modal-lg">
                    <div className="modal-content">
                      <div className="modal-body">
                        <User handleSaveCV={handleSaveCV} onCloseModal={() => setShowProfileForm(true)} />
                      </div>
                    </div>
                  </div>
                </div>
              )}
              <div className="content-body mb-4">
                <CandidateWorkspaceViews section={section} location={location} isHome={isHome} navigate={navigate}
                  dashboard={<CandidateDashboard {...dashboardContext} refreshVersion={refreshVersion} />}>
                  {outlet}
                </CandidateWorkspaceViews>
              </div>
              <CandidateFooter />
            </div>
          </div>
        </div>
      </main>

      <style>
        {
          `
    .menu-content {
  overflow: hidden;
  transition: max-height 0.3s ease-in-out;
}
 
.menu-content {
            overflow: hidden;
            transition: max-height 0.3s ease-in-out;
          }

          /* Add popup styles */
          .profile-form-popup {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            z-index: 9999;
            display: flex;
            justify-content: center;
            align-items: center;
          }
          
          .popup-overlay {
            position: absolute;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background-color: rgba(0, 0, 0, 0.6);
          }
          
          .popup-content {
            position: relative;
            background-color: white;
            border-radius: 8px;
            width: 90%;
            max-width: 900px;
            max-height: 90vh;
            overflow-y: auto;
            padding: 20px;
            z-index: 10000;
            box-shadow: 0 5px 15px rgba(0, 0, 0, 0.3);
          }
          
          .close-popup {
            position: absolute;
            top: 10px;
            right: 15px;
            font-size: 24px;
            background: none;
            border: none;
            cursor: pointer;
            z-index: 10001;
            color: #333;
            font-weight: bold;
          }
          
          .close-popup:hover {
            color: #FC2B5A;
          }
            .popmodel{
            overflow-y: scroll!important;
            }
`
        }
      </style>
        <style>
        {

            `
            html body .content .content-wrapper {
    padding: calc(2.2rem - 0.4rem) 2.2rem 0;
    margin-top: 6rem;
}
    .breadcrumb {
    border-left: 1px solid #d6dce1;
    padding: .5rem 0 .5rem 1rem !important;
    }
//     .breadcrumb-item a, .card-body a {
//     color: #fc2b5a;
// }

button.close {
    z-index: 9;
    background: #fff;
    border: 2px solid #FC2B5A !important;
    font-size: 19px;
    border-radius: 100px;
    height: 38px;
    opacity: 1;
    padding: 0;
    position: absolute;
    /* right: -13px; */
    right: 0px;
    /* top: -12px; */
    top: 0px;
    width: 38px;
    -webkit-appearance: none;
    box-shadow: none;
    font-weight: 400;
    transition: .3s;
    font-weight: 900;
    color: #000 !important;
}

html body .content .content-wrapper .content-header-title {
    color: #636363;
    font-weight: 500;
    margin-right: 1rem;
    padding-bottom: 10px;
}      
.float-left {
    float: left !important;
}      
.header-navbar-shadow {
    display: none;
}
.header-navbar.navbar-shadow {
    box-shadow: rgba(0, 0, 0, 0.05) 0px 4px 20px 0px;
}
.header-navbar.floating-nav {
    position: fixed;
    width: calc(100% - 230px - 4.4rem + 0vw);
    z-index: 12;
    right: 0px;
    margin: 1.3rem 2.2rem 0px;
    border-radius: 0.5rem;
    padding: 0;
}
.navbar-theme {
    background: #FC2B5A;
}
.header-navbar {
    min-height: 4.5rem;
    font-family: Montserrat, Helvetica, Arial, serif;
    z-index: 997;
    padding: 0px;
    transition: 300ms;
    background: linear-gradient(rgba(248, 248, 248, 0.95) 44%, rgba(248, 248, 248, 0.46) 73%, rgba(255, 255, 255, 0));
}
.navbar-floating .header-navbar-shadow {
  display: none;
  background: linear-gradient(180deg, rgba(248, 248, 248, 0.95) 44%, rgba(248, 248, 248, 0.46) 73%, rgba(255, 255, 255, 0));
  padding-top: 2.2rem;
  background-repeat: repeat;
  width: 100%;
  height: 102px;
  position: fixed;
  top: 0;
  z-index: 11;
}

.header-navbar .navbar-wrapper {
    width: 100%;
}
.header-navbar .navbar-container {
    padding-left: 1rem;
    margin-left: 0px;
    transition: 300ms;
    background: #fc2b5a;
    border-radius: 7px;
}

.header-navbar .navbar-container .bookmark-wrapper ul.nav li > a.nav-link {
    padding: 1.4rem 0.5rem 1.35rem;
}
.header-navbar .navbar-container ul.nav li > a.nav-link {
    color: rgb(98, 98, 98);
    padding: 1.6rem 0.5rem 1.35rem 1rem;
}
.header-navbar .navbar-container ul.nav li.dropdown .dropdown-menu {
    top: 48px;
}
.dropdown-notification .dropdown-menu.dropdown-menu-right {
    right: -2px;
    padding: 0px;
}
.header-navbar .navbar-container .dropdown-menu-media {
    width: 26rem;
}
.horizontal-menu-wrapper .dropdown-menu, .header-navbar .dropdown-menu {
    animation-duration: 0.3s;
    animation-fill-mode: both;
    animation-name: slideIn;
}
.dropdown .dropdown-menu {
    box-shadow: rgba(0, 0, 0, 0.1) 0px 5px 25px;
    min-width: 8rem;
    border-width: 1px;
    border-style: solid;
    border-color: rgba(0, 0, 0, 0.05);
    border-image: initial;
    border-radius: 5px;
}
.header-navbar .navbar-container .dropdown-menu-media .dropdown-menu-header {
    border-bottom: 1px solid rgb(218, 225, 231);
}
.dropdown-notification .dropdown-menu-header {
    border-top-left-radius: 5px;
    border-top-right-radius: 5px;
    color: rgb(255, 255, 255);
    text-align: center;
    background: rgb(252, 43, 90);
}
.dropdown-notification .notification-title {
    color: rgba(255, 255, 255, 0.75);
}
.white {
    color: #FFFFFF !important;
}
.navbar-collapse{
    /* background-color: #FC2B5A; */
    height: 68px;
    min-height: 4.5rem;
}
.dropdown-divider {
    height: 0;
    margin: 0.5rem 0;
    overflow: hidden;
    border-top: 1px solid rgba(0, 0, 0, 0.08);
}
span#notification {
    position: relative;
    right: 9px;
    top: -10px;
}
.badges {
    position: absolute;
    top: 3px;
    right: -10px;
    background-color: #2d2d2d;
    color: white;
    font-size: 12px;
    border-radius: 50%;
    padding: 3px 6px;
}
 .dropdownProfile::before {
    content: "";
    position: absolute;
    top: -1px;
    right: 1.2rem;
    width: 0.75rem;
    height: 0.75rem;
    display: block;
    background: #fff;
    transform: rotate(45deg) translate(-7px);
    border-top: 1px solid rgba(0, 0, 0, 0.1);
    border-left: 1px solid rgba(0, 0, 0, 0.1);
    z-index: 10;
    box-sizing: border-box;
}
#wrapping-bottom {
    white-space: pre-wrap !important;
}
@media (max-width: 1199px) {
    .main-menu {
    background-color: white;
    width: 230px;
    height: 100vh;
    position: fixed;
    top: 0;
    left: 0;
    z-index: 998;
    box-shadow: 0 0 15px 0 rgba(0, 0, 0, 0.05);
      transform: translateX(-100%);
      transition: transform 0.3s ease-in-out;
    }
  
    .main-menu.expanded {
      transform: translateX(0);
    }
    .header-navbar.floating-nav {
        position: fixed;
        width: calc(100% - 4.4rem + 0vw);
    }
    html body .content{
        margin: 0;
    }
  }
@media (min-width: 992px) {
    .navbar-expand-lg .navbar-nav {
        flex-direction: row;
    }
}
@media (min-width: 992px) {
    .navbar-expand-lg .navbar-collapse {
        display: flex !important
;
        flex-basis: auto;
    }
}

@media (min-width: 992px) {
    .navbar-expand-lg {
        flex-flow: row nowrap;
        justify-content: flex-start;
    }
}
@media(max-width:768px){
     html body .content .content-wrapper {
    padding: calc(2.2rem - 0.4rem) .8rem 0;
    margin-top: 6rem;
}
    .header-navbar.floating-nav{
        width: 100%!important;
        margin: 0;
    }
    .float-right{
        flex-direction: row!important;
    }
 
}


    
            `
        }
      </style>

      <style>
        {

          `
          .main-menu.menu-light .navigation>li.active>a {
    background: #FC2B5A;
    box-shadow: none;
    color: #fff;
    font-weight: 400;
    border-radius: 4px;
}
    .main-menu.menu-light .navigation>li.active>a .menu-title {
    color: #fff;
}
    .nav-item.active > a {
    background-color: #FC2B5A !important;
    color: #fff !important;
}
    .nav-item.active > a .menu-title{
    color: #fff !important;
    }

    .nav-item.has-sub.open > a:after {
    transform: translateY(-50%) rotate(90deg);
}
    .nav-item.has-sub > a:after {
    content: '\f054';
    font-family: 'Font Awesome 5 Free';
    font-weight: 900;
    position: absolute;
    right: 15px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 10px;
    transition: transform 0.3s ease;
    color: #494949;
}
.nav-item > a::after {
    content: '\f105';
    font-family: 'Font Awesome 5 Free';
    font-weight: 900;
    position: absolute;
    right: 15px;
    top: 10px;
    transition: transform 0.3s ease;
}
    
.dropdown-arrow {
    position: absolute;
    right: 15px;
    transition: transform 0.3s ease;
}
.dropdown-arrow {
    color: #6c757d;
    font-size: 0.75rem;
    transition: transform 0.2s ease;
    margin-left: 0.5rem;
    flex-shrink: 0;
}
.nav-item > a::after {
    content: '\f105';
    font-family: 'Font Awesome 5 Free';
    font-weight: 900;
    position: absolute;
    right: 15px;
    top: 10px;
    transition: transform 0.3s ease;
}
.nav-item.open > a::after {
    transform: rotate(90deg);
}
.nav-item > a::after {
    content: ''; position: absolute;
    top: 0;
    visibility: hidden;
}
.chevron-icon {
  font-size: 12px!important;
  transition: transform 0.3s ease;
}

.rotate-90 {
  transform: rotate(90deg);
}
`
        }
      </style>
    </div>
    </CandidateViewContext.Provider>
  )

}

export default CandidateLayout


