import React, { useState } from 'react';
const FTLAAS_STYLES = `
.ftl{
  font-family:var(--foc-font-display);
  background:var(--foc-color-surface);
  color:var(--foc-slate-900);
  overflow-x:hidden;
  position:relative;
  z-index:1;
  border-radius:20px;
  border:1px solid var(--foc-color-border-light);
  box-shadow:0 8px 32px rgba(15,23,42,.1),0 2px 8px rgba(15,23,42,.06);
  padding:1.75rem 2rem 2rem;
}
.ftl *{box-sizing:border-box;margin:0;}
.ftl-hero,.ftl-card,.ftl-card-sm,.ftl-snap,.ftl-prog,.ftl-pchip{background:var(--foc-color-surface);border:1px solid var(--foc-color-border-light);}
.ftl-hero{
  border-radius:16px;
  padding:1.5rem;
  margin-bottom:1.25rem;
  background:var(--foc-color-surface);
  box-shadow:0 2px 12px rgba(15,23,42,.05);
}
.ftl-badge{display:inline-flex;align-items:center;gap:5px;background:var(--foc-green-50);color:var(--foc-green-800);font-size:11px;font-weight:600;padding:3px 10px;border-radius:999px;margin-bottom:.75rem;}
.ftl-badge.college{background:var(--foc-purple-100);color:var(--foc-purple-900);}
.ftl-hero-grid{display:grid;grid-template-columns:1fr auto;gap:1.5rem;align-items:center;}
.ftl-h1{font-size:22px;font-weight:700;line-height:1.2;margin-bottom:.4rem;color:var(--foc-slate-900);}
.ftl-h1 span{color:var(--foc-brand-deep);}
.ftl-sub{font-size:13px;color:var(--foc-slate-500);line-height:1.65;margin-bottom:.9rem;max-width:620px;}
.ftl-row{display:flex;gap:8px;flex-wrap:wrap;}
.ftl-pill{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;background:var(--foc-color-bg-section);border:1px solid var(--foc-color-border-light);border-radius:8px;font-size:12px;font-weight:500;color:var(--foc-slate-800);}
.ftl-btn,.ftl-btn-lite{display:inline-flex;align-items:center;gap:5px;padding:9px 14px;border-radius:8px;font-family:var(--foc-font-display);font-size:13px;cursor:pointer;transition:.2s;white-space:nowrap;}
.ftl-btn{background:linear-gradient(90deg,var(--foc-cyan),var(--foc-magenta));color:var(--foc-color-text-inverse);border:none;font-weight:600;text-shadow:0 1px 2px rgba(0,0,0,.35);box-shadow:0 14px 34px rgba(27,167,255,.18);}
.ftl-btn:hover{transform:translateY(-2px);box-shadow:0 18px 46px rgba(255,45,170,.16);}
.ftl-btn-lite{background:transparent;color:var(--foc-color-text-body);border:1px solid var(--foc-color-border-light);font-weight:500;}
.ftl-btn-lite:hover{border-color:var(--foc-brand-deep);color:var(--foc-brand-deep);}
.ftl-hex-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;}
.ftl-hex{aspect-ratio:1;display:flex;flex-direction:column;align-items:center;justify-content:center;border:1px solid var(--foc-color-border-light);border-radius:12px;padding:8px 6px;text-align:center;}
.ftl-hex-lbl{font-size:10px;font-weight:600;color:var(--foc-slate-500);margin-top:4px;line-height:1.2;}
.ftl-inst-tabs{display:flex;gap:8px;margin-bottom:1.25rem;}
.ftl-inst-tab{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;padding:12px 16px;border:1px solid var(--foc-color-border-light);border-radius:12px;font-family:var(--foc-font-sans);font-size:13px;font-weight:600;color:var(--foc-color-text-subtle);cursor:pointer;background:var(--foc-color-surface);transition:all .15s;}
.ftl-inst-tab.on{border-color:var(--foc-brand-deep);color:var(--foc-brand-deep);background:var(--foc-purple-50);}
.ftl-sub-tabs{display:flex;border-bottom:1px solid var(--foc-color-border-light);margin-bottom:1.25rem;overflow-x:auto;scrollbar-width:none;}
.ftl-sub-tabs::-webkit-scrollbar{display:none;}
.ftl-sub-tab{flex-shrink:0;padding:10px 18px;border:none;background:transparent;font-family:var(--foc-font-sans);font-size:12px;font-weight:600;color:var(--foc-color-text-subtle);cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px;white-space:nowrap;}
.ftl-sub-tab.on{color:var(--foc-brand-deep);border-bottom-color:var(--foc-brand-deep);}
.ftl-inst-head{display:flex;align-items:center;justify-content:space-between;gap:1.25rem;margin-bottom:1rem;}
.ftl-inst-head-main{flex:1;min-width:0;}
.ftl-inst-head-main h2{font-size:18px;font-weight:700;margin-bottom:.3rem;color:var(--foc-slate-900);line-height:1.25;}
.ftl-inst-head-main .ftl-sub{margin-bottom:0;}
.ftl-inst-head-cta{flex-shrink:0;align-self:center;}
.ftl-inst-head-cta .btn-primary{white-space:nowrap;}
@media (max-width:768px){
  .ftl-inst-head{flex-direction:column;align-items:stretch;}
  .ftl-inst-head-cta{align-self:flex-start;}
}
.ftl-main-layout{display:grid;grid-template-columns:1fr 230px;gap:1.25rem;align-items:start;}
.ftl-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}
.ftl-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;}
.ftl-grid-6{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;}
.ftl-card{border-radius:12px;padding:1rem;}
.ftl-card-sm,.ftl-prog,.ftl-pchip{border-radius:8px;padding:.75rem;}
.ftl-ico{width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;flex-shrink:0;}
.ftl-card-head{display:flex;align-items:center;gap:8px;margin-bottom:8px;}
.ftl-card-h3{font-size:13px;font-weight:600;color:var(--foc-slate-900);}
.ftl-card-p,.ftl-list-item{font-size:12px;color:var(--foc-slate-500);line-height:1.55;}
.ftl-list{display:flex;flex-direction:column;gap:5px;}
.ftl-list-item{display:flex;align-items:flex-start;gap:8px;}
.ftl-dot{width:5px;height:5px;border-radius:50%;background:var(--foc-brand-deep);flex-shrink:0;margin-top:7px;}
.ftl-check{color:var(--foc-green);font-weight:700;flex-shrink:0;}
.ftl-snap{border-radius:12px;padding:1rem;position:sticky;top:8px;}
.ftl-snap-title,.ftl-sec-head{font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--foc-slate-400);margin-bottom:.75rem;}
.ftl-sec-head{font-size:11px;display:flex;align-items:center;gap:8px;}
.ftl-sec-head::after{content:'';flex:1;height:1px;background:var(--foc-color-bg-section);}
.ftl-snap-row{display:flex;align-items:center;gap:9px;padding:7px 0;border-bottom:1px solid var(--foc-color-bg-section);}
.ftl-snap-row:last-child{border-bottom:none;}
.ftl-snap-num{font-size:17px;font-weight:700;line-height:1;}
.ftl-snap-lbl{font-size:11px;color:var(--foc-color-text-subtle);line-height:1.3;}
.ftl-process{display:grid;background:var(--foc-color-surface);border:1px solid var(--foc-color-border-light);border-radius:12px;overflow:hidden;margin-bottom:1.25rem;}
.ftl-step{padding:.9rem .75rem;text-align:center;border-right:1px solid var(--foc-color-bg-section);}
.ftl-step:last-child{border-right:none;}
.ftl-step-top{display:flex;align-items:center;justify-content:center;gap:5px;margin-bottom:6px;}
.ftl-step-num{font-size:10px;color:var(--foc-slate-400);font-weight:600;}
.ftl-step h4{font-size:11px;font-weight:600;color:var(--foc-slate-900);margin-bottom:3px;}
.ftl-step p{font-size:10px;color:var(--foc-color-text-subtle);line-height:1.4;}
.ftl-prog{text-align:center;}
.ftl-prog-label{font-size:11px;font-weight:600;color:var(--foc-slate-900);margin-bottom:2px;}
.ftl-prog-sub{font-size:10px;color:var(--foc-color-text-subtle);line-height:1.3;}
.ftl-ticker{display:flex;background:var(--foc-color-bg-muted);border:1px solid var(--foc-color-border-light);border-radius:10px;overflow:hidden;margin-bottom:1.25rem;}
.ftl-ticker-item{display:flex;align-items:center;gap:6px;padding:9px 12px;border-right:1px solid var(--foc-color-border-light);font-size:11px;color:var(--foc-slate-500);flex:1;justify-content:center;white-space:nowrap;}
.ftl-partner-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:7px;margin-bottom:1.25rem;}
.ftl-pchip{display:flex;align-items:center;gap:8px;padding:8px 10px;}
.ftl-pi{width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;flex-shrink:0;}
.ftl-pn{font-size:11px;font-weight:500;color:var(--foc-color-text-body);line-height:1.3;}
.ftl-cta{background:#3C3489;border-radius:12px;padding:1.25rem 1.5rem;display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;margin-top:1.25rem;}
.ftl-cta-badge{display:inline-flex;align-items:center;gap:5px;background:rgba(255,255,255,.12);color:#e0d9ff;font-size:10px;padding:3px 9px;border-radius:999px;margin-bottom:6px;}
.ftl-cta-h{font-size:16px;font-weight:700;color:var(--foc-color-text-inverse);margin-bottom:3px;}
.ftl-cta-sub{font-size:12px;color:#a8a0e8;}
@media(max-width:1100px){.ftl-main-layout{grid-template-columns:1fr;}.ftl-snap{position:static;}.ftl-grid-6{grid-template-columns:repeat(3,1fr);}.ftl-hex-grid{grid-template-columns:repeat(3,1fr);}}
@media(max-width:768px){.ftl{padding:0.25rem 1rem 1.5rem;border-radius:16px;}.ftl-hero-grid{grid-template-columns:1fr;}.ftl-hex-grid{grid-template-columns:repeat(3,1fr);max-width:100%;}.ftl-grid-2{grid-template-columns:1fr;}.ftl-grid-3{grid-template-columns:1fr 1fr;}.ftl-grid-6{grid-template-columns:repeat(2,1fr);}.ftl-inst-tabs{flex-direction:row;flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;scroll-snap-type:x proximity;scrollbar-width:thin;scrollbar-color:#cbd5e1 transparent;padding-bottom:8px;margin-left:-4px;margin-right:-4px;padding-left:4px;padding-right:4px;}.ftl-inst-tabs::-webkit-scrollbar{height:4px;}.ftl-inst-tabs::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:4px;}.ftl-inst-tab{flex:0 0 auto;white-space:nowrap;scroll-snap-align:start;padding:11px 14px;font-size:12px;}.ftl-ticker{flex-wrap:wrap;}.ftl-ticker-item{flex:1 1 45%;border:none;border-bottom:1px solid var(--foc-color-border-light);}}
@media(max-width:480px){.ftl-grid-3{grid-template-columns:1fr;}.ftl-grid-6{grid-template-columns:1fr 1fr;}.ftl-process{grid-template-columns:1fr !important;}.ftl-step{border-right:none;border-bottom:1px solid var(--foc-color-bg-section);}}
`;

