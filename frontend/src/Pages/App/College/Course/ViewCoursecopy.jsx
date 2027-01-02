import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Form } from 'react-bootstrap';
import { Edit, Copy, Layers } from 'react-feather';
import qs from 'query-string';
import { canUseAcademicCoordinatorAccess } from '../../../../utils/trainingRoles';

const labelStyle = {
  display: 'block',
  fontSize: '11px',
  fontWeight: 700,
  color: '#64748b',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  marginBottom: '5px',
};

const inputStyle = {
  width: '100%',
  border: '1.5px solid #e2e8f0',
  borderRadius: '10px',
  padding: '9px 14px',
  fontSize: '13px',
  color: '#1e293b',
  background: '#f8fafc',
  outline: 'none',
  transition: 'border-color 0.2s',
};

const btnPrimaryStyle = {
  background: 'linear-gradient(135deg, #FC2B5A 0%, #a5003a 100%)',
  color: 'white',
  border: 'none',
  borderRadius: '10px',
  padding: '9px 20px',
  fontWeight: 600,
  fontSize: '13px',
  cursor: 'pointer',
  boxShadow: '0 4px 10px rgba(252,43,90,0.3)',
  whiteSpace: 'nowrap',
};

const btnOutlineStyle = {
  background: 'white',
  color: '#FC2B5A',
  border: '1.5px solid #FC2B5A',
  borderRadius: '10px',
  padding: '9px 20px',
  fontWeight: 600,
  fontSize: '13px',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const tdStyle = {
  padding: '12px 16px',
  fontSize: '13px',
  color: '#475569',
  verticalAlign: 'middle',
};

const COURSE_LEVELS = ['Certificate', 'Diploma', 'Advance Diploma', 'Degree'];

const formatCourseName = (name = '') => {
  const value = String(name || '').trim();
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
};

const ViewCourses = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const bucketUrl = process.env.REACT_APP_MIPIE_BUCKET_URL;
  const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;

  // State variables
  const [courses, setCourses] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [sectors, setSectors] = useState([]);
  const [status, setStatus] = useState(false);
  const [permissions, setPermissions] = useState();
  const canBeAcademicCoordinator = canUseAcademicCoordinatorAccess(permissions);
  const [filterData, setFilterData] = useState({
    name: '',
    courseLevel: '',
    sector: '',
    vertical: '',
    status: 'true'
  });

  useEffect(() => {
    const fetchPermissions = async () => {
      try {
        const user = JSON.parse(sessionStorage.getItem('user') || '{}');
        if (!user.token) return;
        const response = await axios.get(`${backendUrl}/college/permission`, {
          headers: { 'x-auth': user.token },
        });
        if (response.data.status) {
          setPermissions(response.data.permissions);
        }
      } catch (error) {
        console.error('Error fetching permissions:', error);
      }
    };
    fetchPermissions();
  }, [backendUrl]);

  // Get query params from URL
  useEffect(() => {
    const queryParams = qs.parse(location.search);

    // Set filter data from query params
    setFilterData({
      name: queryParams.name || '',
      courseLevel: queryParams.courseLevel || '',
      sector: queryParams.sector || '',
      vertical: queryParams.vertical || '',
      status: queryParams.status || 'true'
    });

    const courseParams = { ...queryParams };
    delete courseParams.FromDate;
    delete courseParams.ToDate;
    delete courseParams.Profile;
    fetchCourses(courseParams);
  }, [location.search]);

  useEffect(() => {
    const loadDepartments = async () => {
      try {
        const user = JSON.parse(sessionStorage.getItem('user') || '{}');
        if (!user.token) return;
        const response = await axios.get(`${backendUrl}/college/getVerticals`, {
          headers: { 'x-auth': user.token },
        });
        const list = Array.isArray(response.data?.data) ? response.data.data : [];
        setDepartments(list.filter((item) => item.status !== false));
      } catch (error) {
        console.error('Error fetching departments:', error);
        setDepartments([]);
      }
    };
    loadDepartments();
  }, [backendUrl]);

  useEffect(() => {
    const loadSectors = async () => {
      try {
        const response = await axios.get(`${backendUrl}/api/sectorList`);
        const list = Array.isArray(response.data) ? response.data : [];
        setSectors(
          [...list]
            .filter((item) => item && item.status !== false)
            .sort((a, b) =>
              String(a?.name || '').localeCompare(String(b?.name || ''), undefined, {
                sensitivity: 'base',
                numeric: true,
              })
            )
        );
      } catch (error) {
        console.error('Error fetching sectors:', error);
        setSectors([]);
      }
    };
    loadSectors();
  }, [backendUrl]);

  const departmentNameOf = (course) => {
    const vertical = course?.vertical;
    if (vertical && typeof vertical === 'object' && vertical.name) return vertical.name;
    const id = vertical && typeof vertical === 'object' ? vertical._id : vertical;
    const match = departments.find((item) => String(item._id) === String(id));
    return match?.name || '—';
  };

  // Fetch courses data
  const fetchCourses = async (params) => {
    try {
      const user = JSON.parse(sessionStorage.getItem('user'));
      const headers = {
        'x-auth': user.token,
      };
      const queryString = qs.stringify(params);

      const response = await axios.get(`${backendUrl}/college/courses/listcoursecopy?${queryString}`, { headers });

      console.log("Fetched courses:", response.data.course);
      console.log(" Response :", response);

      if (response.data) {
        setCourses(response.data.courses || []);
        setStatus(response.data.status || []);
      }
    } catch (error) {
      console.error('Error fetching courses:', error);
    }
  };

  const statusTab =
    filterData.status === 'false' || filterData.status === 'inactive'
      ? 'inactive'
      : filterData.status === 'all'
        ? 'all'
        : 'active';

  const handleStatusTab = (tab) => {
    const queryParams = {};
    ['name', 'courseLevel', 'sector', 'vertical'].forEach((key) => {
      if (filterData[key]) queryParams[key] = filterData[key];
    });
    if (tab === 'inactive') queryParams.status = 'false';
    else if (tab === 'all') queryParams.status = 'all';
    else queryParams.status = 'true';
    navigate(`/institute/viewcourse?${qs.stringify(queryParams)}`);
  };

  // Handle toggle status - FIXED VERSION
  const handleToggleStatus = async (courseId, currentStatus) => {
    console.log("Course ID:", courseId, "Current Status:", currentStatus);
    
    try {
      const user = JSON.parse(sessionStorage.getItem('user'));
      
      // Toggle the status
      const newStatus = !currentStatus;
      
      await axios.put(`${backendUrl}/college/courses/update_coursecopy_status/${courseId}`, 
        { status: newStatus },
        {
          headers: {
            'Content-Type': 'application/json',
            'x-auth': user?.token || sessionStorage.getItem('token')
          }
        }
      );
      
      window.location.reload()
     
      
      console.log(`Course ${courseId} status updated to ${newStatus}`);
      
    } catch (error) {
      console.error('Error changing course status:', error);
      // Optionally show error message to user
    }
  };

  const handleDuplicateCourse = async (courseId) => {
    try {
      const user = JSON.parse(sessionStorage.getItem('user'));
      const currentParams = qs.parse(location.search);
      const response = await axios.post(
        `${backendUrl}/college/courses/${courseId}/duplicatecoursecopy`,
        {},
        {
          headers: {
            'Content-Type': 'application/json',
            'x-auth': user?.token || sessionStorage.getItem('token')
          }
        }
      );

      if (response.data.success) {
        alert('Course duplicated successfully');
        fetchCourses(currentParams);
      } else {
        alert(response.data.message || 'Unable to duplicate course');
      }
    } catch (error) {
      console.error('Error duplicating course:', error);
      alert('Error duplicating course. Please try again.');
    }
  };

  const resolveId = (value) => {
    if (!value) return '';
    if (typeof value === 'object') return String(value._id || value.id || '');
    return String(value);
  };

  const handleAddSection = (course) => {
    if (!canBeAcademicCoordinator) return;
    const centerList = Array.isArray(course.center) ? course.center : [];
    const firstCenter = centerList[0];
    const courseId = resolveId(course._id);

    const deepLink = {
      skipPathPicker: true,
      courseName: course.name || '',
      departmentName: course.vertical?.name || '',
      projectName: course.project?.name || course.projectName || '',
      centerName: firstCenter?.name || '',
      courseStructure: course.courseStructure || null,
      filters: {
        department: resolveId(course.vertical),
        project: resolveId(course.project),
        center: resolveId(firstCenter) || resolveId(course.centerId),
        course: courseId,
        batch: '',
      },
    };

    try {
      sessionStorage.setItem('acSessionDeepLink', JSON.stringify(deepLink));
    } catch (_) {
      // ignore storage errors
    }

    navigate(`/institute/academicCoordinator?courseId=${encodeURIComponent(courseId)}&skipWizard=1`, {
      state: deepLink,
    });
  };

  const actionIconBtnStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '34px',
    height: '34px',
    background: '#fef2f5',
    borderRadius: '8px',
    color: '#FC2B5A',
    transition: 'all 0.2s',
    border: '1px solid #fecdd3',
    cursor: 'pointer',
    marginLeft: '8px',
    textDecoration: 'none',
  };

  // Handle input change for filter
  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFilterData(prev => ({ ...prev, [name]: value }));
  };

  // Handle filter form submit
  const handleFilterSubmit = (e) => {
    e.preventDefault();

    // Build query string for navigation
    const queryParams = {};

    Object.keys(filterData).forEach(key => {
      if (filterData[key]) {
        queryParams[key] = filterData[key];
      }
    });

    navigate(`/institute/viewcourse?${qs.stringify(queryParams)}`);
  };

  // Handle reset filters
  const handleResetFilters = () => {
    navigate('/institute/viewcourse');
  };

  const courseMatchesSector = (course, sectorId) => {
    if (!sectorId) return true;
    const list = Array.isArray(course?.sectors) ? course.sectors : [];
    return list.some((sector) => {
      const id = sector && typeof sector === 'object' ? sector._id : sector;
      return String(id || '') === String(sectorId);
    });
  };

  const visibleCourses = courses.filter((course) => {
    if (filterData.courseLevel && String(course.courseLevel || '') !== String(filterData.courseLevel)) {
      return false;
    }
    if (filterData.vertical) {
      const vertical = course.vertical;
      const id = vertical && typeof vertical === 'object' ? vertical._id : vertical;
      if (String(id || '') !== String(filterData.vertical)) return false;
    }
    return courseMatchesSector(course, filterData.sector);
  });

  return (
    <div style={{ background: '#f1f5f9', minHeight: '100vh', padding: '20px' }}>

      {/* Modern Gradient Header */}
      <div style={{
        background: 'linear-gradient(135deg, #FC2B5A 0%, #a5003a 100%)',
        borderRadius: '16px',
        padding: '24px 32px',
        marginBottom: '24px',
        color: 'white',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        boxShadow: '0 10px 25px rgba(252, 43, 90, 0.35)',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{
            background: 'rgba(255,255,255,0.2)',
            borderRadius: '12px',
            padding: '10px 14px',
          }}>
            <i className="fa fa-list-alt" style={{ fontSize: '20px' }}></i>
          </div>
          <div>
            <h2 style={{ margin: 0, fontWeight: 700, fontSize: 'clamp(18px,2vw,22px)', letterSpacing: '-0.02em' }}>All Courses</h2>
            <p style={{ margin: '4px 0 0', opacity: 0.8, fontSize: '13px' }}>
              <a href="/institute/dashboard" style={{ color: 'rgba(255,255,255,0.85)', textDecoration: 'none' }}>Home</a>
              <span style={{ margin: '0 8px', opacity: 0.6 }}>›</span>
              <span>All Courses</span>
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '13px', opacity: 0.9 }}>Total: {visibleCourses.length} courses</span>
        </div>
      </div>

      {/* Main Card */}
      <div style={{
        background: 'white',
        borderRadius: '16px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.07), 0 4px 16px rgba(0,0,0,0.04)',
        overflow: 'hidden',
      }}>

        {/* Filter Section */}
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #f1f5f9' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
            <h5 style={{ margin: 0, fontWeight: 700, color: '#1e293b', fontSize: '15px', paddingLeft: '12px', borderLeft: '4px solid #FC2B5A', borderRadius: '2px' }}>
              Filter Courses
            </h5>
            <div style={{
              display: 'flex',
              gap: '6px',
              background: '#fff1f4',
              padding: '5px',
              borderRadius: '999px',
              flexWrap: 'wrap',
            }}>
              {[
                { id: 'active', label: 'Active' },
                { id: 'inactive', label: 'Inactive' },
                { id: 'all', label: 'All' },
              ].map((tab) => {
                const selected = statusTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleStatusTab(tab.id)}
                    style={{
                      border: 0,
                      background: selected ? '#FC2B5A' : 'transparent',
                      color: selected ? '#fff' : '#9f1239',
                      borderRadius: '999px',
                      padding: '7px 14px',
                      fontWeight: 700,
                      fontSize: '13px',
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <Form onSubmit={handleFilterSubmit}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end' }}>
              <div style={{ flex: '1 1 180px', minWidth: '160px' }}>
                <label style={labelStyle}>Department</label>
                <select
                  name="vertical"
                  value={filterData.vertical}
                  onChange={handleInputChange}
                  style={inputStyle}
                >
                  <option value="">All</option>
                  {departments.map((department) => (
                    <option key={department._id} value={department._id}>{department.name}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: '1 1 180px', minWidth: '160px' }}>
                <label style={labelStyle}>Sector</label>
                <select
                  name="sector"
                  value={filterData.sector}
                  onChange={handleInputChange}
                  style={inputStyle}
                >
                  <option value="">All</option>
                  {sectors.map((sector) => (
                    <option key={sector._id} value={sector._id}>{sector.name ? sector.name.toUpperCase() : ''}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: '1 1 180px', minWidth: '160px' }}>
                <label style={labelStyle}>Course Level</label>
                <select
                  name="courseLevel"
                  value={filterData.courseLevel}
                  onChange={handleInputChange}
                  style={inputStyle}
                >
                  <option value="">All</option>
                  {COURSE_LEVELS.map((level) => (
                    <option key={level} value={level}>{level}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: '1 1 160px', minWidth: '140px' }}>
                <label style={labelStyle}>Course Name</label>
                <input
                  type="text"
                  name="name"
                  value={filterData.name}
                  onChange={handleInputChange}
                  maxLength={25}
                  placeholder="Search by name..."
                  style={inputStyle}
                />
              </div>
              {/* Buttons */}
              <div style={{ display: 'flex', gap: '8px', paddingBottom: '1px' }}>
                <button type="submit" style={btnPrimaryStyle}>
                  <i className="fa fa-search" style={{ marginRight: '6px' }}></i> Search
                </button>
                <button type="button" onClick={handleResetFilters} style={btnOutlineStyle}>
                  <i className="fa fa-refresh" style={{ marginRight: '6px' }}></i> Reset
                </button>
              </div>
            </div>
          </Form>
        </div>

        {/* Table */}
        <div style={{ overflowX: 'auto' }}>
          {visibleCourses.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 20px' }}>
              <div style={{ fontSize: '48px', marginBottom: '12px', opacity: 0.3 }}>📚</div>
              <p style={{ color: '#94a3b8', fontWeight: 600, fontSize: '15px', margin: 0 }}>No courses found</p>
              <p style={{ color: '#cbd5e1', fontSize: '13px', marginTop: '4px' }}>Try adjusting your filters</p>
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#f8fafc' }}>
                  {['#','Department', 'Sector', 'Course Level', 'Course Name', 'Duration',
                    // ...(status === 'true' || status === true ? ['Add Leads'] : []),
                    'Status', 'Action'].map((h, i) => (
                    <th key={i} style={{
                      padding: '12px 16px',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#64748b',
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                      borderBottom: '2px solid #f1f5f9',
                      whiteSpace: 'nowrap',
                      textAlign: h === 'Action' ? 'center' : 'left',
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleCourses.map((course, i) => (
                  <tr key={course._id} style={{
                    borderBottom: '1px solid #f8fafc',
                    transition: 'background 0.15s',
                  }}
                    onMouseEnter={e => e.currentTarget.style.background = '#fef6f8'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    {/* # */}
                    <td style={tdStyle}>
                      <span style={{
                        background: '#fef2f5', color: '#FC2B5A',
                        borderRadius: '6px', padding: '2px 8px',
                        fontSize: '12px', fontWeight: 700,
                      }}>{i + 1}</span>
                    </td>
                    {/* Department */}
                    <td style={tdStyle}>
                      {course.vertical?.name}
                    </td>
                    {/* Sector */}
                    <td style={tdStyle}>
                      {course.sectors?.map((sector) => (
                        <span key={sector._id} style={{
                          display: 'inline-block',
                          background: '#f1f5f9', color: '#475569',
                          borderRadius: '6px', padding: '2px 8px',
                          fontSize: '12px', fontWeight: 500,
                          margin: '2px',
                        }}>{sector.name ? sector.name.toUpperCase() : ''}</span>
                      ))}
                    </td>
                  
                    {/* Course Level */}
                    <td style={tdStyle}>
                      <span style={{
                        background: '#fef6f8', color: '#FC2B5A',
                        borderRadius: '20px', padding: '3px 10px',
                        fontSize: '12px', fontWeight: 600,
                        border: '1px solid #fecdd3',
                      }}>{course.courseLevel}</span>
                    </td>
                    {/* Course Name */}
                    <td style={{ ...tdStyle, fontWeight: 600, color: '#1e293b', maxWidth: '200px' }}>
                      {formatCourseName(course.name)}
                    </td>
                  
                    {/* Duration */}
                    <td style={{ ...tdStyle, color: '#475569' }}>
                      <i className="fa fa-clock-o" style={{ marginRight: '5px', color: '#94a3b8', fontSize: '13px' }}></i>
                      {course.duration || 'N/A'}
                    </td>
                    {/* Add Leads
                    {(course.status === 'true' || course.status === true) && (
                      <td style={tdStyle}>
                        <Link
                          to={`/institute/viewcourse/${course._id}/candidate/addleads`}
                          style={{
                            background: 'linear-gradient(135deg, #FC2B5A 0%, #a5003a 100%)',
                            color: 'white', textDecoration: 'none',
                            borderRadius: '8px', padding: '6px 14px',
                            fontSize: '12px', fontWeight: 600,
                            boxShadow: '0 2px 8px rgba(252,43,90,0.3)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <i className="fa fa-plus" style={{ marginRight: '5px' }}></i>Add Leads
                        </Link>
                      </td>
                    )}
                    */}
                    {/* Status Toggle */}
                    <td style={tdStyle}>
                      <div className="custom-control custom-switch custom-control-inline p-0">
                        <input
                          type="checkbox"
                          id={`customSwitch${course._id}`}
                          className="custom-control-input"
                          onChange={() => handleToggleStatus(course._id, course.status)}
                          checked={course.status === true || course.status === 'true'}
                        />
                        <label htmlFor={`customSwitch${course._id}`} className="toggleSwitch"></label>
                      </div>
                    </td>
                    {/* Action */}
                    <td style={{ ...tdStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <Link
                        to={`/institute/courses/edit/${course._id}`}
                        title="Edit"
                        style={{ ...actionIconBtnStyle, marginLeft: 0 }}
                        onMouseEnter={e => { e.currentTarget.style.background = '#FC2B5A'; e.currentTarget.style.color = 'white'; }}
                        onMouseLeave={e => { e.currentTarget.style.background = '#fef2f5'; e.currentTarget.style.color = '#FC2B5A'; }}
                      >
                        <Edit size={15} />
                      </Link>

                      <button
                        type="button"
                        title="Duplicate"
                        onClick={() => handleDuplicateCourse(course._id)}
                        style={actionIconBtnStyle}
                        onMouseEnter={e => { e.currentTarget.style.background = '#FC2B5A'; e.currentTarget.style.color = 'white'; }}
                        onMouseLeave={e => { e.currentTarget.style.background = '#fef2f5'; e.currentTarget.style.color = '#FC2B5A'; }}
                      >
                        <Copy size={15} />
                      </button>

                      {canBeAcademicCoordinator && (
                        <button
                          type="button"
                          title="Academic Coordinator"
                          onClick={() => handleAddSection(course)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '5px',
                            height: '34px',
                            padding: '0 10px',
                            background: '#fef2f5',
                            borderRadius: '8px',
                            color: '#FC2B5A',
                            transition: 'all 0.2s',
                            border: '1px solid #fecdd3',
                            cursor: 'pointer',
                            marginLeft: '8px',
                            fontSize: '11px',
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                          }}
                          onMouseEnter={e => { e.currentTarget.style.background = '#FC2B5A'; e.currentTarget.style.color = 'white'; }}
                          onMouseLeave={e => { e.currentTarget.style.background = '#fef2f5'; e.currentTarget.style.color = '#FC2B5A'; }}
                        >
                          <Layers size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <style>{`
        .custom-control-input { display: none; }

        .toggleSwitch {
          display: flex; align-items: center; justify-content: center;
          position: relative; width: 46px; height: 26px;
          background-color: #cbd5e1; border-radius: 20px;
          cursor: pointer; transition: 0.2s;
        }
        .toggleSwitch::after {
          content: ""; position: absolute;
          height: 18px; width: 18px; left: 4px;
          background-color: white; border-radius: 50%;
          transition: 0.2s;
          box-shadow: 0 1px 4px rgba(0,0,0,0.2);
        }
        .custom-control-input:checked + .toggleSwitch {
          background-color: #FC2B5A;
        }
        .custom-control-input:checked + .toggleSwitch::after {
          transform: translateX(20px);
        }
        .primary { color: #FC2B5A !important; }
      `}</style>
    </div>
  );
};

export default ViewCourses;