const OLD_MAPS_KEY = process.env.REACT_APP_AUTH_KEY_GOGGLE || "";

function textOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.text || "";
}

function regionCodes(options) {
  const country = options?.componentRestrictions?.country;
  if (!country) return undefined;
  const list = (Array.isArray(country) ? country : [country])
    .map((code) => String(code).trim().toLowerCase())
    .filter(Boolean);
  return list.length ? list : undefined;
}

function primaryTypes(options) {
  const types = Array.isArray(options?.types) ? options.types : [];
  const broad = new Set(["geocode", "address", "(regions)", "(cities)"]);
  if (!types.length || types.some((type) => broad.has(type))) return undefined;
  return types.slice(0, 5);
}

function toLegacyPlace(place) {
  const loc = place.location;
  const lat = typeof loc?.lat === "function" ? loc.lat() : loc?.lat;
  const lng = typeof loc?.lng === "function" ? loc.lng() : loc?.lng;
  const hasPoint = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  const rawComponents = place.addressComponents || place.toJSON?.().addressComponents || [];
  const components = (Array.isArray(rawComponents) ? rawComponents : Array.from(rawComponents)).map((component) => ({
    long_name: textOf(component.longText) || component.long_name || "",
    short_name: textOf(component.shortText) || component.short_name || "",
    types: Array.isArray(component.types) ? component.types : [],
  }));
  const formatted = textOf(place.formattedAddress) || textOf(place.displayName);

  return {
    name: textOf(place.displayName) || formatted,
    formatted_address: formatted,
    place_id: place.id || "",
    address_components: components,
    geometry: hasPoint
      ? {
          location: {
            lat: () => Number(lat),
            lng: () => Number(lng),
          },
        }
      : undefined,
  };
}

function setNativeValue(input, value) {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
  if (descriptor?.set) descriptor.set.call(input, value == null ? "" : String(value));
  else input.value = value == null ? "" : String(value);
}

function predictionLabel(prediction) {
  const main = textOf(prediction?.mainText) || textOf(prediction?.text) || "";
  const secondary = textOf(prediction?.secondaryText) || "";
  return { main, secondary, full: textOf(prediction?.text) || [main, secondary].filter(Boolean).join(", ") };
}

function createDropdown() {
  const list = document.createElement("ul");
  list.className = "focalyt-places-dropdown";
  list.setAttribute("role", "listbox");
  list.hidden = true;
  document.body.appendChild(list);
  return list;
}

function positionDropdown(list, input) {
  const anchor = input.closest(".pam-field") || input;
  const rect = anchor.getBoundingClientRect();
  const top = rect.bottom + window.scrollY + 4;
  const left = rect.left + window.scrollX;
  const width = Math.max(rect.width, 220);
  list.style.top = `${top}px`;
  list.style.left = `${left}px`;
  list.style.width = `${width}px`;
}