const FTLAAS_DATA = {
  school: {
    badge: "FTLaaS for Schools",
    title: "for Schools",
    accent: "var(--foc-green)",
    intro: "Transform your school into a future ready learning hub with our subscription-based model that brings advanced technology education to every student.",
    stats: [["5,000+", "Students impacted"], ["100+", "Schools connected"]],
    ticker: [["🖐️", "Hands-on learning"], ["💡", "Innovation exposure"], ["🔗", "Industry connect"], ["🎓", "Certified programs"], ["📈", "Scalable & affordable"]],
    overview: [
      ["💡", "var(--foc-purple-100)", "Access to emerging technologies", "AI, Robotics & IoT learning exposure for every student across all grades."],
      ["🖐️", "var(--foc-green-50)", "Hands-on practical learning", "Project-based experiential learning ecosystem aligned to real-world skills."],
      ["👩‍🏫", "var(--foc-blue-50)", "Teacher empowerment", "Quarterly Training of Trainers support with resources and manuals."],
      ["📖", "var(--foc-green-50)", "Curriculum integration", "Integrated with school academic structure and NEP 2020 framework."],
      ["🏅", "var(--foc-amber-50)", "Certifications & competitions", "Student and teacher certification pathways with inter-school competitions."],
      ["💰", "var(--foc-purple-100)", "Flexible subscription model", "Affordable and scalable implementation options for all school types."],
    ],
    labs: [
      ["🧠", "var(--foc-purple-100)", "AI Labs", ["AI Fundamentals", "Machine Learning Basics", "AI Projects & Applications"]],
      ["🤖", "var(--foc-green-50)", "Robotics Labs", ["Sensor-based Robotics", "Automation Kits", "Coding & Hardware Integration"]],
      ["📡", "var(--foc-blue-50)", "IoT Labs", ["Smart Devices", "IoT Systems", "Connected Technology Learning"]],
      ["🔬", "var(--foc-green-50)", "STEM Innovation Labs", ["Innovation-based Experimentation", "Practical Science-Tech Ecosystem"]],
      ["🚁", "var(--foc-amber-50)", "Drone Technology", ["Drone Assembly", "Flying Concepts", "Future Mobility Exposure"]],
      ["👩‍🏫", "var(--foc-purple-100)", "Teacher Empowerment", ["Quarterly TTT support", "Certification & competitions", "Innovation exposure"]],
    ],
    snap: [
      ["👩‍🎓", "var(--foc-purple-100)", "var(--foc-brand-deep)", "5,000+", "Students impacted"],
      ["🔬", "var(--foc-green-50)", "var(--foc-green)", "25+", "Future tech labs deployed"],
      ["🏫", "var(--foc-blue-50)", "var(--foc-blue-700)", "100+", "Schools connected"],
      ["📍", "var(--foc-amber-50)", "var(--foc-orange-800)", "Multiple", "Punjab · Haryana · Chandigarh · UP & more"],
      ["🤝", "var(--foc-green-50)", "var(--foc-green-800)", "Strong", "Industry · Academic · CSR partnerships"],
    ],
    process: [
      ["01", "📋", "var(--foc-purple-100)", "Select your plan", "Choose the right plan as per your school strength & needs."],
      ["02", "📅", "var(--foc-blue-50)", "Academic alignment", "We align the program with your academic calendar."],
      ["03", "👩‍🏫", "var(--foc-green-50)", "Teacher training", "Quarterly training for teachers to stay future-tech ready."],
      ["04", "📦", "var(--foc-amber-50)", "Project kit delivery", "Provision of project kits & learning resources to students."],
      ["05", "🎧", "var(--foc-purple-100)", "Continuous support", "Ongoing support, mentoring, audits & innovation opportunities."],
    ],
    program: [
      ["📚", "24 sessions annually", "Structured across 4 quarters"],
      ["🖥️", "Theory + demonstration", "Concept learning made easy"],
      ["🔧", "Practical sessions", "Hands-on activities & experiments"],
      ["📢", "Show & tell", "Quarterly student presentations"],
      ["🏆", "Project exhibitions", "At PTM & inter-school events"],
      ["🎓", "Assessments & certification", "Evaluate. Certify. Recognize."],
    ],
    approach: ["Experiential & project-based learning", "Industry exposure & real-world applications", "Innovation challenges & hackathons", "Quarterly teacher enablement (TTT)", "Integrated LMS & digital support", "Subscription-based scalable model"],
    outcomes: ["Build curiosity & innovative thinking in students", "Future-ready skills from an early age", "Improved STEM participation & results", "School recognized as Future Ready institution", "Teacher confidence with emerging technologies", "Parent & community engagement through exhibitions"],
    partners: [["DP", "var(--foc-blue-50)", "var(--foc-blue-700)", "Delhi Public School"], ["DA", "var(--foc-purple-100)", "var(--foc-brand-deep)", "DAV Group of Schools"], ["RI", "var(--foc-green-50)", "var(--foc-green)", "Ryan International School"], ["30+", "var(--foc-amber-50)", "var(--foc-orange-800)", "Leading schools across Punjab & Haryana"], ["++", "var(--foc-green-50)", "var(--foc-green-800)", "And many more..."]],
    geo: ["Punjab", "Haryana", "Chandigarh", "Rajasthan", "Delhi & NCR · Uttar Pradesh & more"],
    types: ["Government schools (Classes 2-12)", "Private CBSE & ICSE schools", "International & IB schools", "CSR-backed educational institutions"],
    cta: "Become a future ready school",
  },
  college: {
    badge: "FTLaaS for Colleges & Universities",
    title: "for Colleges & Universities",
    accent: "var(--foc-brand-deep)",
    intro: "Empower your campus with next-generation technology labs, industry-aligned training and innovation-driven learning through our flexible subscription model.",
    stats: [["10,000+", "Students impacted"], ["75+", "Colleges & universities connected"]],
    ticker: [["🏭", "Industry-aligned curriculum"], ["🖐️", "Hands-on & experiential"], ["🔭", "Innovation & research"], ["🎓", "Certifications & internships"], ["💰", "Scalable & cost effective"]],
    overview: [
      ["🏭", "var(--foc-purple-100)", "Industry aligned curriculum", "Curriculum designed with industry experts and sector skill councils."],
      ["🔭", "var(--foc-green-50)", "Research & innovation", "Promote innovation, projects & startups through hands-on learning."],
      ["🎓", "var(--foc-blue-50)", "Certification & placement", "Enhance employability with industry-recognized certifications & skills."],
      ["🖐️", "var(--foc-green-50)", "Hands-on & experiential", "Advanced lab kits, project resources & real-world tech exposure."],
      ["🤝", "var(--foc-amber-50)", "Industry connect & expert talks", "Guest lectures, industry visits and employer engagement activities."],
      ["💰", "var(--foc-purple-100)", "Scalable & cost effective", "Flexible subscription plans for institutions of all sizes."],
    ],
    labs: [
      ["🧠", "var(--foc-purple-100)", "AI & ML Labs", ["Deep Learning Concepts", "Data Science Projects", "AI Application Development"]],
      ["🤖", "var(--foc-green-50)", "Advanced Robotics", ["Industrial Automation", "Robotic Programming", "Manufacturing Simulation"]],
      ["📡", "var(--foc-blue-50)", "IoT Systems", ["Smart Connected Devices", "Industrial IoT", "Edge Computing Basics"]],
      ["🔭", "var(--foc-green-50)", "Innovation Labs", ["Research & Innovation", "Startup Incubation", "Industry Projects"]],
      ["🚁", "var(--foc-amber-50)", "Drone Technology", ["Advanced Drone Systems", "Aerial Data Collection", "Agriculture & Surveillance"]],
      ["🏭", "var(--foc-purple-100)", "Industry Alignment", ["Curriculum by industry experts", "Certifications & internships", "Placement support"]],
    ],
    snap: [
      ["👩‍🎓", "var(--foc-purple-100)", "var(--foc-brand-deep)", "10,000+", "Students impacted"],
      ["🔬", "var(--foc-green-50)", "var(--foc-green)", "50+", "Future tech labs deployed"],
      ["🏛️", "var(--foc-blue-50)", "var(--foc-blue-700)", "75+", "Colleges & universities"],
      ["📍", "var(--foc-amber-50)", "var(--foc-orange-800)", "Multiple", "Punjab · Haryana · Delhi · Rajasthan · UP & more"],
      ["🏭", "var(--foc-green-50)", "var(--foc-green-800)", "Industry", "Collaborations with leading industries & orgs"],
    ],
    process: [
      ["01", "📋", "var(--foc-purple-100)", "Select your plan", "Choose the plan that suits your institution's needs."],
      ["02", "📅", "var(--foc-blue-50)", "Academic alignment", "We align the program with your academic structure."],
      ["03", "👩‍🏫", "var(--foc-green-50)", "Faculty training", "Quarterly training for faculty & resource support."],
      ["04", "📦", "var(--foc-amber-50)", "Project kit delivery", "Delivery of advanced kits & lab resources to campus."],
      ["05", "🎧", "var(--foc-purple-100)", "Continuous support", "Ongoing mentoring, technical support & innovation ecosystem."],
    ],
    program: [
      ["📚", "Industry-aligned sessions", "Designed with sector experts"],
      ["🖥️", "Theory + case studies", "Industry-oriented concepts"],
      ["🔧", "Lab & practical sessions", "Hands-on advanced lab time"],
      ["🔭", "Research & innovation", "Projects, hackathons & startups"],
      ["🏆", "Tech exhibitions", "Showcase to industry & judges"],
      ["🎓", "Certifications & internships", "Evaluate. Certify. Place."],
    ],
    approach: ["Industry-aligned curriculum design", "Research & innovation support", "Certification & placement pathways", "Hackathons, projects & startup exposure", "Faculty resource & training support", "Advanced lab kits & resources"],
    outcomes: ["Industry-ready graduates with practical skills", "Improved placement rates & career outcomes", "Student innovation & startup culture", "College ranked as innovation hub", "Faculty upskilled with emerging technologies", "Strong industry & CSR partnerships"],
    partners: [["CU", "var(--foc-amber-50)", "var(--foc-orange-800)", "Chitkara University"], ["PC", "var(--foc-green-50)", "var(--foc-green-800)", "PCTE Group of Institutes"], ["II", "var(--foc-purple-100)", "var(--foc-brand-deep)", "IIT Ropar (Partner)"], ["75+", "var(--foc-blue-50)", "var(--foc-blue-700)", "Colleges & universities connected"], ["++", "var(--foc-green-50)", "var(--foc-green)", "And many more..."]],
    geo: ["Punjab", "Haryana", "Chandigarh", "Delhi & NCR", "Rajasthan · Uttar Pradesh & more"],
    types: ["Engineering & technical colleges", "Universities - Arts, Science, Commerce", "Polytechnics & ITIs", "Deemed & autonomous institutions"],
    cta: "Partner with Focalyt",
  },
};

