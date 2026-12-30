// City centres used when a job only stores its state's coordinates.
const CITY_CENTRES = {
  agra: [27.18, 78.01],
  ahmedabad: [23.02, 72.57],
  alwar: [27.55, 76.63],
  ambala: [30.38, 76.78],
  amritsar: [31.63, 74.87],
  baddi: [30.96, 76.79],
  bangalore: [12.97, 77.59],
  bengaluru: [12.97, 77.59],
  bhopal: [23.26, 77.41],
  bhubaneswar: [20.3, 85.82],
  bhiwadi: [28.21, 76.86],
  bhuj: [23.24, 69.67],
  chandigarh: [30.73, 76.78],
  chennai: [13.08, 80.27],
  coimbatore: [11.02, 76.96],
  dehradun: [30.32, 78.03],
  delhi: [28.61, 77.21],
  faridabad: [28.41, 77.32],
  ghaziabad: [28.67, 77.45],
  "greater nodia": [28.47, 77.5],
  "greater noida": [28.47, 77.5],
  gurgaon: [28.46, 77.03],
  gurugram: [28.46, 77.03],
  haridwar: [29.95, 78.16],
  hosur: [12.74, 77.83],
  hyderabad: [17.39, 78.49],
  indore: [22.72, 75.86],
  jaipur: [26.91, 75.79],
  jalandhar: [31.33, 75.58],
  jhajjar: [28.61, 76.66],
  kanchipuram: [12.83, 79.7],
  kanpur: [26.45, 80.33],
  kochi: [9.93, 76.27],
  kolkata: [22.57, 88.36],
  lucknow: [26.85, 80.95],
  ludhiana: [30.9, 75.86],
  malerkotla: [30.52, 75.88],
  mohali: [30.7, 76.72],
  mumbai: [19.08, 72.88],
  nagpur: [21.15, 79.09],
  neemrana: [27.99, 76.39],
  "new delhi": [28.61, 77.21],
  noida: [28.54, 77.39],
  panchkula: [30.69, 76.86],
  patiala: [30.34, 76.39],
  patna: [25.59, 85.14],
  pune: [18.52, 73.86],
  raipur: [21.25, 81.63],
  ranchi: [23.34, 85.31],
  solan: [30.9, 77.1],
  sonipat: [28.99, 77.02],
  surat: [21.17, 72.83],
  udayagiri: [20.12, 84.37],
  "udham singh nagar": [28.98, 79.4],
  vadodara: [22.31, 73.18],
  visakhapatnam: [17.69, 83.22],
  zirakpur: [30.64, 76.82],
};

const key = (value) => String(value || "").trim().toLowerCase();

function storedPoint(job) {
  const coords = job?.location?.coordinates || [];
  const lat = Number(job?.latitude || coords[1]);
  const lng = Number(job?.longitude || coords[0]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return [lat, lng];
}

// Higher is better: 3 = place names the city, 2 = city-level place in the
// same state, 1 = state-level or mismatched place.
function rankPoint(job, city, state) {
  const parts = key(job.place).split(",").map((part) => part.trim()).filter(Boolean);
  const cityKey = key(city);
  const stateKey = key(state);
  if (cityKey && parts.includes(cityKey)) return 3;
  const inState = !stateKey || parts.includes(stateKey);
  if (parts.length > 2 && inState) return 2;
  return 1;
}

export function buildJobMapPoints(jobs) {
  const groups = new Map();
  jobs.forEach((job) => {
    const city = job?.city?.name || "";
    const state = job?.state?.name || "";
    const label = [city, state].filter(Boolean).join(", ");
    if (!label) return;
    const group = groups.get(label) || { label, city: city || state, jobs: [], rank: 0, point: null };
    group.jobs.push(job);
    const point = storedPoint(job);
    if (point) {
      const rank = rankPoint(job, city, state);
      if (rank > group.rank) {
        group.rank = rank;
        group.point = point;
      }
    }
    groups.set(label, group);
  });

  return [...groups.values()]
    .map(({ label, city, jobs: list, rank, point }) => {
      const fallback = CITY_CENTRES[key(city)];
      const chosen = rank >= 2 ? point : fallback || point;
      return chosen ? { label, city, jobs: list, lat: chosen[0], lng: chosen[1] } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.jobs.length - a.jobs.length);
}