function createCompat() {
  function Autocomplete(input, options) {
    if (input && input._focalytPlacesInstance) return input._focalytPlacesInstance;
    if (!(this instanceof Autocomplete)) return new Autocomplete(input, options);

    this.__focalytPlaces = true;
    this.listeners = [];
    this.place = null;
    this._mount(input, options || {});
    if (input) input._focalytPlacesInstance = this;
    return this;
  }

  Autocomplete.__focalytCompat = true;

  Autocomplete.prototype.getPlace = function getPlace() {
    return this.place || {};
  };

  Autocomplete.prototype.addListener = function addListener(eventName, handler) {
    if (eventName === "place_changed" && typeof handler === "function") {
      this.listeners.push(handler);
    }
    return {
      remove: () => {
        this.listeners = this.listeners.filter((fn) => fn !== handler);
      },
    };
  };

  Autocomplete.prototype._mount = function mount(input, options) {
    if (!input || input.nodeType !== 1) return;

    const places = window.google?.maps?.places;
    const AutocompleteSuggestion = places?.AutocompleteSuggestion;
    if (!AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
      console.error("Places AutocompleteSuggestion API is unavailable");
      return;
    }

    const regions = regionCodes(options);
    const types = primaryTypes(options);
    const list = createDropdown();
    let suggestions = [];
    let activeIndex = -1;
    let requestId = 0;
    let debounceTimer = 0;
    let sessionToken = null;
    let destroyed = false;
    let suppressInput = false;
    let selectedValue = null;

    input.classList.add("focalyt-places-input");
    input.setAttribute("autocomplete", "off");
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");

    const emit = () => {
      this.listeners.slice().forEach((handler) => {
        try {
          handler();
        } catch (error) {
          console.error(error);
        }
      });
    };

    const ensureToken = () => {
      if (sessionToken || !places.AutocompleteSessionToken) return sessionToken;
      try {
        sessionToken = new places.AutocompleteSessionToken();
      } catch (error) {
        sessionToken = null;
      }
      return sessionToken;
    };

    const hideList = () => {
      window.clearTimeout(debounceTimer);
      requestId += 1;
      list.hidden = true;
      list.innerHTML = "";
      suggestions = [];
      activeIndex = -1;
      input.setAttribute("aria-expanded", "false");
    };

    const highlight = (index) => {
      activeIndex = index;
      Array.from(list.children).forEach((item, i) => {
        item.classList.toggle("is-active", i === index);
        if (i === index) item.scrollIntoView({ block: "nearest" });
      });
    };

    const applyPrediction = async (prediction) => {
      if (!prediction?.toPlace) return;
      hideList();
      try {
        const place = prediction.toPlace();
        try {
          await place.fetchFields({
            fields: ["formattedAddress", "location", "addressComponents", "displayName", "id"],
          });
        } catch (error) {
          await place.fetchFields({ fields: ["formattedAddress", "location", "displayName"] });
        }

        this.place = toLegacyPlace(place);
        const formatted = this.place.formatted_address || this.place.name || predictionLabel(prediction).full;
        suppressInput = true;
        try {
          setNativeValue(input, formatted);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        } finally {
          suppressInput = false;
        }
        hideList();
        sessionToken = null;
        emit();
        selectedValue = input.value;
      } catch (error) {
        console.error("Places lookup failed", error);
      }
    };

    const renderSuggestions = (nextSuggestions) => {
      suggestions = nextSuggestions;
      activeIndex = -1;
      list.innerHTML = "";

      if (!suggestions.length) {
        hideList();
        return;
      }

      suggestions.forEach((suggestion, index) => {
        const prediction = suggestion.placePrediction;
        if (!prediction) return;
        const labels = predictionLabel(prediction);
        const item = document.createElement("li");
        item.className = "focalyt-places-dropdown__item";
        item.setAttribute("role", "option");

        const pin = document.createElement("span");
        pin.className = "focalyt-places-dropdown__pin";
        pin.setAttribute("aria-hidden", "true");

        const textWrap = document.createElement("span");
        textWrap.className = "focalyt-places-dropdown__text";

        const main = document.createElement("span");
        main.className = "focalyt-places-dropdown__main";
        main.textContent = labels.main;

        textWrap.appendChild(main);
        if (labels.secondary) {
          const secondary = document.createElement("span");
          secondary.className = "focalyt-places-dropdown__secondary";
          secondary.textContent = labels.secondary;
          textWrap.appendChild(secondary);
        }

        item.appendChild(pin);
        item.appendChild(textWrap);
        item.addEventListener("mousedown", (event) => {
          event.preventDefault();
          applyPrediction(prediction);
        });
        item.addEventListener("mouseenter", () => highlight(index));
        list.appendChild(item);
      });

      positionDropdown(list, input);
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    };

    const fetchSuggestions = async (query) => {
      const text = String(query || "").trim();
      if (text.length < 1) {
        hideList();
        return;
      }

      const currentRequest = ++requestId;
      const request = { input: text };
      const token = ensureToken();
      if (token) request.sessionToken = token;
      if (regions) request.includedRegionCodes = regions;
      if (types) request.includedPrimaryTypes = types;

      try {
        const result = await AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
        if (destroyed || currentRequest !== requestId) return;
        renderSuggestions(Array.isArray(result?.suggestions) ? result.suggestions : []);
      } catch (error) {
        if (destroyed || currentRequest !== requestId) return;
        console.error("Places suggestions failed", error);
        hideList();
      }
    };

    const onInput = () => {
      if (suppressInput) return;
      selectedValue = null;
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => fetchSuggestions(input.value), 180);
    };

    const onFocus = () => {
      if (selectedValue !== null && input.value === selectedValue) return;
      if (String(input.value || "").trim()) fetchSuggestions(input.value);
    };

    const onKeyDown = (event) => {
      if (list.hidden || !suggestions.length) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        highlight(activeIndex < suggestions.length - 1 ? activeIndex + 1 : 0);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        highlight(activeIndex > 0 ? activeIndex - 1 : suggestions.length - 1);
      } else if (event.key === "Enter" && activeIndex >= 0) {
        event.preventDefault();
        const prediction = suggestions[activeIndex]?.placePrediction;
        if (prediction) applyPrediction(prediction);
      } else if (event.key === "Escape") {
        hideList();
      }
    };

    const onDocPointer = (event) => {
      if (event.target === input || list.contains(event.target)) return;
      hideList();
    };

    const onViewportChange = () => {
      if (!list.hidden) positionDropdown(list, input);
    };

    input.addEventListener("input", onInput);
    input.addEventListener("focus", onFocus);
    input.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onDocPointer);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);

    const cleanup = () => {
      if (destroyed) return;
      destroyed = true;
      window.clearTimeout(debounceTimer);
      input.removeEventListener("input", onInput);
      input.removeEventListener("focus", onFocus);
      input.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onDocPointer);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
      list.remove();
      delete input._focalytPlacesInstance;
    };

    const observer = new MutationObserver(() => {
      if (!input.isConnected) {
        observer.disconnect();
        cleanup();
      }
    });
    if (input.parentElement) observer.observe(input.parentElement, { childList: true });
  };

  return Autocomplete;
}