function FTLaaSSection() {
  const [inst, setInst] = useState("school");
  const [subTab, setSubTab] = useState("overview");
  const data = FTLAAS_DATA[inst];
  const isSchool = inst === "school";
  const subTabs = [
    ["overview", "Overview"],
    ["labs", "What We Offer"],
    ["process", "Our Process"],
    ["program", "Program Structure"],
    ["approach", "Our Approach"],
    // ["partners", "Partner Institutions"],
  ];

  return (
    <>
      <style>{FTLAAS_STYLES}</style>
      <div className="ftl">
      <div className="section-head">
              <div className="sh2">
                Future Technology Lab
                <br />
                <span className="red">As a Service (FTLaaS)</span>
              </div>
              </div>
        <div className="ftl-hero">
          <div className="ftl-badge">✓ Integrated with NEP 2020</div>
          <div className="ftl-hero-grid">
            <div>
              <h1 className="ftl-h1"></h1>
              <p className="ftl-sub">Focalyt&apos;s FTLaaS enables schools and colleges to implement immersive AI, Robotics, IoT, and STEM learning ecosystems through a scalable subscription-based model.</p>
              <div className="ftl-row" style={{ marginBottom: "1rem" }}>
                {[["🧠", "AI"], ["🤖", "Robotics"], ["📡", "IoT"], ["🚁", "Drones"], ["🔬", "STEM Labs"]].map(([ico, label]) => <div key={label} className="ftl-pill"><span>{ico}</span>{label}</div>)}
              </div>
              <div className="ftl-row">
                {/* <button type="button" className="ftl-btn">→ Explore Programs</button> */}
                {/* <button type="button" className="ftl-btn-lite" data-bs-toggle="modal" data-bs-target="#partnerModal">📅 Book a Demo</button> */}
              </div>
            </div>
            <div className="ftl-hex-grid">
              {[["🧠", "AI", "var(--foc-purple-100)"], ["🤖", "Robotics", "var(--foc-green-50)"], ["📡", "IoT", "var(--foc-blue-50)"], ["🚁", "Drones", "var(--foc-amber-50)"], ["🔬", "STEM", "#fce7f3"], ["💡", "Innovation", "var(--foc-purple-100)"]].map(([ico, label, bg]) => (
                <div key={label} className="ftl-hex" style={{ background: bg }}><div style={{ fontSize: 20 }}>{ico}</div><div className="ftl-hex-lbl">{label}</div></div>
              ))}
            </div>
          </div>
        </div>

        <div className="ftl-inst-tabs">
          <button type="button" className={`ftl-inst-tab${inst === "school" ? " on" : ""}`} onClick={() => { setInst("school"); setSubTab("overview"); }}>🏫 FTLaaS for Schools</button>
          <button type="button" className={`ftl-inst-tab${inst === "college" ? " on" : ""}`} onClick={() => { setInst("college"); setSubTab("overview"); }}>🏛️ FTLaaS for Colleges & Universities</button>
        </div>

        <div className="ftl-inst-head">
          <div className="ftl-inst-head-main">
            <div className={`ftl-badge${isSchool ? "" : " college"}`}>✓ {data.badge}</div>
            <h2>
              Future Technology Lab as a Service — <span style={{ color: data.accent }}>{data.title}</span>
            </h2>
            <p className="ftl-sub">{data.intro}</p>
          </div>
          <div className="ftl-inst-head-cta">
            <button type="button" className="btn-primary" data-bs-toggle="modal" data-bs-target="#partnerModal">
              🤝 Partner With Us
            </button>
          </div>
        </div>

        <div className="ftl-sub-tabs">
          {subTabs.map(([id, label]) => <button key={id} type="button" className={`ftl-sub-tab${subTab === id ? " on" : ""}`} onClick={() => setSubTab(id)}>{label}</button>)}
        </div>

        {subTab === "overview" && (
          <>
            <div className="ftl-ticker">{data.ticker.map(([ico, label]) => <div key={label} className="ftl-ticker-item"><span>{ico}</span>{label}</div>)}</div>
            <div className="ftl-grid-3" style={{ marginBottom: "1rem" }}>
              {data.overview.map(([ico, bg, title, desc]) => (
                <div key={title} className="ftl-card">
                  <div className="ftl-card-head"><div className="ftl-ico" style={{ background: bg }}><span style={{ fontSize: 16 }}>{ico}</span></div><span className="ftl-card-h3">{title}</span></div>
                  <p className="ftl-card-p">{desc}</p>
                </div>
              ))}
            </div>
            <div className="ftl-grid-2">
              {data.stats.map(([value, label], idx) => (
                <div key={label} className="ftl-card" style={{ textAlign: "center" }}>
                  <div style={{ fontSize: 28, fontWeight: 700, color: idx === 0 ? "var(--foc-brand-deep)" : "var(--foc-green)", marginBottom: 4 }}>{value}</div>
                  <div style={{ fontSize: 12, color: "var(--foc-color-text-subtle)" }}>{label}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {subTab === "labs" && (
          <div className="ftl-main-layout">
            <div>
              <div className="ftl-sec-head">Lab types we offer</div>
              <div className="ftl-grid-2">
                {data.labs.map(([ico, bg, title, items]) => (
                  <div key={title} className="ftl-card">
                    <div className="ftl-card-head"><div className="ftl-ico" style={{ background: bg }}><span style={{ fontSize: 16 }}>{ico}</span></div><span className="ftl-card-h3">{title}</span></div>
                    <div className="ftl-list">{items.map((item) => <div key={item} className="ftl-list-item"><span className="ftl-dot" />{item}</div>)}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="ftl-snap">
              <div className="ftl-snap-title">Impact Snapshot</div>
              {data.snap.map(([ico, bg, col, num, lbl]) => (
                <div key={lbl} className="ftl-snap-row">
                  <div className="ftl-ico" style={{ background: bg }}><span style={{ fontSize: 15 }}>{ico}</span></div>
                  <div><div className="ftl-snap-num" style={{ color: col }}>{num}</div><div className="ftl-snap-lbl">{lbl}</div></div>
                </div>
              ))}
              <button type="button" className="ftl-btn" style={{ width: "100%", justifyContent: "center", fontSize: 12, marginTop: ".75rem" }}>{data.cta} →</button>
            </div>
          </div>
        )}

        {subTab === "process" && (
          <>
            <div className="ftl-sec-head">Our simple process</div>
            <div className="ftl-process" style={{ gridTemplateColumns: `repeat(${data.process.length},1fr)` }}>
              {data.process.map(([num, ico, bg, title, desc]) => (
                <div key={num} className="ftl-step">
                  <div className="ftl-step-top"><span className="ftl-step-num">{num}</span><div className="ftl-ico" style={{ width: 28, height: 28, borderRadius: "50%", background: bg }}><span style={{ fontSize: 13 }}>{ico}</span></div></div>
                  <h4>{title}</h4><p>{desc}</p>
                </div>
              ))}
            </div>
          </>
        )}

        {subTab === "program" && (
          <>
            <div className="ftl-sec-head">Annual program structure</div>
            <div className="ftl-grid-6" style={{ marginBottom: "1.25rem" }}>
              {data.program.map(([ico, label, sub]) => <div key={label} className="ftl-prog"><div style={{ fontSize: 20, marginBottom: 4 }}>{ico}</div><div className="ftl-prog-label">{label}</div><div className="ftl-prog-sub">{sub}</div></div>)}
            </div>
            <div className="ftl-grid-3">
              {[
                ["📦", "var(--foc-purple-100)", isSchool ? "Project kits & resources" : "Advanced lab kits & resources", isSchool ? ["Quarterly project kits for students", "Lab tools & equipment", "Digital learning materials"] : ["Advanced project kits for students", "Industry-grade lab equipment", "Research & innovation materials"]],
                ["👩‍🏫", "var(--foc-green-50)", isSchool ? "Teacher enablement" : "Faculty enablement", isSchool ? ["Quarterly TTT workshops", "Master trainer support", "Curriculum alignment sessions"] : ["Quarterly faculty TTT workshops", "Master trainer support", "Industry collaboration sessions"]],
                ["💻", "var(--foc-blue-50)", "LMS & digital access", isSchool ? ["Integrated LMS platform", "Student & teacher login", "Progress tracking dashboard"] : ["Advanced LMS platform", "Student & faculty login", "Research & project tracking"]],
              ].map(([ico, bg, title, items]) => (
                <div key={title} className="ftl-card">
                  <div className="ftl-card-head"><div className="ftl-ico" style={{ background: bg }}><span>{ico}</span></div><span className="ftl-card-h3">{title}</span></div>
                  <div className="ftl-list">{items.map((item) => <div key={item} className="ftl-list-item"><span className="ftl-check">✓</span>{item}</div>)}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {subTab === "approach" && (
          <>
            <div className="ftl-grid-2" style={{ marginBottom: "1rem" }}>
              {[["Our approach", data.approach], ["Outcomes & impact", data.outcomes]].map(([title, items]) => (
                <div key={title} className="ftl-card"><div className="ftl-sec-head">{title}</div><div className="ftl-list">{items.map((item) => <div key={item} className="ftl-list-item"><span className="ftl-check">✓</span>{item}</div>)}</div></div>
              ))}
            </div>
            <div className="ftl-grid-3">
              {(isSchool
                ? [["🖐️", "Hands-on learning", "Project-based, experiential learning with real tech kits."], ["👩‍🏫", "Teacher empowerment", "Quarterly training, TTT support & resources."], ["🎓", "Certified & future ready", "Certification, competitions & innovation exposure."]]
                : [["🏭", "Industry aligned", "Curriculum designed with industry experts & sector skill councils."], ["🔭", "Research & innovation", "Promote innovation, projects & startup readiness."], ["🎓", "Certification & placement", "Enhance employability with industry-recognized certifications."]]
              ).map(([ico, title, desc]) => <div key={title} className="ftl-card-sm"><div className="ftl-card-head"><span>{ico}</span><span className="ftl-card-h3">{title}</span></div><p className="ftl-card-p">{desc}</p></div>)}
            </div>
          </>
        )}

        {/* Partner Institutions — hidden for Schools & Colleges FTLaaS
        {subTab === "partners" && (
          <>
            <div className="ftl-sec-head">Partner institutions</div>
            <div className="ftl-partner-grid">
              {data.partners.map(([init, bg, col, name]) => <div key={name} className="ftl-pchip"><div className="ftl-pi" style={{ background: bg, color: col }}>{init}</div><div className="ftl-pn">{name}</div></div>)}
            </div>
            <div className="ftl-grid-2">
              {[["Geographies covered", data.geo], ["Institution types supported", data.types]].map(([title, items]) => (
                <div key={title} className="ftl-card"><div className="ftl-sec-head">{title}</div><div className="ftl-list">{items.map((item) => <div key={item} className="ftl-list-item"><span className="ftl-check">✓</span>{item}</div>)}</div></div>
              ))}
            </div>
            <div className="ftl-cta">
              <div><div className="ftl-cta-badge">✓ NEP 2020 Integrated · Scalable · 21st Century Skills</div><div className="ftl-cta-h">Create your future ready campus</div><div className="ftl-cta-sub">Empower your students with AI, Robotics, IoT, STEM and innovation-driven learning.</div></div>
              <div className="ftl-row"><button type="button" className="ftl-btn" data-bs-toggle="modal" data-bs-target="#partnerModal">📅 Schedule consultation</button><button type="button" className="ftl-btn-lite" style={{ color: "var(--foc-color-surface)", borderColor: "rgba(255,255,255,.3)" }}>⬇ Download brochure</button><button type="button" className="ftl-btn-lite" data-bs-toggle="modal" data-bs-target="#partnerModal" style={{ color: "var(--foc-color-surface)", borderColor: "rgba(255,255,255,.3)" }}>🏫 {data.cta}</button></div>
            </div>
          </>
        )}
        */}
      </div>
    </>
  );
}


export default FTLaaSSection;

