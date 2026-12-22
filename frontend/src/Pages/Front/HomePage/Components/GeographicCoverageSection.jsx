import React, { useState } from 'react';

const GEOGRAPHIC_COVERAGE_STYLES = `
.gc{--navy:var(--foc-navy-mid);--teal:var(--foc-teal);--green:var(--foc-green);--bg:var(--foc-panel-bg-alt);--surface:#fff;--brd:#d1e0ef;--t1:var(--foc-navy-mid);--t2:#2d4a6e;--t3:var(--foc-color-text-subtle);font-family:var(--foc-font-sans);background:var(--bg);color:var(--t1);overflow-x:hidden;border-radius:16px;}
.gc *{box-sizing:border-box;margin:0;padding:0;}
.gc-hero{background:linear-gradient(135deg,var(--foc-panel-bg-alt) 0%,#e8f4f0 50%,var(--foc-panel-bg-alt) 100%);border:1px solid var(--brd);border-radius:16px;padding:15px 0 0;position:relative;overflow:hidden;}
.gc-hero::before{content:'';position:absolute;inset:0;background-image:radial-gradient(circle at 20% 30%,rgba(14,124,107,.06) 0%,transparent 50%),radial-gradient(circle at 80% 70%,rgba(10,34,64,.05) 0%,transparent 50%),radial-gradient(var(--brd) 1px,transparent 1px);background-size:100%,100%,32px 32px;pointer-events:none;}
.gc-cont{max-width:1240px;margin:0 auto;padding:0 48px;position:relative;z-index:1;}
.gc-eyebrow{display:flex;align-items:center;gap:12px;margin-bottom:20px;}
.gc-eyebrow-line{width:48px;height:2px;background:var(--teal);}
.gc-eyebrow-text{font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:var(--teal);}
.gc-h1{font-family:var(--foc-font-display);font-size:clamp(32px,4.5vw,58px);font-weight:900;line-height:1.05;color:var(--navy);margin-bottom:6px;}
.gc-h1-sub{font-family:var(--foc-font-display);font-size:clamp(28px,3.8vw,48px);font-weight:900;color:var(--green);margin-bottom:20px;}
.gc-desc{font-family:var(--foc-font-sans);font-size:15px;color:var(--t2);line-height:1.75;max-width:440px;margin-bottom:28px;}
.gc-reach-badge{display:flex;align-items:flex-start;gap:14px;background:rgba(14,124,107,.07);border:1px solid rgba(14,124,107,.18);border-radius:12px;padding:16px 20px;max-width:440px;}
.gc-reach-ico{width:44px;height:44px;border-radius:50%;background:var(--teal);display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;}
.gc-reach-text{font-size:13px;font-weight:700;color:var(--teal);line-height:1.4;}
.gc-hero-grid{display:grid;grid-template-columns:1fr 1.1fr;align-items:start;gap:24px;}
.gc-hero-left{padding-bottom:0;}
.gc-map-wrap{position:relative;width:100%;max-width:580px;margin:0 auto;}
.gc-map-leaflet-wrap{position:relative;border-radius:16px;overflow:hidden;border:1px solid var(--brd);background:#e8f4ff;box-shadow:0 24px 48px rgba(10,34,64,.15);}
.gc-map-leaflet{width:100%;height:min(52vh,480px);min-height:320px;z-index:0;}
.gc-leaflet-pin-wrap{background:transparent!important;border:none!important;}
.gc-leaflet-pin{position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;}
.gc-leaflet-pin-dot{width:14px;height:14px;border-radius:50%;background:var(--foc-teal);border:2px solid #fff;box-shadow:0 2px 12px rgba(10,34,64,.35);position:relative;z-index:2;transition:transform .2s,background .2s;}
.gc-leaflet-pin-ring{position:absolute;inset:0;margin:auto;width:28px;height:28px;border-radius:50%;border:2px solid rgba(14,124,107,.45);animation:gcMapRing 2.5s ease-out infinite;}
.gc-leaflet-pin-active .gc-leaflet-pin-dot{background:var(--foc-green);transform:scale(1.15);}
.gc-leaflet-pin-active .gc-leaflet-pin-ring{border-color:rgba(22,163,74,.55);}
@keyframes gcMapRing{0%{transform:scale(.55);opacity:.75;}100%{transform:scale(2.1);opacity:0;}}
.leaflet-container.gc-map-leaflet{font-family:var(--foc-font-sans);}
.leaflet-container.gc-map-leaflet .leaflet-control-container{display:none;}
.leaflet-popup-content-wrapper{border-radius:12px!important;border:1px solid var(--brd)!important;box-shadow:0 12px 32px rgba(10,34,64,.12)!important;}
.gc-state-row-interactive{cursor:pointer;border-radius:6px;padding:4px 6px;margin:-4px -6px;transition:background .2s;}
.gc-state-row-interactive:hover,.gc-state-row-active{background:rgba(14,124,107,.08);}
.gc-inline-card{background:var(--foc-color-surface);border:1px solid var(--brd);border-radius:12px;padding:20px 24px;max-width:480px;}
.gc-inline-title{font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:var(--teal);margin-bottom:14px;display:flex;align-items:center;gap:8px;}
.gc-state-list{display:grid;grid-template-columns:repeat(3,1fr);gap:6px 10px;}
.gc-state-row{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:500;color:var(--t1);}
.gc-state-dot{width:7px;height:7px;border-radius:50%;background:var(--teal);flex-shrink:0;}
.gc-commit{margin-top:14px;padding:10px 14px;background:rgba(14,124,107,.06);border:1px solid rgba(14,124,107,.14);border-radius:8px;display:flex;gap:10px;align-items:flex-start;}
.gc-commit span:last-child{font-size:12px;color:var(--t2);line-height:1.5;}
.gc-section{padding:48px 0 0;}
.gc-reach-section{padding:20px 0 28px;}
.gc-section-head{font-size:14px;font-weight:700;color:var(--navy);letter-spacing:1px;margin-bottom:16px;padding-bottom:10px;border-bottom:2px solid var(--teal);display:inline-block;}
.gc-reach-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:10px;}
.gc-reach-card{background:var(--surface);border:1px solid var(--brd);border-radius:12px;padding:18px 12px;text-align:center;transition:.28s;}
.gc-reach-card:hover{border-color:var(--teal);transform:translateY(-3px);box-shadow:0 8px 20px rgba(14,124,107,.12);}
.gc-reach-card-ico{width:48px;height:48px;border-radius:50%;background:rgba(14,124,107,.08);border:1px solid rgba(14,124,107,.18);display:flex;align-items:center;justify-content:center;font-size:22px;margin:0 auto 12px;}
.gc-reach-card-label{font-size:9.5px;font-weight:700;color:var(--navy);line-height:1.4;letter-spacing:.3px;}
.gc-quote-banner{background:var(--navy);border-radius:16px;padding:36px 44px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:32px;align-items:center;margin-top:48px;position:relative;overflow:hidden;}
.gc-quote-mark{font-family:Georgia,serif;font-size:64px;color:rgba(14,124,107,.4);line-height:.8;margin-bottom:8px;}
.gc-quote-text{font-size:14px;font-weight:600;color:rgba(255,255,255,.85);line-height:1.55;}
.gc-quote-accent{color:#22c55e;}
.gc-quote-stat{text-align:center;padding:16px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.10);border-radius:12px;}
.gc-quote-stat-ico{font-size:28px;margin-bottom:6px;}
.gc-quote-stat-title{font-size:13px;font-weight:700;color:var(--foc-color-text-inverse);margin-bottom:4px;}
.gc-quote-stat-sub{font-size:12px;color:rgba(255,255,255,.5);}
.gc-enables-wrap{display:grid;grid-template-columns:1fr auto;gap:24px;align-items:start;margin-bottom:24px;}
.gc-enables-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;}
.gc-enables-card{background:var(--surface);border:1px solid var(--brd);border-radius:14px;padding:22px 20px;display:flex;align-items:flex-start;gap:14px;transition:.25s;}
.gc-enables-card:hover{border-color:var(--teal);box-shadow:0 8px 20px rgba(14,124,107,.10);transform:translateY(-2px);}
.gc-enables-ico{width:48px;height:48px;border-radius:12px;background:rgba(14,124,107,.08);display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0;border:1px solid rgba(14,124,107,.15);}
.gc-enables-title{font-family:var(--foc-font-display);font-size:12px;font-weight:700;color:var(--navy);margin-bottom:5px;line-height:1.3;}
.gc-enables-desc{font-family:var(--foc-font-sans);font-size:12px;color:var(--t3);line-height:1.55;}
.gc-presence-right{display:flex;flex-direction:column;gap:10px;min-width:200px;}
.gc-pstat{display:flex;align-items:center;gap:12px;padding:14px 16px;background:var(--surface);border:1px solid var(--brd);border-radius:10px;transition:.2s;}
.gc-pstat:hover{border-color:var(--teal);box-shadow:0 4px 12px rgba(14,124,107,.10);}
.gc-pstat-ico{width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;}
.gc-pstat-title{font-size:12px;font-weight:700;color:var(--navy);margin-bottom:2px;}
.gc-pstat-sub{font-size:11px;color:var(--t3);}
.gc-bottom-cta{background:linear-gradient(135deg,var(--teal) 0%,var(--navy) 100%);border-radius:16px;padding:32px 44px;display:flex;align-items:center;justify-content:space-between;gap:24px;flex-wrap:wrap;margin:0 0 48px;position:relative;overflow:hidden;}
.gc-cta-left{display:flex;align-items:center;gap:16px;}
.gc-cta-ico{font-size:36px;}
.gc-cta-h{font-family:var(--foc-font-display);font-size:16px;font-weight:700;color:var(--foc-color-text-inverse);margin-bottom:4px;line-height:1.3;}
.gc-cta-sub{font-family:var(--foc-font-sans);font-size:13px;color:rgba(255,255,255,.65);max-width:480px;line-height:1.6;}
.gc-cta-btn{display:inline-flex;align-items:center;gap:8px;padding:13px 28px;border:none;border-radius:8px;font-size:12px;font-weight:700;letter-spacing:.5px;white-space:nowrap;text-decoration:none;transition:.2s;}
.gc-cta-btn:hover{transform:translateY(-1px);}
@media(max-width:1100px){.gc-hero-grid{grid-template-columns:1fr;gap:32px;}.gc-hero-left{padding-bottom:0;}.gc-map-wrap{max-width:100%;}.gc-reach-grid{grid-template-columns:repeat(4,1fr);}.gc-quote-banner{grid-template-columns:1fr;}.gc-state-list{grid-template-columns:repeat(3,1fr);}.gc-enables-wrap{grid-template-columns:1fr;}.gc-presence-right{display:grid;grid-template-columns:repeat(2,1fr);}}
@media(max-width:768px){.gc-cont{padding:0 20px;}.gc-map-leaflet{height:min(48vh,400px);min-height:280px;}.gc-enables-grid{grid-template-columns:1fr 1fr;}.gc-reach-grid{grid-template-columns:repeat(2,1fr);}.gc-state-list{grid-template-columns:1fr 1fr;}.gc-h1{font-size:clamp(22px,6vw,36px);}.gc-h1-sub{font-size:clamp(20px,5.5vw,32px);}.gc-presence-right{grid-template-columns:1fr;}}
@media(max-width:480px){.gc-enables-grid{grid-template-columns:1fr;}.gc-state-list{grid-template-columns:1fr;}.gc-bottom-cta,.gc-quote-banner{padding:24px 20px;}.gc-cta-left{align-items:flex-start;}}
`;

