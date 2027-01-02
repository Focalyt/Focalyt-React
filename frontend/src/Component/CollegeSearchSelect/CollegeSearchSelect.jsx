import React, { useEffect, useMemo, useRef, useState } from "react";
import "./CollegeSearchSelect.css";

export default function CollegeSearchSelect({
  colleges = [],
  value = "",
  disabled = false,
  onChange,
  onNotListedChange,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const rootRef = useRef(null);

  const selected = colleges.find((item) => String(item._id) === String(value));
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return colleges;
    return colleges.filter((item) => String(item.name || "").toLowerCase().includes(query));
  }, [colleges, search]);
  const showNotListed = Boolean(search.trim()) && !filtered.length;

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) {
        setOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("mousedown", closeOnOutside);
    return () => document.removeEventListener("mousedown", closeOnOutside);
  }, [open]);

  useEffect(() => {
    if (!disabled) return;
    setOpen(false);
    setSearch("");
  }, [disabled]);

  return (
    <div className={`college-search-select${disabled ? " is-disabled" : ""}`} ref={rootRef}>
      <button
        type="button"
        className="college-search-select__control"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{selected?.name || "Select college / school"}</span>
      </button>
      {open ? (
        <div className="college-search-select__menu">
          <input
            type="search"
            autoFocus
            placeholder="Search college / school"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="college-search-select__list">
            {filtered.length ? filtered.map((item) => (
              <button
                type="button"
                key={item._id}
                className={String(item._id) === String(value) ? "is-selected" : ""}
                onClick={() => {
                  onChange(item._id);
                  setOpen(false);
                  setSearch("");
                }}
              >
                {item.name}
              </button>
            )) : (
              <>
                <p>No college / school found</p>
                {showNotListed ? (
                  <label className="college-search-select__not-listed">
                    <input
                      type="checkbox"
                      onChange={() => {
                        onNotListedChange(true);
                        setOpen(false);
                        setSearch("");
                      }}
                    />
                    <span>My college / school is not in the list</span>
                  </label>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
