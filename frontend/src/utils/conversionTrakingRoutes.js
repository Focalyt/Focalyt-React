import axios from "axios";

function getFromCookieOrSession(key) {
  const cookieMatch = document.cookie.match(new RegExp('(^| )' + key + '=([^;]+)'));
  if (cookieMatch) return cookieMatch[2];

  return sessionStorage.getItem(key) || undefined;
}

/** Browser Meta Pixel — this is what Events Manager / Pixel Helper detect quickly */
export const trackPixelEvent = (eventName, params) => {
  if (typeof window === "undefined" || typeof window.fbq !== "function") {
    console.warn(`Meta Pixel not loaded; skipped browser event: ${eventName}`);
    return;
  }
  if (params && Object.keys(params).length) {
    window.fbq("track", eventName, params);
  } else {
    window.fbq("track", eventName);
  }
};

export const trackMetaConversion = async ({ eventName, sourceUrl, value, currency }) => {
  const pixelParams = {};
  if (value != null && value !== "") pixelParams.value = Number(value) || value;
  if (currency) pixelParams.currency = currency;
  trackPixelEvent(eventName, Object.keys(pixelParams).length ? pixelParams : undefined);

  const fbp = getFromCookieOrSession("_fbp");
  const fbc = getFromCookieOrSession("_fbc");
  try {
    await axios.post(
      `${process.env.REACT_APP_MIPIE_BACKEND_URL}/meta/track-conversion`,
      {
        eventName,
        eventSourceUrl: sourceUrl || window.location.href,
        value,
        currency,
        fbp,
        fbc,
      },
      {
        headers: {
          "x-auth": localStorage.getItem("token"),
        },
      }
    );

    console.log(`${eventName} event tracked successfully`);
  } catch (err) {
    console.error("Meta Conversion Error:", err.response?.data || err.message);
  }
};