/** Focalyt presence — lat/lng at state hubs for Leaflet map */
const GC_WORK_LOCATIONS = [
  { id: "PB", label: "Punjab", sub: "Skilling & institutional outreach", lat: 31.1471, lng: 75.3412 },
  { id: "HR", label: "Haryana", sub: "NCR-adjacent programmes", lat: 29.0588, lng: 76.0856 },
  { id: "HP", label: "Himachal Pradesh", sub: "Hospitality & tourism skilling", lat: 31.1048, lng: 77.1734 },
  { id: "UP", label: "Uttar Pradesh", sub: "Ghaziabad · NCR skilling & outreach", lat: 26.8467, lng: 80.9462 },
  { id: "UK", label: "Uttarakhand", sub: "Rural & tribal development programmes", lat: 30.3165, lng: 78.0322 },
  { id: "RJ", label: "Rajasthan", sub: "State-wide mobilisation & training", lat: 26.9124, lng: 75.7873 },
  { id: "GJ", label: "Gujarat", sub: "Industry & campus partnerships", lat: 23.0225, lng: 72.5714 },
  { id: "CG", label: "Chhattisgarh", sub: "CSR & community skilling", lat: 21.2514, lng: 81.6296 },
  { id: "OD", label: "Odisha", sub: "Government & sector programmes", lat: 20.2961, lng: 85.8245 },
  { id: "AP", label: "Andhra Pradesh", sub: "Future-tech & placement tracks", lat: 16.5062, lng: 80.648 },
  { id: "TN", label: "Tamil Nadu", sub: "Manufacturing & services corridors", lat: 13.0827, lng: 80.2707 },
];



