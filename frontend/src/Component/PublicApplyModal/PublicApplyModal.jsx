import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import {
  Check,
  Clock,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import { resolveMediaUrl } from "../../utils/resolveMediaUrl";
import { parseAddressComponents, getCoordinates, isValidPlace } from "../../utils/addressUtils";
import { trackMetaConversion, trackPixelEvent } from "../../utils/conversionTrakingRoutes";
import CollegeSearchSelect from "../CollegeSearchSelect/CollegeSearchSelect";

const THUMB_FALLBACK = "/Assets/public_assets/images/newjoblisting/course_img.svg";

// OTP is paused on the public Apply Now form. Set this to true to live Send OTP, Verify, and Resend again.
const OTP_ENABLED = false;

const DOB_MONTHS = [
  { value: "01", label: "Jan" },
  { value: "02", label: "Feb" },
  { value: "03", label: "Mar" },
  { value: "04", label: "Apr" },
  { value: "05", label: "May" },
  { value: "06", label: "Jun" },
  { value: "07", label: "Jul" },
  { value: "08", label: "Aug" },
  { value: "09", label: "Sep" },
  { value: "10", label: "Oct" },
  { value: "11", label: "Nov" },
  { value: "12", label: "Dec" },
];

const DOB_YEARS = Array.from({ length: 81 }, (_, idx) => String(new Date().getFullYear() - idx));

function getDaysInDobMonth(month, year) {
  if (!month) return 31;
  const m = Number(month);
  const y = year ? Number(year) : 2000;
  return new Date(y, m, 0).getDate();
}

function PerkMark({ type }) {
  if (type === "gift") return <Check size={14} strokeWidth={2.6} />;
  if (type === "clock") return <Clock size={14} strokeWidth={2.2} />;
  if (type === "dot") return <span className="pam-perk-dot" />;
  return <span className="pam-perk-diamond" aria-hidden="true" />;
}

function formatDetailPrice(details, badge) {
  if (details?.isFree || details?.price === "Free") return "Free";
  const price = String(details?.price || "").trim();
  if (!price || price === "—") return badge || "";
  if (/^[₹]|free/i.test(price)) return price;
  return `₹ ${price}`;
}

const PublicApplyContext = createContext(null);

export function isCandidateLoggedIn() {
  try {
    const token = localStorage.getItem("token");
    const user = sessionStorage.getItem("user");
    return Boolean(token && user);
  } catch {
    return false;
  }
}

function formatLocation(item) {
  if (!item) return "NA";
  if (typeof item.city === "object" && item.city) {
    return [item.city.name, item.state?.name].filter(Boolean).join(", ") || "NA";
  }
  if (item.city || item.state) {
    return [item.city, item.state].filter(Boolean).join(", ") || "NA";
  }
  return item.location || "NA";
}

export function buildCourseApplyTarget(course, bucketUrl) {
  const id = course?._id || course?.id;
  const isFree = String(course?.courseFeeType || "").toLowerCase() === "free" || course?.isFree;
  const extra = Array.isArray(course?.sectorNames)
    ? course.sectorNames.filter(Boolean).join(", ")
    : course?.sector || course?.distance || course?.trainingMode || "";
  return {
    kind: "course",
    id,
    name: course?.name || "Course",
    image: course?.image || resolveMediaUrl(bucketUrl, course?.thumbnail) || THUMB_FALLBACK,
    location: formatLocation(course),
    extra,
    badge: isFree ? "Free Course" : course?.courseFeeType ? `${course.courseFeeType} Course` : "Course",
    applyPath: `/candidate/course/${id}?apply=1`,
  };
}

export function buildJobApplyTarget(job, bucketUrl) {
  const id = job?._id || job?.id;
  return {
    kind: "job",
    id,
    name: job?.title || job?.name || "Job",
    image:
      job?.jobVideoThumbnail ||
      job?.image ||
      resolveMediaUrl(bucketUrl, job?.thumbnail) ||
      THUMB_FALLBACK,
    location: formatLocation(job),
    extra: job?.displayCompanyName || job?._company?.name || job?.work || "",
    badge: job?.courseType === "coursejob" ? "Course + Jobs" : "Job",
    applyPath: `/candidate/job/${id}?apply=1`,
    ageMin: job?.ageMin ?? null,
    ageMax: job?.ageMax ?? null,
    qualificationId: job?._qualification?._id
      ? String(job._qualification._id)
      : (typeof job?._qualification === "string" ? job._qualification : ""),
    qualificationName: job?._qualification?.name || "",
    docs: (Array.isArray(job?.docsRequired) ? job.docsRequired : [])
      .filter((doc) => doc && doc.status !== false && doc.mandatory && (doc.Name || doc.name))
      .map((doc) => ({ _id: String(doc._id), name: doc.Name || doc.name })),
  };
}

export function usePublicApply() {
  const ctx = useContext(PublicApplyContext);
  const fallbackOpen = useCallback((target) => {
    if (!target?.applyPath) return;
    if (isCandidateLoggedIn()) {
      window.location.href = target.applyPath;
      return;
    }
    window.location.href = `/candidate/login?returnUrl=${encodeURIComponent(target.applyPath.replace(/\?apply=1$/, ""))}`;
  }, []);

  if (!ctx) return { openApply: fallbackOpen, closeApply: () => {}, target: null };
  return ctx;
}

export function PublicApplyProvider({ children }) {
  const [target, setTarget] = useState(null);

  const closeApply = useCallback(() => setTarget(null), []);

  const openApply = useCallback((nextTarget) => {
    if (!nextTarget?.applyPath) return;
    if (isCandidateLoggedIn()) {
      window.location.href = nextTarget.applyPath;
      return;
    }
    setTarget(nextTarget);
  }, []);

  return (
    <PublicApplyContext.Provider value={{ target, openApply, closeApply }}>
      {children}
      <PublicApplyModal />
    </PublicApplyContext.Provider>
  );
}

function ApplyIllustration() {
  return (
    <svg width="92" height="78" viewBox="0 0 92 78" fill="none" aria-hidden="true">
      <circle cx="74" cy="16" r="3" fill="#60A5FA" opacity="0.9" />
      <circle cx="58" cy="8" r="2" fill="#FBBF24" />
      <path d="M64 22l4 1.2-1.2 4-4-1.2L64 22z" fill="#FBBF24" />
      <rect x="28" y="10" width="42" height="54" rx="8" fill="#EEF4FF" stroke="#93C5FD" strokeWidth="2" />
      <rect x="36" y="6" width="26" height="10" rx="5" fill="#DBEAFE" stroke="#93C5FD" strokeWidth="2" />
      <rect x="36" y="26" width="18" height="4" rx="2" fill="#93C5FD" />
      <rect x="36" y="34" width="22" height="4" rx="2" fill="#BFDBFE" />
      <rect x="36" y="42" width="16" height="4" rx="2" fill="#BFDBFE" />
      <circle cx="62" cy="28" r="5" fill="#22C55E" />
      <path d="M59.6 28.2l1.6 1.6 3.2-3.4" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="18" y="34" width="10" height="36" rx="3" transform="rotate(-28 18 34)" fill="#2563EB" />
      <rect x="20" y="36" width="6" height="28" rx="2" transform="rotate(-28 20 36)" fill="#60A5FA" />
      <path d="M14 68l8-4 3 7-8 3-3-6z" fill="#1D4ED8" />
    </svg>
  );
}

function Field({ icon: Icon, invalid, children }) {
  return (
    <div className={`pam-field${invalid ? " is-invalid" : ""}`}>
      <span className="pam-field__icon">
        <Icon size={16} />
      </span>
      {children}
    </div>
  );
}

function PublicApplyModal() {
  const { target, closeApply } = usePublicApply();
  const backendUrl = process.env.REACT_APP_MIPIE_BACKEND_URL;
  const addressRef = useRef(null);
  const submittingRef = useRef(false);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [dob, setDob] = useState("");
  const [dobDay, setDobDay] = useState("");
  const [dobMonth, setDobMonth] = useState("");
  const [dobYear, setDobYear] = useState("");
  const [gender, setGender] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pincode, setPincode] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [qualifications, setQualifications] = useState([]);
  const [qualification, setQualification] = useState("");
  const [jobRules, setJobRules] = useState(null);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [docFiles, setDocFiles] = useState({});
  const [isNewUser, setIsNewUser] = useState(true);
  const [mobileChecked, setMobileChecked] = useState(false);
  const [checkingMobile, setCheckingMobile] = useState(false);
  const [mobileCheckError, setMobileCheckError] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [dobError, setDobError] = useState("");
  const [qualificationError, setQualificationError] = useState("");
  const [success, setSuccess] = useState("");
  const fieldCheckRef = useRef({ dob: 0, qualification: 0 });
  const [applied, setApplied] = useState(false);
  const [mobileTab, setMobileTab] = useState("apply");
  const [onboardedColleges, setOnboardedColleges] = useState([]);
  const [selectedCollegeId, setSelectedCollegeId] = useState("");
  const [collegeNotListed, setCollegeNotListed] = useState(false);
  const [openCollegeName, setOpenCollegeName] = useState("");
  const [openCollegeCity, setOpenCollegeCity] = useState("");
  const [openCollegeState, setOpenCollegeState] = useState("");
  const [openCollegeAddress, setOpenCollegeAddress] = useState("");
  const [openCollegeLat, setOpenCollegeLat] = useState("");
  const [openCollegeLng, setOpenCollegeLng] = useState("");
  const instituteNameRef = useRef(null);

  const resetForm = useCallback(() => {
    setFullName("");
    setEmail("");
    setMobile("");
    setOtp("");
    setDob("");
    setDobDay("");
    setDobMonth("");
    setDobYear("");
    setGender("");
    setAddress("");
    setCity("");
    setState("");
    setPincode("");
    setLatitude("");
    setLongitude("");
    setConfirmed(false);
    setQualification("");
    setSelectedCollegeId("");
    setCollegeNotListed(false);
    setOpenCollegeName("");
    setOpenCollegeCity("");
    setOpenCollegeState("");
    setOpenCollegeAddress("");
    setOpenCollegeLat("");
    setOpenCollegeLng("");
    setJobRules(null);
    setRulesLoading(false);
    setDocFiles({});
    setIsNewUser(true);
    setMobileChecked(false);
    setCheckingMobile(false);
    setMobileCheckError("");
    setOtpSent(false);
    setOtpVerified(false);
    setSendingOtp(false);
    setVerifying(false);
    setSubmitting(false);
    submittingRef.current = false;
    setError("");
    setDobError("");
    setQualificationError("");
    setSuccess("");
    setApplied(false);
  }, []);

  useEffect(() => {
    if (!target) return undefined;
    setMobileTab(target.openTab === "detail" ? "detail" : "apply");
    resetForm();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [target, resetForm]);

  const otpPassed = !OTP_ENABLED || otpVerified;
  const showProfileFields = Boolean(target) && otpPassed && mobileChecked && isNewUser;

  useEffect(() => {
    if (!target || !/^[6-9]\d{9}$/.test(mobile)) {
      setCheckingMobile(false);
      setMobileChecked(false);
      return undefined;
    }
    let cancelled = false;
    setCheckingMobile(true);
    setMobileChecked(false);
    setMobileCheckError("");
    const timer = window.setTimeout(async () => {
      try {
        const res = await axios.post(`${backendUrl}/api/checkCandidateMobile`, { mobile });
        if (cancelled) return;
        if (!res.data?.status) {
          const message = res.data?.message;
          setMobileCheckError(typeof message === "string" ? message : "Could not check this mobile number.");
          setMobileChecked(false);
          return;
        }
        setIsNewUser(Boolean(res.data.newUser));
        setMobileChecked(true);
        setMobileCheckError("");
      } catch (err) {
        if (cancelled) return;
        const message = err.response?.data?.message || "Could not check this mobile number.";
        setMobileCheckError(typeof message === "string" ? message : "Could not check this mobile number.");
        setMobileChecked(false);
      } finally {
        if (!cancelled) setCheckingMobile(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mobile, target, backendUrl]);

  useEffect(() => {
    if (!target) return undefined;
    let cancelled = false;
    axios.get(`${backendUrl}/api/educationslist`)
      .then((res) => {
        if (cancelled) return;
        const list = res.data?.data?.education;
        setQualifications(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setQualifications([]);
      });
    return () => {
      cancelled = true;
    };
  }, [target, backendUrl]);

  useEffect(() => {
    if (!target || target.kind !== "job" || !target.id) {
      setJobRules(null);
      return undefined;
    }
    let cancelled = false;
    setRulesLoading(true);
    axios.get(`${backendUrl}/api/jobApplyRules/${target.id}`)
      .then((res) => {
        if (cancelled) return;
        setJobRules(res.data?.status ? res.data.data : null);
      })
      .catch(() => {
        if (!cancelled) setJobRules(null);
      })
      .finally(() => {
        if (!cancelled) setRulesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target, backendUrl]);

  useEffect(() => {
    if (!target || target.kind !== "job") return undefined;
    let cancelled = false;
    axios.get(`${backendUrl}/api/onboarded-colleges`)
      .then((res) => {
        if (!cancelled) setOnboardedColleges(Array.isArray(res.data?.data) ? res.data.data : []);
      })
      .catch(() => {
        if (!cancelled) setOnboardedColleges([]);
      });
    return () => {
      cancelled = true;
    };
  }, [target, backendUrl]);

  useEffect(() => {
    if (!showProfileFields) return undefined;
    let autocomplete;
    let timer;
    let cancelled = false;
    const bind = () => {
      if (cancelled) return;
      if (!addressRef.current || !window.google?.maps?.places?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
        timer = window.setTimeout(bind, 200);
        return;
      }
      autocomplete = new window.google.maps.places.Autocomplete(addressRef.current, {
        types: ["geocode"],
        componentRestrictions: { country: "in" },
      });
      autocomplete.addListener("place_changed", () => {
        const place = autocomplete.getPlace();
        if (!isValidPlace(place)) return;
        const coordinates = getCoordinates(place);
        const addressData = parseAddressComponents(place);
        setAddress(addressData.fullAddress || place.formatted_address || "");
        setCity(addressData.city);
        setState(addressData.state);
        setPincode(addressData.pincode);
        setLatitude(String(coordinates[1] || ""));
        setLongitude(String(coordinates[0] || ""));
      });
    };
    bind();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (autocomplete && window.google?.maps?.event) {
        window.google.maps.event.clearInstanceListeners(autocomplete);
      }
    };
  }, [showProfileFields]);

  useEffect(() => {
    if (!collegeNotListed) return undefined;
    let autocomplete;
    let timer;
    let cancelled = false;
    const bind = () => {
      if (cancelled) return;
      if (!instituteNameRef.current || !window.google?.maps?.places) {
        timer = window.setTimeout(bind, 200);
        return;
      }
      autocomplete = new window.google.maps.places.Autocomplete(instituteNameRef.current, {
        types: ["establishment"],
        componentRestrictions: { country: "in" },
      });
      autocomplete.addListener("place_changed", () => {
        const place = autocomplete.getPlace();
        if (!place?.geometry?.location) return;
        const coordinates = getCoordinates(place);
        const addressData = parseAddressComponents(place);
        setOpenCollegeName(place.name || instituteNameRef.current.value || "");
        setOpenCollegeCity(addressData.city || "");
        setOpenCollegeState(addressData.state || "");
        setOpenCollegeAddress(addressData.fullAddress || place.formatted_address || "");
        setOpenCollegeLat(String(coordinates[1] || ""));
        setOpenCollegeLng(String(coordinates[0] || ""));
      });
    };
    bind();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (autocomplete && window.google?.maps?.event) {
        window.google.maps.event.clearInstanceListeners(autocomplete);
      }
    };
  }, [collegeNotListed]);

  if (!target) return null;

  const isCourse = target.kind !== "job";
  const details = target.details;
  const split = Boolean(details) && !applied;
  const validateMobile = () => /^[6-9]\d{9}$/.test(mobile);
  const validateEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());

  const persistSession = (loginRes) => {
    localStorage.setItem("token", loginRes.data.token);
    localStorage.setItem("name", loginRes.data.name || fullName);
    if (loginRes.data.user) sessionStorage.setItem("user", JSON.stringify(loginRes.data.user));
    if (loginRes.data.candidate) sessionStorage.setItem("candidate", JSON.stringify(loginRes.data.candidate));
  };

  const loginCandidate = async () => {
    const loginRes = await axios.post(`${backendUrl}/api/otpCandidateLogin`, { mobile });
    if (!loginRes.data?.status) {
      const err = new Error(loginRes.data?.message || "Login failed after verification.");
      err.skipLogin = true;
      throw err;
    }
    persistSession(loginRes);
    try {
      await axios.post(
        `${backendUrl}/candidate/verification`,
        { mobile, verified: true },
        { headers: { "x-auth": loginRes.data.token } }
      );
    } catch {
      // verification flag is best-effort; session is already created
    }
    await trackMetaConversion({ eventName: "Login", sourceUrl: window.location.href });
    return loginRes;
  };

  const handleSendOtp = async () => {
    setError("");
    setSuccess("");
    if (!validateMobile()) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }
    setSendingOtp(true);
    try {
      const res = await axios.post(`${backendUrl}/api/sendCandidateOtp`, { mobile });
      if (!res.data?.status && res.data?.message) {
        setError(typeof res.data.message === "string" ? res.data.message : "Failed to send OTP.");
        return;
      }
      setIsNewUser(Boolean(res.data?.newUser));
      setOtpSent(true);
      setOtpVerified(false);
      setOtp("");
      setSuccess("OTP sent to your mobile number.");
    } catch (err) {
      setError(err.response?.data?.message || "Failed to send OTP. Please try again.");
    } finally {
      setSendingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    setError("");
    setSuccess("");
    if (!validateMobile()) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }
    setSendingOtp(true);
    try {
      const res = await axios.post(`${backendUrl}/api/resendOTP`, { mobile });
      if (!res.data?.status) {
        const errorMsg = res.data?.message;
        setError(typeof errorMsg === "string" ? errorMsg : "Failed to resend OTP.");
        return;
      }
      setOtp("");
      setOtpVerified(false);
      setSuccess("OTP resent successfully.");
    } catch (err) {
      const errorMsg = err.response?.data?.message || err.message;
      setError(typeof errorMsg === "string" ? errorMsg : "Error resending OTP.");
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    setError("");
    setSuccess("");
    if (!otp || otp.length < 4) {
      setError("Please enter the OTP sent to your mobile number.");
      return;
    }
    setVerifying(true);
    try {
      const res = await axios.post(`${backendUrl}/api/verifyOtp`, { mobile, otp });
      if (!res.data?.status) {
        setError(res.data?.message || "Incorrect OTP. Please try again.");
        return;
      }
      setOtpVerified(true);
      setSuccess(
        isNewUser
          ? "Mobile number verified. Complete your details to continue."
          : "Mobile number verified. Submit your application."
      );
    } catch (err) {
      setError(err.response?.data?.message || "OTP verification failed.");
    } finally {
      setVerifying(false);
    }
  };

  const checkJobField = async (field, value) => {
    if (!target || target.kind !== "job" || !target.id || !value) return "";
    const res = await axios.post(`${backendUrl}/api/jobFieldCheck/${target.id}`, {
      field,
      dob: field === "dob" ? value : undefined,
      qualificationId: field === "qualification" ? value : undefined,
    });
    const message = typeof res.data?.message === "string" ? res.data.message : "";
    if (res.data?.status === false && !message) {
      throw new Error("Could not check this field.");
    }
    return message;
  };

  const handleDobChange = async (value) => {
    setDob(value);
    setDobError("");
    if (!value || target?.kind !== "job") return;
    const ticket = fieldCheckRef.current.dob + 1;
    fieldCheckRef.current.dob = ticket;
    try {
      const message = await checkJobField("dob", value);
      if (fieldCheckRef.current.dob === ticket) setDobError(message);
    } catch (err) {
      if (fieldCheckRef.current.dob === ticket) {
        setDobError(err.message || "Could not check age for this job.");
      }
    }
  };

  const handleDobPartChange = (part, rawValue) => {
    let nextDay = part === "day" ? rawValue : dobDay;
    const nextMonth = part === "month" ? rawValue : dobMonth;
    const nextYear = part === "year" ? rawValue : dobYear;

    const maxDays = getDaysInDobMonth(nextMonth, nextYear);
    if (nextDay && Number(nextDay) > maxDays) {
      nextDay = "";
    }

    setDobDay(nextDay);
    setDobMonth(nextMonth);
    setDobYear(nextYear);

    if (nextDay && nextMonth && nextYear) {
      handleDobChange(`${nextYear}-${nextMonth}-${nextDay}`);
    } else {
      fieldCheckRef.current.dob += 1;
      setDob("");
      setDobError("");
    }
  };

  const handleQualificationChange = async (value) => {
    setQualification(value);
    setQualificationError("");
    if (!value || target?.kind !== "job") return;
    const ticket = fieldCheckRef.current.qualification + 1;
    fieldCheckRef.current.qualification = ticket;
    try {
      const message = await checkJobField("qualification", value);
      if (fieldCheckRef.current.qualification === ticket) setQualificationError(message);
    } catch (err) {
      if (fieldCheckRef.current.qualification === ticket) {
        setQualificationError(err.message || "Could not check qualification for this job.");
      }
    }
  };

  const uploadMandatoryDocs = async () => {
    const docs = Array.isArray(jobRules?.docs) ? jobRules.docs : [];
    if (!docs.length || target?.kind !== "job") return;
    const token = localStorage.getItem("token");
    if (!token) {
      throw new Error("Application saved, but the documents could not be uploaded. Please log in and upload them.");
    }
    for (const doc of docs) {
      const file = docFiles[doc._id];
      const form = new FormData();
      form.append("file", file);
      form.append("docsId", doc._id);
      form.append("docsName", doc.name);
      form.append("jobId", target.id);
      await axios.post(`${backendUrl}/candidate/jobDocs/${target.id}`, form, {
        headers: { "x-auth": token },
      });
    }
  };

  const loginAndContinue = async ({ treatAsExisting = !isNewUser } = {}) => {
    const applyRes = await axios.post(`${backendUrl}/api/publicApply`, {
      mobile,
      kind: target.kind,
      id: target.id,
      source: "Website Apply",
      isNewUser: !treatAsExisting,
      collegeId: target.kind === "job" && !collegeNotListed ? selectedCollegeId : "",
      openCollege: target.kind === "job" && collegeNotListed ? {
        name: openCollegeName.trim(),
        latitude: openCollegeLat,
        longitude: openCollegeLng,
        city: openCollegeCity,
        state: openCollegeState,
        fullAddress: openCollegeAddress,
      } : undefined,
    });
    if (!applyRes.data?.status) {
      throw new Error(applyRes.data?.message || "Failed to submit application.");
    }

    try {
      await loginCandidate();
    } catch {
      // Session is optional; CRM lead is already saved, including role-3 user for existing numbers.
    }

    await uploadMandatoryDocs();

    // Meta standard event — must run on successful submit (not as a static script tag)
    if (localStorage.getItem("token")) {
      await trackMetaConversion({
        eventName: "SubmitApplication",
        sourceUrl: window.location.href,
      });
    } else {
      trackPixelEvent("SubmitApplication");
    }

    const successMessage = applyRes.data.message || "Application submitted successfully.";
    resetForm();
    setSuccess(successMessage);
    setApplied(true);
  };

  const submitExistingApplication = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError("");
    setSuccess("Submitting your application...");
    try {
      await loginAndContinue({ treatAsExisting: true });
    } catch (err) {
      const errorMsg = err.response?.data?.error || err.response?.data?.message || err.message;
      const message = typeof errorMsg === "string" ? errorMsg : "Something went wrong. Please try again.";
      if (/candidate not found|complete registration/i.test(message)) {
        setIsNewUser(true);
        setSuccess("Mobile number verified. Complete your details to continue.");
        setError("");
      } else {
        setError(message);
        setSuccess("");
      }
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (applied) return;
    if (!validateMobile()) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (checkingMobile || !mobileChecked) {
      setError(mobileCheckError || "Please wait while we check your mobile number.");
      return;
    }
    // OTP check is skipped while OTP_ENABLED is false.
    if (OTP_ENABLED && !otpVerified) {
      setError("Please verify the OTP before submitting.");
      return;
    }
    if (target.kind === "job") {
      if (rulesLoading) {
        setError("Checking this job's requirements...");
        return;
      }
      if (!jobRules) {
        setError("Could not load this job's requirements. Please close and try again.");
        return;
      }
      if (collegeNotListed && (!openCollegeName.trim() || !openCollegeLat || !openCollegeLng)) {
        setError("Please select your institute name from Google.");
        return;
      }
      const docs = Array.isArray(jobRules.docs) ? jobRules.docs : [];
      if (isNewUser) {
        let nextDobError = "";
        let nextQualificationError = "";
        if (!dob) {
          nextDobError = (dobDay || dobMonth || dobYear)
            ? "Please select day, month, and year for your date of birth."
            : "Please select your date of birth.";
        }
        if (!qualification) nextQualificationError = "Please select your qualification.";
        try {
          if (dob) nextDobError = await checkJobField("dob", dob);
          if (qualification) nextQualificationError = await checkJobField("qualification", qualification);
        } catch (err) {
          const message = err.message || "Could not check this job's requirements.";
          if (/qualification/i.test(message)) setQualificationError(message);
          else setDobError(message);
          return;
        }
        setDobError(nextDobError);
        setQualificationError(nextQualificationError);
        if (nextDobError || nextQualificationError) {
          const fieldId = nextDobError ? "pam-dob-field" : "pam-qualification-field";
          document.getElementById(fieldId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
          return;
        }
      }
      const missingDoc = docs.find((doc) => !docFiles[doc._id]);
      if (missingDoc) {
        setError(`Please upload ${missingDoc.name}.`);
        return;
      }
    }
    if (!isNewUser) {
      await submitExistingApplication();
      return;
    }
    if (!confirmed) {
      setError("Please confirm that the information is correct.");
      return;
    }

    if (isNewUser) {
      if (!fullName.trim()) {
        setError("Please enter your full name.");
        return;
      }
      if (fullName.trim().length > 30) {
        setError("Full name should be 30 characters or less.");
        return;
      }
      if (!email.trim() || !validateEmail(email)) {
        setError("Please enter a valid email address.");
        return;
      }
      if (!dob) {
        setDobError(
          (dobDay || dobMonth || dobYear)
            ? "Please select day, month, and year for your date of birth."
            : "Please select your date of birth."
        );
        document.getElementById("pam-dob-field")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        return;
      }
      if (!gender) {
        setError("Please select your gender.");
        return;
      }
      if (!qualification) {
        setQualificationError("Please select your qualification.");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (isNewUser) {
        const body = {
          name: fullName.trim(),
          mobile,
          sex: gender,
          email: email.trim(),
          dob,
          highestQualification: qualification,
          personalInfo: {
            currentAddress: {
              type: "Point",
              coordinates: [parseFloat(longitude) || 0, parseFloat(latitude) || 0],
              city,
              state,
              fullAddress: address,
              latitude: String(latitude),
              longitude: String(longitude),
            },
            permanentAddress: {
              type: "Point",
              coordinates: [parseFloat(longitude) || 0, parseFloat(latitude) || 0],
              city: city || "",
              state,
              fullAddress: address,
              latitude: String(latitude),
              longitude: String(longitude),
            },
          },
        };
        const refCode = localStorage.getItem("refCode");
        if (refCode) body.refCode = refCode;

        const registerRes = await axios.post(`${backendUrl}/candidate/register`, body);
        if (registerRes.data?.status !== "success") {
          const errorMsg = registerRes.data?.error;
          const errorText = typeof errorMsg === "string"
            ? errorMsg
            : errorMsg?.message || "Registration failed.";
          if (/email already exist/i.test(errorText)) {
            setError("This email is already registered. Apply with the mobile number linked to this email, or use a different email.");
            return;
          }
          if (/mobile already registered/i.test(errorText)) {
            await loginAndContinue({ treatAsExisting: true });
            return;
          }
          setError(errorText);
          return;
        }
        await trackMetaConversion({ eventName: "Signup", sourceUrl: window.location.href });
      }
      await loginAndContinue({ treatAsExisting: !isNewUser });
    } catch (err) {
      const errorMsg = err.response?.data?.error || err.response?.data?.message || err.message;
      const message = typeof errorMsg === "string" ? errorMsg : "Something went wrong. Please try again.";
      if (/age between|date of birth/i.test(message)) {
        setDobError(message);
        document.getElementById("pam-dob-field")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } else if (/qualification/i.test(message)) {
        setQualificationError(message);
        document.getElementById("pam-qualification-field")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } else {
        setError(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="pam-overlay" onClick={closeApply} role="presentation">
      <div
        className={`pam-card${split ? " is-split" : ""}${applied ? " is-applied" : ""}`}
        data-tab={split ? mobileTab : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={applied ? undefined : "pam-title"}
        aria-label={applied ? "Application status" : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="pam-close" onClick={closeApply} aria-label="Close">
          <X size={18} />
        </button>

        {applied ? (
          <div className="pam-applied-only" role="status">
            <div className="pam-alert pam-alert--ok">
              {success || "Application submitted successfully."}
            </div>
          </div>
        ) : (
        <>
        {split ? (
          <div className="pam-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "detail"}
              className={mobileTab === "detail" ? "is-active" : ""}
              onClick={() => setMobileTab("detail")}
            >
              View detail
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "apply"}
              className={mobileTab === "apply" ? "is-active" : ""}
              onClick={() => setMobileTab("apply")}
            >
              Apply
            </button>
          </div>
        ) : null}

        {split ? (
          <aside className="pam-detail">
            <img
              className="pam-detail__img"
              src={target.image || THUMB_FALLBACK}
              alt=""
              onError={(e) => {
                e.currentTarget.src = THUMB_FALLBACK;
              }}
            />
            <p className="pam-detail__kicker">{isCourse ? "Course details" : "Job details"}</p>
            <h2 id="pam-title">{target.name}</h2>
            <p className="pam-detail__meta">
              {target.location || "NA"}
              {target.extra ? ` | ${target.extra}` : ""}
            </p>
            {details.tag || target.badge ? <span className="pam-detail__tag">{details.tag || target.badge}</span> : null}
            {Array.isArray(details.perks) && details.perks.length ? (
              <ul className="pam-detail__perks">
                {details.perks.map((perk) => (
                  <li key={perk.text} className={`pam-perk pam-perk--${perk.type || "dot"}`}>
                    <PerkMark type={perk.type} />
                    <span>{perk.text}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {details.description ? <p className="pam-detail__desc">{details.description}</p> : null}
            <div className="pam-detail__price">
              <strong>{formatDetailPrice(details, target.badge)}</strong>
              {details.duration ? <span>{details.duration}</span> : null}
              {details.extraFee ? <span>{details.extraFee}</span> : null}
              {details.ratingCount ? <span>{details.ratingCount}</span> : null}
            </div>
          </aside>
        ) : (
          <>
            <div className="pam-head">
              <div>
                <h2 id="pam-title">Apply Now</h2>
                <p>
                  {isCourse
                    ? "Fill in your details to enroll in this course."
                    : "Fill in your details to apply for this job."}
                </p>
              </div>
              <ApplyIllustration />
            </div>

            <div className="pam-item">
              <img
                src={target.image || THUMB_FALLBACK}
                alt=""
                onError={(e) => {
                  e.currentTarget.src = THUMB_FALLBACK;
                }}
              />
              <div>
                <strong>{target.name}</strong>
                <span>
                  {target.location || "NA"}
                  {target.extra ? ` | ${target.extra}` : ""}
                </span>
                {target.badge ? <em>{target.badge}</em> : null}
              </div>
            </div>
          </>
        )}

        <div className={split ? "pam-register" : undefined}>
        {split ? (
          <div className="pam-head">
            <div>
              <h2>Register</h2>
              <p>
                {isCourse
                  ? "Fill in your details to enroll in this course."
                  : "Fill in your details to apply for this job."}
              </p>
            </div>
          </div>
        ) : null}

        <form className="pam-form" onSubmit={handleSubmit}>
          <label className="pam-line">
            <span>Mobile Number <i>*</i></span>
            <div className={`pam-mobile${OTP_ENABLED && !otpSent ? "" : " is-full"}`}>
              <Field icon={Phone}>
                <span className="pam-cc">+91</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="Enter mobile number"
                  value={mobile}
                  disabled={OTP_ENABLED && otpSent}
                  onChange={(e) => {
                    setMobile(e.target.value.replace(/\D/g, "").slice(0, 10));
                    setMobileChecked(false);
                    setMobileCheckError("");
                  }}
                />
              </Field>
              {/* OTP paused. Set OTP_ENABLED to true to show Send OTP again. */}
              {OTP_ENABLED && !otpSent ? (
                <button type="button" className="pam-otp-btn" onClick={handleSendOtp} disabled={sendingOtp}>
                  {sendingOtp ? "Sending..." : "Send OTP"}
                </button>
              ) : null}
            </div>
          </label>

          {OTP_ENABLED && otpSent ? (
            <label className="pam-line">
              <span>Enter OTP <i>*</i></span>
              <div className={`pam-mobile${otpVerified ? " is-full" : ""}`}>
                <Field icon={ShieldCheck}>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Enter 4-digit OTP"
                    value={otp}
                    disabled={otpVerified}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  />
                </Field>
                {!otpVerified ? (
                  <button
                    type="button"
                    className="pam-verify-btn"
                    onClick={handleVerifyOtp}
                    disabled={verifying}
                  >
                    {verifying ? "Verifying..." : "Verify"}
                  </button>
                ) : null}
              </div>
            </label>
          ) : null}

          {OTP_ENABLED && otpSent && !otpVerified ? (
            <button type="button" className="pam-resend-btn" onClick={handleResendOtp} disabled={sendingOtp}>
              {sendingOtp ? "Sending..." : "Resend OTP"}
            </button>
          ) : null}

          {checkingMobile ? <p className="pam-rules-note">Checking mobile number...</p> : null}
          {mobileCheckError ? <p className="pam-alert pam-alert--error">{mobileCheckError}</p> : null}
          {otpPassed && mobileChecked && !isNewUser ? (
            <p className="pam-rules-note">This number is already registered. Submit to apply with your existing profile.</p>
          ) : null}

          {showProfileFields ? (
          <>
          <label className="pam-line">
            <span>Full Name <i>*</i></span>
            <Field icon={User}>
              <input
                type="text"
                maxLength={30}
                placeholder="Enter your full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </Field>
          </label>

          <label className="pam-line">
            <span>Email Address <i>*</i></span>
            <Field icon={Mail}>
              <input
                type="email"
                placeholder="Enter your email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
          </label>

          <div className="pam-line" id="pam-dob-field" role="group" aria-labelledby="pam-dob-label">
            <span id="pam-dob-label">Date of Birth <i>*</i></span>
            <div className="pam-control">
              <div className="pam-dob-grid">
                <div className={`pam-select-wrap${dobError ? " is-invalid" : ""}`}>
                  <select
                    aria-label="Birth day"
                    value={dobDay}
                    onChange={(e) => handleDobPartChange("day", e.target.value)}
                  >
                    <option value="">Day</option>
                    {Array.from({ length: getDaysInDobMonth(dobMonth, dobYear) }, (_, idx) => {
                      const val = String(idx + 1).padStart(2, "0");
                      return (
                        <option key={val} value={val}>
                          {val}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className={`pam-select-wrap${dobError ? " is-invalid" : ""}`}>
                  <select
                    aria-label="Birth month"
                    value={dobMonth}
                    onChange={(e) => handleDobPartChange("month", e.target.value)}
                  >
                    <option value="">Month</option>
                    {DOB_MONTHS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={`pam-select-wrap${dobError ? " is-invalid" : ""}`}>
                  <select
                    aria-label="Birth year"
                    value={dobYear}
                    onChange={(e) => handleDobPartChange("year", e.target.value)}
                  >
                    <option value="">Year</option>
                    {DOB_YEARS.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {dobError ? <p className="pam-field-error" role="alert">{dobError}</p> : null}
            </div>
          </div>

          <label className="pam-line">
            <span>Gender <i>*</i></span>
            <div className="pam-select-wrap">
              <select value={gender} onChange={(e) => setGender(e.target.value)}>
                <option value="">Select gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </label>

          <label className="pam-line" id="pam-qualification-field">
            <span>Qualification <i>*</i></span>
            <div className="pam-control">
              <div className={`pam-select-wrap${qualificationError ? " is-invalid" : ""}`}>
                <select value={qualification} onChange={(e) => handleQualificationChange(e.target.value)}>
                  <option value="">Select qualification</option>
                  {qualifications.map((item) => (
                    <option key={item._id} value={item._id}>{item.name}</option>
                  ))}
                </select>
              </div>
              {qualificationError ? <p className="pam-field-error" role="alert">{qualificationError}</p> : null}
            </div>
          </label>

          <label className="pam-line">
            <span>Address</span>
            <Field icon={MapPin}>
              <input
                ref={addressRef}
                id="public-apply-address"
                type="text"
                placeholder="Enter your address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                autoComplete="off"
              />
            </Field>
          </label>
          </>
          ) : null}

          {otpPassed && mobileChecked && target.kind === "job" ? (
            <div className="pam-line">
              <span>College / School</span>
              <div className="pam-control">
                <CollegeSearchSelect
                  colleges={onboardedColleges}
                  value={collegeNotListed ? "" : selectedCollegeId}
                  disabled={collegeNotListed}
                  onChange={setSelectedCollegeId}
                  onNotListedChange={(checked) => {
                    setCollegeNotListed(checked);
                    if (checked) setSelectedCollegeId("");
                  }}
                />
                <label className="pam-check">
                  <input
                    type="checkbox"
                    checked={collegeNotListed}
                    onChange={(e) => {
                      setCollegeNotListed(e.target.checked);
                      if (e.target.checked) setSelectedCollegeId("");
                      if (!e.target.checked) {
                        setOpenCollegeName("");
                        setOpenCollegeCity("");
                        setOpenCollegeState("");
                        setOpenCollegeAddress("");
                        setOpenCollegeLat("");
                        setOpenCollegeLng("");
                      }
                    }}
                  />
                  <span>My college / school is not in the list</span>
                </label>
                {collegeNotListed ? (
                  <Field icon={MapPin}>
                    <input
                      ref={instituteNameRef}
                      id="public-apply-institute-name"
                      type="text"
                      placeholder="Institute Name"
                      value={openCollegeName}
                      onChange={(e) => {
                        setOpenCollegeName(e.target.value);
                        setOpenCollegeLat("");
                        setOpenCollegeLng("");
                      }}
                      autoComplete="off"
                    />
                  </Field>
                ) : null}
              </div>
            </div>
          ) : null}

          {otpPassed && mobileChecked && target.kind === "job" ? (
            <div className="pam-job-rules">
              {rulesLoading ? <p className="pam-rules-note">Checking this job's requirements...</p> : null}
              {Array.isArray(jobRules?.docs) && jobRules.docs.length ? (
                <div className="pam-docs">
                  <p>Upload the documents required for this job.</p>
                  {jobRules.docs.map((doc) => (
                    <label className="pam-line" key={doc._id}>
                      <span>{doc.name} <i>*</i></span>
                      <input
                        className="pam-file"
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          setDocFiles((prev) => ({ ...prev, [doc._id]: file }));
                        }}
                      />
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {showProfileFields ? (
          <>
          <label className="pam-check">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>I confirm that the above information is correct and I agree to be contacted.</span>
          </label>

          <button type="submit" className="pam-submit" disabled={submitting || applied}>
            {applied ? "Application submitted" : submitting ? "Submitting..." : "Submit Application"}
            <span aria-hidden="true">→</span>
          </button>
          </>
          ) : null}

          {otpPassed && mobileChecked && !isNewUser ? (
            <button type="submit" className="pam-submit" disabled={submitting || applied}>
              {applied ? "Application submitted" : submitting ? "Submitting..." : "Submit Application"}
              <span aria-hidden="true">→</span>
            </button>
          ) : null}

          {error ? <p className="pam-alert pam-alert--error">{error}</p> : null}
          {success ? <p className="pam-alert pam-alert--ok">{success}</p> : null}
        </form>

        <p className="pam-safe">
          <Lock size={13} /> Your data is safe with us
        </p>
        </div>
        </>
        )}
      </div>

      <style>{`
.pam-overlay {
  position: fixed;
  inset: 0;
  z-index: 20000;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 88px 12px 24px;
  overflow-y: auto;
}
.pam-card {
  width: min(460px, 100%);
  margin: 24px auto 40px;
  background: #fff;
  border-radius: 22px;
  box-shadow: 0 24px 80px rgba(15, 23, 42, 0.22);
  padding: 22px 22px 18px;
  position: relative;
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: var(--foc-text-base, 1rem);
  color: var(--foc-color-text, #0f172a);
}
.pam-card button,
.pam-card input,
.pam-card select,
.pam-card textarea {
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
}
.pam-card.is-split {
  width: min(980px, 100%);
  display: grid;
  grid-template-columns: minmax(260px, 360px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 0;
  padding: 0;
  margin: 0 auto;
  overflow: hidden;
  height: calc(100vh - 120px);
  max-height: calc(100vh - 120px);
}
.pam-overlay:has(.pam-card.is-split) {
  overflow: hidden;
  align-items: center;
}
.pam-detail {
  background: #f8fafc;
  border-right: 1px solid #e2e8f0;
  padding: 22px 20px 20px;
  overflow-y: auto;
  min-height: 0;
}
.pam-detail__img {
  width: 100%;
  height: 160px;
  object-fit: cover;
  border-radius: 14px;
  background: #dbeafe;
  display: block;
}
.pam-detail__kicker {
  margin: 14px 0 4px;
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--foc-cyan, #1ba7ff);
}
.pam-detail h2 {
  margin: 0;
  font-family: var(--foc-font-display), Orbitron, sans-serif;
  font-size: clamp(17px, 2vw, 20px);
  font-weight: 700;
  letter-spacing: 0.02em;
  line-height: var(--foc-leading-tight, 1.12);
  color: var(--foc-color-text, #061426);
}
.pam-detail__meta {
  margin: 6px 0 0;
  color: var(--foc-color-text-muted, #3e5876);
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.45;
}
.pam-detail__tag {
  display: inline-block;
  margin-top: 10px;
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 11px;
  font-weight: 600;
  color: #5f6570;
  background: #fff;
  border: 1px solid #d7dbe2;
  border-radius: 4px;
  padding: 3px 8px;
}
.pam-detail__perks {
  list-style: none;
  margin: 14px 0 0;
  padding: 0;
  display: grid;
  gap: 7px;
}
.pam-detail__perks li,
.pam-perk {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  padding-left: 0;
}
.pam-detail__perks li::before { content: none; }
.pam-perk svg,
.pam-perk-dot,
.pam-perk-diamond {
  flex: 0 0 auto;
  margin-top: 2px;
}
.pam-perk--gift { color: #1b8a3e; }
.pam-perk--clock { color: #0a8a86; }
.pam-perk--dot { color: var(--foc-color-text, #061426); }
.pam-perk--heritage { color: #b0892e; }
.pam-perk-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #4b5563;
  margin-top: 6px;
}
.pam-perk-diamond {
  width: 8px;
  height: 8px;
  background: #1a73e8;
  transform: rotate(45deg);
  margin-top: 5px;
  border-radius: 1px;
}
.pam-detail__desc {
  margin: 14px 0 0;
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.5;
  color: var(--foc-color-text-muted, #3e5876);
}
.pam-detail__price {
  margin-top: 16px;
  display: grid;
  gap: 2px;
}
.pam-detail__price strong {
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0;
  color: var(--foc-color-text, #061426);
}
.pam-detail__price span {
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 12px;
  font-weight: 500;
  color: var(--foc-color-text-muted, #3e5876);
}
.pam-register {
  padding: 22px 22px 18px;
  overflow-y: auto;
  min-height: 0;
}
.pam-card.is-split .pam-close {
  z-index: 2;
  background: #fff;
}
.pam-close {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 32px;
  height: 32px;
  border: 0;
  background: transparent;
  color: #64748b;
  border-radius: 999px;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.pam-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding-right: 28px;
}
.pam-head h2 {
  margin: 0;
  font-family: var(--foc-font-display), Orbitron, sans-serif;
  font-size: 1.2rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  line-height: var(--foc-leading-tight, 1.12);
  color: var(--foc-color-text, #061426);
}
.pam-head p {
  margin: 6px 0 0;
  color: var(--foc-color-text-muted, #3e5876);
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 0.85rem;
  font-weight: 400;
  line-height: 1.6;
  max-width: 280px;
}
.pam-register .pam-head p {
  max-width: none;
  white-space: nowrap;
}
.pam-line {
  display: flex !important;
  align-items: center;
  gap: 12px;
}
.pam-line > span {
  flex: 0 0 132px;
  white-space: nowrap;
}
.pam-line .pam-field,
.pam-line .pam-mobile,
.pam-line .pam-select-wrap,
.pam-line .pam-control {
  flex: 1;
  min-width: 0;
}
.pam-line:has(.pam-control) {
  align-items: flex-start;
}
.pam-line:has(.pam-control) > span {
  padding-top: 12px;
}
.pam-control {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.pam-field-error {
  display: block;
  margin: 6px 0 0;
  padding: 6px 8px;
  border-radius: 8px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.35;
  white-space: normal;
}
.pam-field.is-invalid,
.pam-select-wrap.is-invalid {
  border-color: #f87171;
  background-color: #fff7f7;
}
.pam-item {
  margin-top: 14px;
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 10px;
  border-radius: 16px;
  background: linear-gradient(180deg, #eef6ff 0%, #f7fbff 100%);
  border: 1px solid #e0edff;
}
.pam-item img {
  width: 58px;
  height: 58px;
  object-fit: cover;
  border-radius: 12px;
  background: #dbeafe;
}
.pam-item strong {
  display: block;
  font-size: 15px;
}
.pam-item span {
  display: block;
  color: #64748b;
  font-size: 12px;
  margin-top: 2px;
}
.pam-item em {
  display: inline-flex;
  margin-top: 6px;
  font-style: normal;
  font-size: 11px;
  color: #1d4ed8;
  background: #fff;
  border: 1px solid #bfdbfe;
  border-radius: 999px;
  padding: 2px 8px;
}
.pam-form {
  margin-top: 16px;
  display: grid;
  gap: 12px;
}
.pam-form label,
.pam-form .pam-line {
  display: grid;
  gap: 6px;
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--foc-color-text-muted, #3e5876);
}
.pam-line > span {
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.pam-form label i,
.pam-form .pam-line i {
  color: #ef4444;
  font-style: normal;
}
.pam-dob-grid {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr) minmax(0, 1.1fr);
  gap: 8px;
}
.pam-dob-grid .pam-select-wrap {
  padding: 0 10px;
  min-width: 0;
}
.pam-field, .pam-select-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #fff;
  padding: 0 12px;
  box-sizing: border-box;
}
.pam-field input, .pam-select-wrap select {
  border: 0;
  outline: none;
  width: 100%;
  background: transparent;
  font-size: 0.88rem;
  font-weight: 400;
  letter-spacing: 0;
  text-transform: none;
  color: var(--foc-color-text, #061426);
  min-height: 42px;
}
.pam-field__icon { color: #94a3b8; display: grid; place-items: center; flex: 0 0 auto; position: relative; z-index: 1; }
.pam-field gmp-place-autocomplete.focalyt-places-input {
  flex: 1 1 0% !important;
  width: 0 !important;
  min-width: 0 !important;
  max-width: 100% !important;
  margin-left: -40px !important;
  contain: inline-size;
  border: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
  border-radius: 0 !important;
  min-height: 42px;
}
.pam-field gmp-place-autocomplete::part(input) {
  flex: 1 1 auto !important;
  width: auto !important;
  min-width: 0 !important;
  max-width: 100% !important;
  box-sizing: border-box;
  overflow-x: auto;
  text-overflow: clip;
  background: transparent;
  border: 0;
}
.pam-field gmp-place-autocomplete::part(focus-ring) {
  opacity: 0 !important;
  border: 0 !important;
}
.pam-field gmp-place-autocomplete::part(prediction-list) {
  width: 100% !important;
  min-width: 0 !important;
  max-width: 100% !important;
  max-height: 180px;
  box-sizing: border-box;
  overflow-x: hidden;
  overflow-y: auto;
}
.pam-field gmp-place-autocomplete::part(prediction-item) {
  height: auto !important;
  overflow: visible !important;
  align-items: flex-start !important;
}
.pam-field gmp-place-autocomplete::part(prediction-item-main-text),
.pam-field gmp-place-autocomplete::part(prediction-item-secondary-text) {
  display: block !important;
  white-space: normal !important;
  overflow: visible !important;
  text-overflow: clip !important;
  line-height: 1.35;
}
.pam-cc {
  color: #64748b;
  font-size: 13px;
  font-weight: 600;
  padding-right: 8px;
  border-right: 1px solid #e2e8f0;
  white-space: nowrap;
}
.pam-mobile {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
}
.pam-mobile.is-full {
  grid-template-columns: 1fr;
}
.pam-resend-btn {
  justify-self: end;
  border: 0;
  background: transparent;
  color: #2563eb;
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  padding: 0;
}
.pam-resend-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.pam-otp-btn, .pam-verify-btn {
  border-radius: 12px;
  min-width: 96px;
  min-height: 44px;
  padding: 0 14px;
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.pam-otp-btn {
  border: 0;
  background: #2563eb;
  color: #fff;
}
.pam-verify-btn {
  border: 1px solid #2563eb;
  background: #fff;
  color: #2563eb;
}
.pam-otp-btn:disabled, .pam-verify-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.pam-select-wrap select {
  appearance: none;
  border: 0;
  background-color: transparent;
  background-image: linear-gradient(45deg, transparent 50%, #94a3b8 50%), linear-gradient(135deg, #94a3b8 50%, transparent 50%);
  background-position: calc(100% - 4px) center, calc(100% + 2px) center;
  background-size: 6px 6px, 6px 6px;
  background-repeat: no-repeat;
  padding-right: 16px;
}
.pam-check {
  display: flex !important;
  align-items: flex-start;
  gap: 10px;
  font-weight: 500 !important;
  color: #475569 !important;
}
.pam-check input { margin-top: 3px; }
.pam-control .pam-check {
  letter-spacing: 0;
  text-transform: none;
}
.pam-job-rules { display: flex; flex-direction: column; gap: 10px; margin: 8px 0 4px; }
.pam-rules-note, .pam-docs p { margin: 0; color: #64748b; font-size: 13px; }
.pam-docs { display: flex; flex-direction: column; gap: 10px; }
.pam-file {
  width: 100%;
  border: 1.5px solid #e2e8f0;
  border-radius: 10px;
  padding: 8px 10px;
  background: #f8fafc;
  font-size: 13px;
}
.pam-submit {
  width: 100%;
  border: 0;
  border-radius: 14px;
  min-height: 48px;
  color: #fff;
  font-family: var(--foc-font-sans), Inter, system-ui, sans-serif;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: linear-gradient(90deg, #3b82f6 0%, #7c3aed 100%);
}
.pam-submit:disabled { opacity: 0.7; cursor: not-allowed; }
.pam-safe {
  margin: 12px 0 0;
  text-align: center;
  color: #94a3b8;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.pam-alert { margin: 0 !important; font-size: 13px; border-radius: 10px; padding: 8px 12px !important; }
.pam-alert--error { background: #fef2f2; color: #b91c1c; }
.pam-alert--ok { background: #ecfdf5; color: #047857; }
.pam-overlay:has(.pam-card.is-applied) {
  align-items: center;
}
.pam-card.is-applied {
  padding: 20px 50px 20px 20px;
  margin: 0 auto;
}
.pam-card.is-applied .pam-close {
  top: 50%;
  right: 12px;
  transform: translateY(-50%);
}
.pam-applied-only .pam-alert--ok {
  font-size: 14px;
  font-weight: 500;
  padding: 10px 14px !important;
}
.pam-tabs { display: none; }
@media (max-width: 820px) {
  .pam-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    padding: 16px 16px 0;
  }
  .pam-tabs button {
    border: 1px solid #dbe3ee;
    background: #fff;
    color: #475569;
    border-radius: 999px;
    min-height: 40px;
    font-weight: 700;
    font-size: 14px;
    cursor: pointer;
  }
  .pam-tabs button.is-active {
    background: #2563eb;
    border-color: #2563eb;
    color: #fff;
  }
  .pam-card.is-split {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
    height: calc(100vh - 100px);
    max-height: calc(100vh - 100px);
  }
  .pam-card.is-split[data-tab="detail"] .pam-register { display: none; }
  .pam-card.is-split[data-tab="apply"] .pam-detail { display: none; }
  .pam-detail { border-right: 0; border-bottom: 0; max-height: none; }
}
@media (max-width: 520px) {
  .pam-card { padding: 18px 14px 14px; border-radius: 18px; }
  .pam-card.is-split { padding: 0; }
  .pam-head h2 { font-size: 1.05rem; }
  .pam-mobile { grid-template-columns: minmax(0, 1fr) auto; }
  .pam-otp-btn, .pam-verify-btn { min-width: 0; padding: 0 12px; }
  .pam-register { padding: 18px 14px 14px; }
  .pam-line { flex-direction: column; align-items: stretch; }
  .pam-line > span { flex-basis: auto; }
}
      `}</style>
    </div>,
    document.body
  );
}

export default PublicApplyModal;
