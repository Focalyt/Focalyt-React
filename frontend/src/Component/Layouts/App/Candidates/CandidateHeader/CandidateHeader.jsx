import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import "./CandidateHeader.css";
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, Menu, Search } from 'lucide-react';
import { CandidateBrand, candidateDestinations, candidatePath } from '../CandidatePortalNavigation';
import { resolveMediaUrl } from '../../../../../utils/resolveMediaUrl';

function CandidatePortalSearch() {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const input = useRef(null);
  const navigate = useNavigate();
  const term = query.trim().toLowerCase();
  const matches = candidateDestinations.filter(([label]) => label.toLowerCase().includes(term)).slice(0, 6);

  useEffect(() => {
    const handleShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <form className={'candidate-portal-search' + (open ? ' is-open' : '')} role="search"
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
      onKeyDown={(event) => { if (event.key === 'Escape') { close(); input.current?.blur(); } }}
      onSubmit={(event) => {
        event.preventDefault();
        if (term && matches.length) {
          navigate(candidatePath(matches[0][1]));
          close();
        }
      }}>
      <button type="button" className="candidate-search-toggle" aria-label="Search candidate portal"
        onClick={() => { setOpen(true); input.current?.focus(); }}><Search size={19} /></button>
      <div className="candidate-search-field">
        <Search size={17} aria-hidden="true" />
        <input ref={input} type="search" aria-label="Search candidate portal" placeholder="Search courses, jobs, clubs, events…"
          value={query} onChange={(event) => { setQuery(event.target.value); setOpen(true); }} />
        <kbd>Ctrl + K</kbd>
      </div>
      {open && term && (
        <div className="candidate-search-results">
          {matches.length ? matches.map(([label, path]) => (
            <Link key={path} to={candidatePath(path)} onClick={close}>{label}</Link>
          )) : <span>No matching sections</span>}
        </div>
      )}
    </form>
  );
}

function CandidateHeader({toggleSidebar, isSideBarOpen, profileImage, onCreditLoad}) {
  const [userName, setUserName] = useState('');
  const [notificationCount, setNotificationCount] = useState(0);
  const [isLogoutOpen, setIsLogoutOpen] = useState(false);
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [profileVisibility, setProfileVisibility] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const location = useLocation(); 
  
   const [user, setUser] = useState({});
    useEffect(() => {
      const storedUser = sessionStorage.getItem('user');
      if (storedUser) {
        const parsed = JSON.parse(storedUser);
        setUser(parsed);
        console.log("user (after sessionStorage):", parsed); // ✅ Right place to log
      }
    }, []);
    const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;
    const bucketUrl = process.env.REACT_APP_MIPIE_BUCKET_URL;

  useEffect(() => {
    setUserName(localStorage.getItem('candidate') || '');
    fetchUserCredit();
    fetchNotifications();
    // fetchProfileStatus();
  }, []);

  const fetchUserCredit = async () => {
    try {
      // const res = await axios.get('/candidate/getCreditCount', {
        const res = await axios.get(`${backendUrl}/candidate/getCreditCount`, {
        headers: { 'x-auth': localStorage.getItem('token') },
      });
      onCreditLoad?.(Number.isFinite(res.data.credit) ? res.data.credit : null);
    } catch (error) {
      console.error("Error fetching credit count:", error);
    }
  };

  const fetchNotifications = async () => {
    try {
      // const res = await axios.get('/candidate/notificationCount', {
        const res = await axios.get(`${backendUrl}/candidate/notificationCount`, {

        headers: { 'x-auth': localStorage.getItem('token') },
      });
      setNotificationCount(res.data?.count || 0);
    } catch (error) {
      console.error("Error fetching notifications:", error);
    }
  };

  // const fetchProfileStatus = async () => {
  //   try {
  //     // const res = await axios.get('/candidate/getcandidatestatus');
  //     const res = await axios.get(`${backendUrl}/candidate/getcandidatestatus`)
  //     setProfileVisibility(res.data.visibility);
  //     if (!res.data.visibility ) {
  //       setIsProfileModalOpen(true);
  //       localStorage.setItem('modalShown', 'true');
  //     }
  //   } catch (error) {
  //     console.error("Error fetching profile status:", error);
  //   }
  // };

  const handleLogout = async () => {
    try {
      localStorage.clear();
      sessionStorage.clear();
      window.location.href = '/candidate/login';
    } catch (error) {
      console.error("Logout failed:", error);
    }
  };

  const handleProfileStatusUpdate = async (status) => {
    try {
      const res = await axios.post("/candidate/updateprofilestatus", { status });
      if (res.data.status) {
        setSuccessMsg(res.data.message);
        setErrorMsg('');
        setTimeout(() => window.location.reload(), 1000);
      } else {
        setErrorMsg(res.data.message);
        setSuccessMsg('');
      }
    } catch (error) {
      setErrorMsg(error.message);
      setSuccessMsg('');
    }
  };

  const handleOtpVerification = async () => {
    if (otp.length !== 4) {
      setErrorMsg("Incorrect OTP");
      return;
    }
    try {
      const res = await axios.post('/api/verifyOtp', { mobile, otp });
      if (res.data.status) {
        setSuccessMsg("Mobile Number Verified");
        setErrorMsg('');
        await axios.post('/candidate/verification', { mobile, verified: true }, {
          headers: { 'x-auth': localStorage.getItem('token') }
        });
        setTimeout(() => window.location.reload(), 1000);
      } else {
        setErrorMsg("Incorrect OTP");
        setSuccessMsg('');
      }
    } catch (error) {
      setErrorMsg("Error verifying OTP");
      console.error(error);
    }
  };

  return (
    <>
      <nav className="candidate-header header-navbar navbar-expand-lg navbar navbar-with-menu floating-nav navbar-theme navbar-shadow" aria-label="Candidate header">
        <div className="navbar-wrapper">
          <div className="navbar-container content">
            <div className="navbar-collapse" id="navbar-mobile">
              <div className="mr-auto float-left bookmark-wrapper d-flex align-items-center">
                <ul className="nav navbar-nav">
                  <li className="nav-item mr-auto">
                    <button className="candidate-header-control menu-toggle" type="button" onClick={toggleSidebar}
                      aria-label="Toggle candidate navigation" aria-controls="candidate-navigation" aria-expanded={isSideBarOpen}>
                      <Menu size={23} aria-hidden="true" />
                    </button>
                  </li>
                </ul>
                <CandidateBrand className="candidate-header-logo" iconOnly={!isSideBarOpen} />
                <ul className="nav navbar-nav bookmark-icons d-none">
                  <li className="nav-item d-none d-lg-block">
                    <a className="nav-link" href="mailto:info@Focalyt.in">
                      <i className="ficon feather icon-mail text-white"></i>
                    </a>
                  </li>
                </ul>
              </div>
              <CandidatePortalSearch />
              <ul className="nav navbar-nav float-right" style={{ gap: "10px" }}>
                <li className="bell my-auto">
                  <Link className="candidate-header-control" to="/candidate/notifications" aria-label="Notifications">
                    <Bell size={21} aria-hidden="true" />
                    {notificationCount > 0 && <span className="candidate-notification-count">{notificationCount > 99 ? '99+' : notificationCount}</span>}
                  </Link>
                </li>
                <li className="dropdown dropdown-user nav-item" id="logout-block">
                  <button className="candidate-header-account" type="button" onClick={() => setIsLogoutOpen(!isLogoutOpen)}
                    aria-label="Candidate account" aria-expanded={isLogoutOpen}>
                    <span className="candidate-header-avatar">
                      {profileImage
                        ? <img className="candidate-avatar-photo" src={resolveMediaUrl(bucketUrl, profileImage)} alt="" />
                        : <span aria-hidden="true">{user.name?.trim().charAt(0).toUpperCase() || 'C'}</span>}
                      <img id="profile-visibility-status" src={profileVisibility ? "/Assets/images/norconfirm.png" : "/Assets/images/confirm.png"} alt="Profile status" />
                    </span>
                    <span className="candidate-header-name">
                      <strong>{user.name || 'Candidate'}</strong>
                      {user.name && <small>Candidate</small>}
                    </span>
                    <ChevronDown size={16} aria-hidden="true" />
                  </button>
                  {isLogoutOpen && (
                    <div className="dropdownProfile" style={{
                      width: "100%", position: "absolute", background: "#fff", top: "70px",
                      borderRadius: "6px"
                    }}>
                      <a className="dropdown-item" href="/candidate/myProfile" style={{display: "flex", alignItems: "center", gap: "8px"}}>
                        <i className="fa-solid fa-user-pen" style={{width: "16px"}}></i> Edit Profile
                      </a>
                      <a className="dropdown-item" href="/candidate/myProfile" style={{display: "flex", alignItems: "center", gap: "8px"}}>
                        <i className="fa-solid fa-eye" style={{width: "16px"}}></i> Show Profile
                      </a>
                      <div className="dropdown-divider"></div>
                      <a className="dropdown-item" onClick={handleLogout} style={{cursor: "pointer", color: "#dc3545", display: "flex", alignItems: "center", gap: "8px"}}>
                        <i className="fa-solid fa-power-off" style={{width: "16px"}}></i> Logout
                      </a>
                    </div>
                  )}
                </li>
              </ul>
            </div>
          </div>
        </div>
      </nav>


      {isProfileModalOpen && (
        <div className="modal fade show" style={{ display: 'block' }} tabIndex="-1">
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content modal-sm">
              <div className="modal-header">
                <h5 className="modal-title">Show Profile</h5>
                <button type="button" className="close" onClick={() => setIsProfileModalOpen(false)}>×</button>
              </div>
              <div className="modal-body">
                <h3>Show my profile to the company?</h3>
                <div className="modal-footer">
                  <button className="btn btn-md text-black" onClick={() => handleProfileStatusUpdate(false)}>No</button>
                  <button className="btn btn-md text-black" onClick={() => handleProfileStatusUpdate(true)}>Yes</button>
                </div>
                {successMsg && <p className="text-success">{successMsg}</p>}
                {errorMsg && <p className="text-danger">{errorMsg}</p>}
              </div>
            </div>
          </div>
        </div>
      )}
      <style>
        {
          `
    .dropdown-divider {
    height: 0;
    margin: 0.5rem 0;
    overflow: hidden;
    border-top: 1px solid rgba(0, 0, 0, 0.08);
}

.dropdownProfile .dropdown-item {
    padding: 10px 15px;
    display: flex;
    align-items: center;
    gap: 8px;
    color: #333;
    text-decoration: none;
    transition: background-color 0.2s;
}

.dropdownProfile .dropdown-item:hover {
    background-color: #f5f5f5;
    color: #333;
}

.dropdownProfile .dropdown-item i {
    width: 16px;
    text-align: center;
}

#navbar-mobile{
display:flex;
align-items:center;
justify-content: space-between;
width:100%;
flex-direction: row;}  

.float-right{
        flex-direction: row;
      }  
`
        }
      </style>

      <script src="https://kit.fontawesome.com/9f033fe1e6.js" crossOrigin="anonymous"></script>
    </>
  );
}

export default CandidateHeader;
