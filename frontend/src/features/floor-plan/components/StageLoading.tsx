import { BACKDROP } from '../palette';

/** The dashboard while the venue is on its way: the place where it will stand. */
export default function StageLoading() {
  return <div className="absolute inset-0 animate-pulse" style={{ background: BACKDROP }} aria-hidden />;
}
