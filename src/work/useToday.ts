import { useCallback, useEffect, useRef, useState } from "react";
import { localDay } from "./routines";

const deviceZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

// Stay on the device's calendar across midnight, sleep and clock changes.
export function useToday() {
  const [today, setToday] = useState(() => localDay());
  const [timeZone, setTimeZone] = useState(deviceZone);
  const timer = useRef<number | undefined>(undefined);
  const refresh = useCallback(function refreshDay() {
    window.clearTimeout(timer.current);
    const now = new Date();
    const day = localDay(now);
    setToday(day);
    setTimeZone(deviceZone());
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer.current = window.setTimeout(refreshDay, midnight.valueOf() - now.valueOf() + 50);
    return day;
  }, []);
  useEffect(() => {
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  return { today, timeZone, refreshDay: refresh };
}