const GC_REACH_MODEL = [
  { ico: "👥", label: "Local Mobilisation Teams" },
  { ico: "🤝", label: "Academic & Institutional Partnerships" },
  { ico: "🏭", label: "Industry-linked Training Centers" },
  { ico: "🏘️", label: "Rural & Remote Training Hubs" },
  { ico: "🚌", label: "Mobile Training Vans" },
  { ico: "👨‍👩‍👧", label: "Community-based Delivery Models" },
  { ico: "💻", label: "Digital & Blended Learning Support" },
];

const GC_ENABLES = [
  { ico: "👥", title: "Wider Beneficiary Outreach", desc: "Reaching more lives across geographies with targeted, community-driven outreach." },
  { ico: "🚀", title: "Faster Project Deployment", desc: "Agile execution, wherever it's needed - quick deployment with local teams." },
  { ico: "🏛️", title: "Access to Underserved Communities", desc: "Bridging the gap for rural, tribal and aspirational district communities." },
  { ico: "📍", title: "State-specific Implementation Models", desc: "Localized strategies, greater outcomes aligned to each state's requirements." },
  { ico: "📈", title: "Scalable Government & CSR Interventions", desc: "Flexible models that scale across states with govt. and CSR partnerships." },
  { ico: "🤝", title: "Stronger Local Partnerships & Community Impact", desc: "Building trust-based partnerships at local, district and state levels." },
];