const pendingAutocomplete = [];

function rememberQueued(input, shell, options) {
  pendingAutocomplete.push({ input, shell, options });
  if (input) input._focalytPlacesInstance = shell;
}

function ensureAutocompleteQueue() {
  const maps = window.google?.maps;
  if (!maps || maps.__focalytPlacesHook || maps.places?.AutocompleteSuggestion || maps.places?.Autocomplete?.__focalytCompat) {
    return;
  }

  function QueuedAutocomplete(input, options) {
    if (input?._focalytPlacesInstance) return input._focalytPlacesInstance;
    const shell = {
      __focalytPlaces: true,
      listeners: [],
      place: null,
      getPlace() {
        return this.place || {};
      },
      addListener(eventName, handler) {
        if (eventName === "place_changed" && typeof handler === "function") this.listeners.push(handler);
        return { remove() {} };
      },
    };
    rememberQueued(input, shell, options || {});
    return shell;
  }
  QueuedAutocomplete.__focalytQueue = true;

  let realPlaces = maps.places;
  const queuedPlaces = realPlaces || { Autocomplete: QueuedAutocomplete };
  if (realPlaces) realPlaces.Autocomplete = QueuedAutocomplete;

  try {
    Object.defineProperty(maps, "places", {
      configurable: true,
      enumerable: true,
      get() {
        return realPlaces || queuedPlaces;
      },
      set(value) {
        realPlaces = value || realPlaces;
        if (realPlaces && !realPlaces.Autocomplete?.__focalytCompat) {
          realPlaces.Autocomplete = QueuedAutocomplete;
        }
        installAutocomplete(realPlaces);
        flushAutocompleteQueue();
      },
    });
    maps.__focalytPlacesHook = true;
  } catch (error) {
    if (!maps.places) maps.places = queuedPlaces;
    else maps.places.Autocomplete = QueuedAutocomplete;
  }
}

