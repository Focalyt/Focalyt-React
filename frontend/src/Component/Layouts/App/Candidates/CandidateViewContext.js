import { createContext, useContext, useLayoutEffect, useState } from 'react';

export const CandidateViewContext = createContext({});

export function useCandidateView() {
  return useContext(CandidateViewContext);
}

export function useCandidateViewState(key, initialValue) {
  const { preferences } = useCandidateView();
  const [value, setValue] = useState(() =>
    preferences?.has(key) ? preferences.get(key) : initialValue
  );

  useLayoutEffect(() => {
    preferences?.set(key, value);
  }, [key, preferences, value]);

  return [value, setValue];
}