const GC_PSTATS = [
  { ico: "👥", bg: "rgba(14,124,107,.10)", title: "Multiple States", sub: "Wide Reach" },
  { ico: "🎯", bg: "rgba(29,78,216,.10)", title: "Diverse Communities", sub: "Inclusive Impact" },
  { ico: "🤝", bg: "rgba(22,163,74,.10)", title: "Strong Partnerships", sub: "Local to Global" },
  { ico: "📈", bg: "rgba(249,115,22,.10)", title: "Scalable Solutions", sub: "Sustainable Change" },
];


function GeographicCoverageSection() {
  const [hoveredState, setHoveredState] = useState(null);

  return (
    <>
      <style>{GEOGRAPHIC_COVERAGE_STYLES}</style>
      <div className="gc">
        <section className="gc-hero">
          <div className="gc-cont">
            <div className="gc-hero-grid">
              <div className="gc-hero-left">
                <div className="gc-eyebrow"><div className="gc-eyebrow-line" /><span className="gc-eyebrow-text">Geographic Coverage</span><div className="gc-eyebrow-line" /></div>
                <h1 className="gc-h1">No Boundaries.</h1>
                <div className="gc-h1-sub">Only Impact.</div>
                <p className="gc-desc">Focalyt delivers skills, opportunities and sustainable impact across India - beyond boundaries.</p>
                <div className="gc-reach-badge"><div className="gc-reach-ico">🌐</div><div className="gc-reach-text">We reach beyond boundaries to create skills, opportunities and sustainable impact.</div></div>
                
              </div>
              <div className="gc-hero-right">
                {/* <div className="gc-map-wrap">
                  <GeographicCoverageLeafletMap activeState={hoveredState} onStateHover={setHoveredState} />
                </div> */}
                <div className="gc-inline-card">
                  <div className="gc-inline-title"><span>📍</span> Our presence across states</div>
                  <div className="gc-state-list">
                    {GC_WORK_LOCATIONS.map((loc) => (
                      <div
                        key={loc.id}
                        className={`gc-state-row gc-state-row-interactive${hoveredState === loc.id ? " gc-state-row-active" : ""}`}
                        onMouseEnter={() => setHoveredState(loc.id)}
                        onMouseLeave={() => setHoveredState(null)}
                        onFocus={() => setHoveredState(loc.id)}
                        onBlur={() => setHoveredState(null)}
                        tabIndex={0}
                        role="button"
                        aria-label={`Highlight ${loc.label} on map`}
                      >
                        <span className="gc-state-dot" />
                        {loc.label}
                      </div>
                    ))}
                    <div className="gc-state-row"><span className="gc-state-dot" />…and more</div>
                  </div>
                  <div className="gc-commit"><span style={{ fontSize: 18 }}>🌐</span><span>We are committed to reaching every region, <strong style={{ color: "var(--navy)" }}>empowering communities everywhere.</strong></span></div>
                </div>
              </div>
            </div>
            <div className="gc-reach-section">
            <div className="gc-section-head">Our Reach Model</div>
            <div className="gc-reach-grid">
              {GC_REACH_MODEL.map((item) => <div key={item.label} className="gc-reach-card"><div className="gc-reach-card-ico">{item.ico}</div><div className="gc-reach-card-label">{item.label}</div></div>)}
            </div>
            </div>
          </div>
        </section>


        {/* <div className="gc-cont">
          <div className="gc-bottom-cta">
            <div className="gc-cta-left"><span className="gc-cta-ico">🌐</span><div><div className="gc-cta-h">No boundary limitations.<br />Limitless possibilities.</div><div className="gc-cta-sub">Focalyt is equipped to design, deploy and scale skill development, livelihood, entrepreneurship, education, MSME and community impact programs across India.</div></div></div>
            <button type="button" className="btn-primary gc-cta-btn" data-bs-toggle="modal" data-bs-target="#partnerModal">Partner With Us →</button>
          </div>
        </div> */}
      </div>
    </>
  );
}

export default GeographicCoverageSection;
