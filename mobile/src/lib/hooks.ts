import { useEffect, useRef, useState } from 'react';
import { onLocalChange } from './events';

/**
 * Load data and reload it whenever local records change. `key` identifies
 * the query (for example a record id); the loader may change between renders.
 */
export function useLocalQuery<T>(load: () => Promise<T>, key = ''): { data: T | undefined } {
  const [data, setData] = useState<T>();
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  useEffect(() => {
    let alive = true;
    const run = () => {
      loadRef.current()
        .then((v) => {
          if (alive) setData(v);
        })
        .catch(() => undefined);
    };
    run();
    const off = onLocalChange(run);
    return () => {
      alive = false;
      off();
    };
  }, [key]);
  return { data };
}