function flushAutocompleteQueue() {
  const places = window.google?.maps?.places;
  if (!pendingAutocomplete.length || !places?.Autocomplete?.__focalytCompat) return;
  const pending = pendingAutocomplete.splice(0, pendingAutocomplete.length);
  pending.forEach(({ input, shell, options }) => {
    if (input) delete input._focalytPlacesInstance;
    const created = new places.Autocomplete(input, options);
    shell.listeners.forEach((handler) => created.addListener("place_changed", handler));
    shell.getPlace = () => created.getPlace();
    shell.addListener = (eventName, handler) => created.addListener(eventName, handler);
    shell.listeners = created.listeners;
  });
}

function installAutocomplete(places) {
  if (!places?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) return false;
  if (places.Autocomplete?.__focalytCompat) return true;

  const Compat = createCompat();
  try {
    Object.defineProperty(places, "Autocomplete", {
      configurable: true,
      enumerable: true,
      get() {
        return Compat;
      },
      set() {},
    });
  } catch (error) {
    places.Autocomplete = Compat;
  }
  return true;
}

function patchClearListeners() {
  const mapsEvent = window.google?.maps?.event;
  if (!mapsEvent || mapsEvent.__focalytPatched || typeof mapsEvent.clearInstanceListeners !== "function") return;
  const original = mapsEvent.clearInstanceListeners.bind(mapsEvent);
  mapsEvent.clearInstanceListeners = (instance) => {
    if (instance?.__focalytPlaces) {
      instance.listeners = [];
      return;
    }
    try {
      return original(instance);
    } catch (error) {
      return undefined;
    }
  };
  mapsEvent.__focalytPatched = true;
}

function callbackName(src) {
  try {
    return new URL(src, window.location.href).searchParams.get("callback");
  } catch (error) {
    return null;
  }
}

function blockLegacyMapsScript(node) {
  if (!OLD_MAPS_KEY || !node || node.tagName !== "SCRIPT" || typeof node.src !== "string" || !node.src.includes(OLD_MAPS_KEY)) {
    return false;
  }
  const name = callbackName(node.src);
  node.removeAttribute("src");
  if (node.parentNode) node.parentNode.removeChild(node);
  if (name && typeof window[name] === "function") {
    window.__focalytPlacesReady
      .then(() => window[name]())
      .catch(() => {});
  }
  return true;
}

function patchScriptInsertion() {
  if (Element.prototype.__focalytScriptPatch) return;
  const appendChild = Element.prototype.appendChild;
  const insertBefore = Element.prototype.insertBefore;
  Element.prototype.appendChild = function appendChildPatched(node) {
    if (blockLegacyMapsScript(node)) return node;
    return appendChild.call(this, node);
  };
  Element.prototype.insertBefore = function insertBeforePatched(node, reference) {
    if (blockLegacyMapsScript(node)) return node;
    return insertBefore.call(this, node, reference);
  };
  Element.prototype.__focalytScriptPatch = true;
}

function waitFor(predicate, timeoutMs) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (predicate()) {
        window.clearInterval(timer);
        resolve();
        return;
      }
      if (Date.now() - started > timeoutMs) {
        window.clearInterval(timer);
        reject(new Error("Google Maps did not load"));
      }
    }, 30);
  });
}

async function loadLibrary(name) {
  try {
    await window.google.maps.importLibrary(name);
  } catch (error) {
    console.warn(`Google Maps library "${name}" did not load`, error);
  }
}

async function boot() {
  patchScriptInsertion();
  await waitFor(() => window.google?.maps?.importLibrary, 20000);
  ensureAutocompleteQueue();
  await loadLibrary("maps");
  await loadLibrary("places");
  await loadLibrary("geocoding");
  await loadLibrary("geometry");
  installAutocomplete(window.google.maps.places);
  flushAutocompleteQueue();
  patchClearListeners();

  const timer = window.setInterval(() => {
    installAutocomplete(window.google?.maps?.places);
    flushAutocompleteQueue();
    patchClearListeners();
  }, 250);
  window.setTimeout(() => window.clearInterval(timer), 10000);
}

if (!window.__focalytPlacesReady) {
  window.__focalytPlacesReady = boot();
}
