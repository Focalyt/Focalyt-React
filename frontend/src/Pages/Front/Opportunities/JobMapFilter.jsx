import React, { useEffect, useMemo, useRef, useState } from "react";
import { List, MapPin, X, ZoomIn } from "lucide-react";
import { formatJobExperience, formatJobSalary } from "../Components/JobCard";
import { buildJobMapPoints } from "./jobMapPoints";
import "./JobMapFilter.css";

const EMPTY_FILTERS = {
  qualification: "",
  experience: "",
  industry: "",
  jobType: "",
  minSalary: "",
  techSkills: "",
  state: "",
};
const SALARIES = [5000, 10000, 15000, 20000, 30000, 40000, 50000, 70000, 80000];
const INDIA = { lat: 20.5937, lng: 78.9629 };

async function loadGoogleMaps() {
  if (window.__focalytPlacesReady) {
    await window.__focalytPlacesReady;
  } else {
    const started = Date.now();
    while (!window.google?.maps?.importLibrary && !window.google?.maps?.Map) {
      if (Date.now() - started > 20000) throw new Error("Google Maps did not load");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const maps = window.google?.maps;
  if (!maps) throw new Error("Google Maps did not load");
  if (maps.importLibrary) {
    await Promise.all([maps.importLibrary("maps"), maps.importLibrary("marker")]);
  }
  return window.google.maps;
}

function uniqueOptions(jobs, pick) {
  const map = new Map();
  jobs.forEach((job) => {
    [].concat(pick(job) || []).forEach((item) => {
      const value = typeof item === "string" ? item : item?._id;
      const label = typeof item === "string" ? item : item?.name;
      if (value && label) map.set(String(value), label);
    });
  });
  return [...map.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

const idOf = (value) => String(value?._id || value || "");

function matches(job, f) {
  if (f.qualification && idOf(job._qualification) !== f.qualification) return false;
  if (f.experience !== "" && Number(job.experience || 0) > Number(f.experience)) return false;
  if (f.industry && idOf(job._industry) !== f.industry) return false;
  if (f.jobType && job.jobType !== f.jobType) return false;
  if (f.minSalary && Number(job.isFixed ? job.amount : job.min) < Number(f.minSalary)) return false;
  if (f.minSalary && !Number(job.isFixed ? job.amount : job.min)) return false;
  if (f.techSkills && !(job._techSkills || []).some((skill) => idOf(skill) === f.techSkills)) return false;
  if (f.state && idOf(job.state) !== f.state) return false;
  return true;
}

const CLUSTER_PX = 30;
const MAX_CLUSTER_ZOOM = 13;
const jobsLabel = (count) => `${count} ${count === 1 ? "job" : "jobs"}`;

function worldPoint(point, zoom) {
  const scale = 256 * 2 ** zoom;
  const sin = Math.min(Math.max(Math.sin((point.lat * Math.PI) / 180), -0.9999), 0.9999);
  return {
    x: ((point.lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

// Group pins that would overlap at the current zoom.
function clusterPoints(points, zoom) {
  const clusters = [];
  points.forEach((point) => {
    const px = worldPoint(point, zoom);
    const near = clusters.find((c) => Math.hypot(c.px.x - px.x, c.px.y - px.y) < CLUSTER_PX);
    if (near) {
      near.points.push(point);
      near.count += point.jobs.length;
    } else {
      clusters.push({ px, points: [point], count: point.jobs.length });
    }
  });
  return clusters.map(({ points: group, count }) => ({
    id: group.map((p) => p.label).join("|"),
    points: group,
    count,
    lat: group[0].lat,
    lng: group[0].lng,
    title: group.length === 1 ? group[0].label : `${group[0].city} +${group.length - 1} more`,
  }));
}

function pinIcon(maps, count, active, grouped) {
  const fill = active ? "#0d2146" : "#ea4335";
  const stroke = active ? "#ffffff" : "#b31412";
  const size = grouped ? 44 : 38;
  const height = Math.round(size * 1.2);
  const fontSize = count > 99 ? 13 : 16;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${height}" viewBox="0 0 50 60">
    <path d="M25 2C12.3 2 2 12.3 2 25c0 16 23 33 23 33s23-17 23-33C48 12.3 37.7 2 25 2z" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
    <circle cx="25" cy="24" r="15" fill="#fff"/>
    <text x="25" y="25" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-weight="700" font-size="${fontSize}" fill="${fill}">${count}</text>
  </svg>`;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new maps.Size(size, height),
    anchor: new maps.Point(size / 2, height),
  };
}

function MapJobsCard({ cluster, canZoom, onZoom, onShowCities, onViewJob, onClose }) {
  const entries = cluster.points.flatMap((point) => point.jobs.map((job) => ({ job, point })));
  const grouped = cluster.points.length > 1;
  const cardRef = useRef(null);

  useEffect(() => {
    if (window.innerWidth <= 991) cardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  return (
    <aside className="nk-map-card" ref={cardRef} aria-label={`Jobs in ${cluster.title}`}>
      <div className="nk-map-card__head">
        <div>
          <h4><MapPin size={16} /> {cluster.title}</h4>
          <span>{jobsLabel(cluster.count)} available</span>
        </div>
        <button type="button" className="nk-map-card__close" aria-label="Close jobs card" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {grouped && canZoom ? (
        <button type="button" className="nk-map-card__zoom" onClick={onZoom}>
          <ZoomIn size={14} /> Zoom in to see {cluster.points.length} locations
        </button>
      ) : null}
      <div className="nk-map-card__list">
        {entries.map(({ job, point }) => (
          <article className="nk-map-job" key={job._id}>
            <h5>{job.title || "Job"}</h5>
            <p className="nk-map-job__company">{job.displayCompanyName || job._company?.name || "N/A"}</p>
            <div className="nk-map-job__tags">
              <span className="nk-map-job__salary">{formatJobSalary(job)}</span>
              <span>{formatJobExperience(job)}</span>
              {job._qualification?.name ? <span>{job._qualification.name}</span> : null}
              {grouped ? <span>{point.city}</span> : null}
            </div>
            <div className="nk-map-job__foot">
              <span>{job._industry?.name || ""}</span>
              <button type="button" onClick={() => onViewJob(job._id)}>View Details</button>
            </div>
          </article>
        ))}
      </div>
      <button
        type="button"
        className="nk-map-card__show"
        onClick={() => onShowCities(cluster.points.map((point) => point.label))}
      >
        Show all {jobsLabel(cluster.count)} in list
      </button>
    </aside>
  );
}

export default function JobMapFilter({ jobs, onShowCities, onViewJob, onClose }) {
  const holderRef = useRef(null);
  const mapRef = useRef(null);
  const [zoom, setZoom] = useState(5);
  const [active, setActive] = useState(null);

  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);

  const fields = useMemo(() => [
    { name: "qualification", label: "Minimum Qualification", options: uniqueOptions(jobs, (j) => j._qualification) },
    { name: "experience", label: "Experience(Yrs)", options: [...Array(16).keys()].map((n) => ({ value: String(n), label: String(n) })) },
    { name: "industry", label: "Industry", options: uniqueOptions(jobs, (j) => j._industry) },
    { name: "jobType", label: "Job Type", options: uniqueOptions(jobs, (j) => j.jobType) },
    { name: "minSalary", label: "Minimum Offered Salary", options: SALARIES.map((n) => ({ value: String(n), label: n === 80000 ? "80000+" : String(n) })) },
    { name: "techSkills", label: "Technical Skills", options: uniqueOptions(jobs, (j) => j._techSkills) },
    { name: "state", label: "State", options: uniqueOptions(jobs, (j) => j.state) },
  ].filter((field) => field.options.length), [jobs]);

  const visibleJobs = useMemo(() => jobs.filter((job) => matches(job, applied)), [jobs, applied]);
  const points = useMemo(() => buildJobMapPoints(visibleJobs), [visibleJobs]);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps()
      .then((maps) => {
        if (cancelled || !holderRef.current) return;
        const map = new maps.Map(holderRef.current, { center: INDIA, zoom: 5, clickableIcons: false, isFractionalZoomEnabled: true });
        map.addListener("zoom_changed", () => setZoom(map.getZoom()));
        map.addListener("click", () => setActive(null));
        mapRef.current = map;
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (mapRef.current) window.google?.maps?.event?.clearInstanceListeners(mapRef.current);
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    setActive(null);
    if (points.length === 1) {
      map.setCenter({ lat: points[0].lat, lng: points[0].lng });
      map.setZoom(10);
    } else if (points.length > 1) {
      const bounds = new window.google.maps.LatLngBounds();
      points.forEach((point) => bounds.extend({ lat: point.lat, lng: point.lng }));
      map.fitBounds(bounds, { top: 64, right: 40, bottom: 32, left: 40 });
    }
    setZoom(map.getZoom());
  }, [ready, points]);

  const clusters = useMemo(() => clusterPoints(points, zoom), [points, zoom]);
  const activeId = active?.id;

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return undefined;
    const maps = window.google.maps;
    const markers = clusters.map((cluster) => {
      const isActive = cluster.id === activeId;
      const marker = new maps.Marker({
        position: { lat: cluster.lat, lng: cluster.lng },
        map,
        icon: pinIcon(maps, cluster.count, isActive, cluster.points.length > 1),
        title: `${cluster.title} (${cluster.count})`,
        zIndex: isActive ? 10000 : cluster.count,
        optimized: false,
      });
      marker.addListener("click", () => setActive(cluster));
      return marker;
    });
    return () => {
      markers.forEach((marker) => {
        maps.event.clearInstanceListeners(marker);
        marker.setMap(null);
      });
    };
  }, [ready, clusters, activeId]);

  const zoomInto = (cluster) => {
    const map = mapRef.current;
    if (!map) return;
    const maps = window.google.maps;
    const bounds = new maps.LatLngBounds();
    cluster.points.forEach((point) => bounds.extend({ lat: point.lat, lng: point.lng }));
    const current = map.getZoom();
    map.setCenter(bounds.getCenter());
    map.setZoom(Math.min(MAX_CLUSTER_ZOOM, current + 2));
    setActive(null);
  };

  const reset = () => {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
  };

  return (
    <div className="nk-map">
      <div className="nk-map__card">
        <div className="nk-map__head">
          <h3>Filter Data / डेटा फ़िल्टर करें</h3>
          <div className="nk-map__actions">
            <button
              type="button"
              className="nk-map__filter-btn"
              aria-label="Toggle map filters"
              aria-expanded={showFilters}
              onClick={() => setShowFilters((open) => !open)}
            >
              <img src="/Assets/images/filtern.png" alt="" />
            </button>
            <button type="button" className="nk-map__list-btn" onClick={onClose}>
              <List size={16} /> List
            </button>
          </div>
        </div>

        {showFilters ? (
          <form
            className="nk-map__filters"
            onSubmit={(event) => {
              event.preventDefault();
              setApplied(draft);
            }}
          >
            {fields.map((field) => (
              <label key={field.name}>
                {field.label}
                <select
                  name={field.name}
                  value={draft[field.name]}
                  onChange={(event) => setDraft({ ...draft, [field.name]: event.target.value })}
                >
                  <option value="">Select Option</option>
                  {field.options.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
            ))}
            <div className="nk-map__filter-actions">
              <button type="submit" className="nk-map__go">Go</button>
              <button type="button" className="nk-map__reset" onClick={reset}>RESET</button>
            </div>
          </form>
        ) : null}
      </div>

      {failed ? <p className="nk-map__status">Could not load the map. Please try again.</p> : null}
      {!failed && !visibleJobs.length ? <p className="nk-map__status">No jobs match these filters.</p> : null}
      <div className="nk-map__stage">
        <div className="nk-map__canvas" ref={holderRef} />
        {active ? (
          <MapJobsCard
            key={active.id}
            cluster={active}
            canZoom={zoom < MAX_CLUSTER_ZOOM}
            onZoom={() => zoomInto(active)}
            onShowCities={onShowCities}
            onViewJob={onViewJob}
            onClose={() => setActive(null)}
          />
        ) : null}
      </div>
    </div>
  );
}
